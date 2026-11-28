/**
 * Film stripes for the `film-stripe` game type ("Filmstreifen").
 *
 * A stripe is a whole film reduced to FILM_STRIPE_COLUMNS colours: the film is
 * sampled at evenly spaced moments and each sampled frame becomes one colour —
 * its saturation-weighted average (see `frameColor`). Every FILM_STRIPE_FRAME_EVERY-th sampled frame is also kept as a small
 * JPEG; played in order they are the time-lapse the game shows as a hint.
 *
 * Computing a stripe means hundreds of seeks into a file that is often two hours
 * long and may sit on the NAS, so it is ALWAYS precomputed (admin "Streifen
 * berechnen", or the example-game fixtures) and the show only ever reads the cache:
 *
 *   <videoCacheBase>/film-stripe/<slug>/stripe.json   colours + bookkeeping
 *   <videoCacheBase>/film-stripe/<slug>/frame-NN.jpg  time-lapse stills
 *   <videoCacheBase>/film-stripe/<slug>/thumb-NNN.webp every sampled frame at preview
 *                                                     size (admin hover preview)
 *
 * The cache is local-only, like the random-frame cache. This module does no NAS
 * I/O of its own: the caller resolves the source path and stats it through the
 * bounded helpers in nas-reachability.ts. See specs/games/film-stripe.md.
 */
import { spawn } from 'child_process';
import type { ChildProcess, SpawnOptions } from 'child_process';
import { access, mkdir, readFile, readdir, rename, rm, writeFile } from 'fs/promises';
import path from 'path';
import sharp, { type Sharp } from 'sharp';

/** Bump when the sampling or the colour method changes. An older stripe is still read
 *  (the show keeps it) but counts as outdated; a newer one reads as absent.
 *  1 = plain average colour, 2 = saturation-weighted colour, 3 = adds hover-preview
 *  thumbnails (240 px), 4 = thumbnails at 480p, 5 = thumbnails at 720p, 6 = a frame
 *  with almost no colour stays grey (`weightedFrameColor`). */
export const FILM_STRIPE_VERSION = 6;
export const FILM_STRIPE_COLUMNS = 240;
/** Every n-th sampled frame is kept as a time-lapse still (240 / 5 = 48 stills). */
export const FILM_STRIPE_FRAME_EVERY = 5;
/** Width every sampled frame is decoded at: 720p, the size of the hover preview. The
 *  time-lapse stills are these frames as they come. */
export const FILM_STRIPE_FRAME_WIDTH = 1280;
/** Width of a hover-preview thumbnail: 720p (1280 × 720 for 16:9, less high for wider
 *  films) — about the size the show displays it at on a 1080p projector. */
export const FILM_STRIPE_THUMB_WIDTH = 1280;
/** WebP quality of a thumbnail — some 30–70 KB at 720p, so a hover loads in milliseconds. */
const THUMB_QUALITY = 60;
/** The one-file sprite sheet of the first version-3 builds; split into thumbnails on first use. */
export const FILM_STRIPE_LEGACY_SPRITE = 'thumbs.jpg';
/** The sampled window, as fractions of the runtime: skips studio logos and most of the credits. */
export const FILM_STRIPE_START_FRAC = 0.03;
export const FILM_STRIPE_END_FRAC = 0.93;
/** A single seek that takes longer than this is killed — a stale NAS mount must not hang the job. */
export const FILM_STRIPE_FRAME_TIMEOUT_MS = 45_000;
const PARALLEL_SEEKS = 3;
/** Width a frame is scaled to before its colour is taken — plenty for an average. */
const COLOR_SAMPLE_WIDTH = 200;
/** How much a frame's colour is saturated (OKLab chroma factor). */
const CHROMA_BOOST = 1.4;
/** Weight every pixel has regardless of its colour, so a grey frame keeps its grey. */
const WEIGHT_FLOOR = 0.01;
/** A pixel counts as coloured from this chroma ((max − min) / 255) on. */
const COLORED_PIXEL_CHROMA = 0.1;
/** A pixel counts as lit, and so as able to show a colour, from this brightest channel on. */
const LIT_PIXEL_MIN = 24;
/** Share of the lit pixels that must be coloured before the weighted colour starts to
 *  count (below: the plain average), and from which it counts fully. */
const COLOR_SHARE_GREY = 0.01;
const COLOR_SHARE_FULL = 0.03;
/** More failed frames than this share and the stripe is not worth keeping. */
const MAX_FAILED_SHARE = 0.3;

export interface FilmStripeSource {
  mtimeMs: number;
  size: number;
}

/** Size of the hover-preview thumbnails (`thumb-NNN.webp`, one per colour). `columns`
 *  is set only on a stripe whose thumbnails still sit in the legacy sprite sheet
 *  (tile `i` at column `i % columns`, row `floor(i / columns)`). */
export interface FilmStripeThumbs {
  width: number;
  height: number;
  columns?: number;
}

export interface FilmStripeManifest {
  version: number;
  /** One `#rrggbb` per sampled moment, in film order. */
  colors: string[];
  /** Number of `frame-NN.jpg` stills on disk. */
  frames: number;
  /** For each still, the index of its moment in `colors`. */
  framePositions: number[];
  /** The thumbnail sprite; absent on stripes computed before version 3. */
  thumbs?: FilmStripeThumbs;
  /** The source file the stripe was computed from — compared to detect a replaced video. */
  source: FilmStripeSource;
  /** Sampled window in seconds. */
  start: number;
  end: number;
  createdAt: string;
}

/** What the show needs per question; attached to the game response by the server. */
export interface FilmStripeData {
  colors: string[];
  frames: number;
  framePositions: number[];
  /** Sampled window in seconds — for the timecode of the hover preview. */
  start: number;
  end: number;
  /** Size of the hover-preview thumbnails; absent on a stripe computed before them. */
  thumbs?: { width: number; height: number };
  /** When the stripe was computed — cache-buster of the thumbnail URLs. */
  createdAt: string;
}

/**
 * Flat, file-system-safe name of a video's cache directory, from its path relative
 * to the videos root. NFD-normalised first, so the name is the same whether the
 * path came from the macOS file system (always NFD) or from a game file (NFC) —
 * the same rule as the server's `cacheSlug`, minus the extension.
 */
export function filmStripeSlug(relPath: string): string {
  return relPath
    .normalize('NFD')
    .replace(/[/\\]/g, '__')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.[^.]+$/, '');
}

export function filmStripeBaseDir(videoCacheBase: string): string {
  return path.join(videoCacheBase, 'film-stripe');
}

/** Directory holding the stripe of the video at `relPath` (relative to the videos root). */
export function filmStripeDir(videoCacheBase: string, relPath: string): string {
  return path.join(filmStripeBaseDir(videoCacheBase), filmStripeSlug(relPath));
}

export function filmStripeFrameName(index: number): string {
  return `frame-${String(index).padStart(2, '0')}.jpg`;
}

/** Midpoints of `columns` equal slices of [start, end] — no sample sits on either edge. */
export function sampleTimestamps(start: number, end: number, columns: number = FILM_STRIPE_COLUMNS): number[] {
  const span = Math.max(0, end - start);
  return Array.from({ length: columns }, (_, i) => start + (span * (i + 0.5)) / columns);
}

/** The sampled window for a film of `duration` seconds. */
export function filmStripeWindow(duration: number): { start: number; end: number } {
  return { start: duration * FILM_STRIPE_START_FRAC, end: duration * FILM_STRIPE_END_FRAC };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** sRGB byte → linear light, as a lookup table. */
const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/** Linear light → sRGB byte. */
function linearToSrgb(l: number): number {
  const c = l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
}

/**
 * Raise the colourfulness of an sRGB colour: scale its OKLab chroma by `factor`,
 * keeping lightness and hue. When that leaves the sRGB gamut the factor is lowered
 * step by step, so a colour is never clipped into a different hue.
 */
export function boostChroma(rgb: readonly [number, number, number], factor: number): [number, number, number] {
  const [lr, lg, lb] = rgb.map(v => SRGB_TO_LINEAR[Math.max(0, Math.min(255, Math.round(v)))]!) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  for (let f = factor; f > 1; f -= 0.05) {
    const a = A * f;
    const b = B * f;
    const l3 = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m3 = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s3 = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    const R = 4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
    const G = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
    const Bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
    const inGamut = (v: number) => v >= -0.001 && v <= 1.001;
    if (inGamut(R) && inGamut(G) && inGamut(Bl)) return [linearToSrgb(R), linearToSrgb(G), linearToSrgb(Bl)];
  }
  return [rgb[0], rgb[1], rgb[2]];
}

/**
 * The colour of one frame given as raw RGB bytes: a saturation-weighted average in
 * linear light, then saturated by CHROMA_BOOST.
 *
 * A plain average mixes a frame's few strong colours with its large grey and dark
 * areas, and most of a film came out the same grey-brown. Here every pixel counts
 * with weight chroma² + WEIGHT_FLOOR (chroma = (max − min) / 255), so the colour
 * that is there wins and a frame without any colour keeps its grey.
 *
 * That weight is up to ~65× that of a grey pixel, so in a black-and-white scene a TV
 * channel's logo alone coloured the line. A frame whose lit pixels are almost all
 * grey (coloured share up to COLOR_SHARE_GREY) therefore takes its plain average; up
 * to COLOR_SHARE_FULL the two colours are blended. See specs/games/film-stripe.md.
 */
export function weightedFrameColor(rgb: Uint8Array | Buffer): string {
  let r = 0;
  let g = 0;
  let b = 0;
  let weight = 0;
  let plainR = 0;
  let plainG = 0;
  let plainB = 0;
  let pixels = 0;
  let lit = 0;
  let colored = 0;
  for (let i = 0; i + 2 < rgb.length; i += 3) {
    const R = rgb[i]!;
    const G = rgb[i + 1]!;
    const B = rgb[i + 2]!;
    const max = Math.max(R, G, B);
    const chroma = (max - Math.min(R, G, B)) / 255;
    const w = chroma * chroma + WEIGHT_FLOOR;
    const lr = SRGB_TO_LINEAR[R]!;
    const lg = SRGB_TO_LINEAR[G]!;
    const lb = SRGB_TO_LINEAR[B]!;
    r += lr * w;
    g += lg * w;
    b += lb * w;
    weight += w;
    plainR += lr;
    plainG += lg;
    plainB += lb;
    pixels++;
    if (max >= LIT_PIXEL_MIN) {
      lit++;
      if (chroma >= COLORED_PIXEL_CHROMA) colored++;
    }
  }
  if (pixels === 0) return '#000000';
  const plain: [number, number, number] = [linearToSrgb(plainR / pixels), linearToSrgb(plainG / pixels), linearToSrgb(plainB / pixels)];
  const share = lit > 0 ? colored / lit : 0;
  const t = Math.max(0, Math.min(1, (share - COLOR_SHARE_GREY) / (COLOR_SHARE_FULL - COLOR_SHARE_GREY)));
  if (t === 0) return rgbToHex(...plain);
  const mixed: [number, number, number] = [linearToSrgb(r / weight), linearToSrgb(g / weight), linearToSrgb(b / weight)];
  const boosted = boostChroma(mixed, CHROMA_BOOST);
  return rgbToHex(...boosted.map((v, k) => plain[k]! + (v - plain[k]!) * t) as [number, number, number]);
}

/** The colour of an encoded frame (JPEG), see `weightedFrameColor`. */
export async function frameColor(image: Buffer): Promise<string> {
  const data = await sharp(image)
    .resize({ width: COLOR_SAMPLE_WIDTH, withoutEnlargement: true })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  return weightedFrameColor(data);
}

function isManifest(value: unknown): value is FilmStripeManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  return typeof m.version === 'number' && m.version >= 1 && m.version <= FILM_STRIPE_VERSION
    && Array.isArray(m.colors) && m.colors.length > 0
    && (m.colors as unknown[]).every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))
    && typeof m.frames === 'number' && m.frames >= 0
    && Array.isArray(m.framePositions) && m.framePositions.length === m.frames
    && typeof m.source === 'object' && m.source !== null
    && (m.thumbs === undefined || isThumbs(m.thumbs));
}

function isThumbs(value: unknown): value is FilmStripeThumbs {
  if (!value || typeof value !== 'object') return false;
  const t = value as Record<string, unknown>;
  const positiveInt = (v: unknown): boolean => typeof v === 'number' && Number.isInteger(v) && v > 0;
  return positiveInt(t.width) && positiveInt(t.height) && (t.columns === undefined || positiveInt(t.columns));
}

export function filmStripeThumbName(index: number): string {
  return `thumb-${String(index).padStart(3, '0')}.webp`;
}

/** One frame as a hover-preview thumbnail: `width` × `height`, cropped to that box. */
function encodeThumb(image: Sharp, width: number, height: number): Promise<Buffer> {
  return image.resize(width, height, { fit: 'cover' }).removeAlpha().toColourspace('srgb')
    .webp({ quality: THUMB_QUALITY }).toBuffer();
}

/**
 * Every frame of a stripe as a small WebP of `width` px, in film order — the admin
 * hover preview loads one of them at a time. The height follows the first readable
 * frame's aspect ratio and every frame is cropped to that box (a film keeps one aspect
 * ratio, so nothing is lost). An unreadable frame (`null`) repeats the thumbnail before
 * it, as its colour does. Null when no frame is readable.
 */
export async function buildThumbnails(
  frames: readonly (Buffer | null)[],
  width: number = FILM_STRIPE_THUMB_WIDTH,
): Promise<{ images: Buffer[]; thumbs: FilmStripeThumbs } | null> {
  const first = frames.find((f): f is Buffer => f !== null);
  if (!first) return null;
  const meta = await sharp(first).metadata();
  const aspect = meta.width && meta.height ? meta.height / meta.width : 9 / 16;
  const height = Math.max(1, Math.min(width * 4, Math.round(width * aspect)));

  const images: Buffer[] = [];
  // Before the first readable frame there is no thumbnail before; take the first one.
  let previous = await encodeThumb(sharp(first), width, height);
  for (const frame of frames) {
    if (frame) previous = await encodeThumb(sharp(frame), width, height);
    images.push(previous);
  }
  return { images, thumbs: { width, height } };
}

/** Sprite splits in flight, by stripe directory — the first hovers of a film share one. */
const spriteSplits = new Map<string, Promise<void>>();

/**
 * Cut the legacy sprite sheet of a stripe into `thumb-NNN.webp` files and delete it.
 * One decode of the sheet for all frames; no seek into the video.
 */
async function splitLegacySprite(dir: string, thumbs: Required<FilmStripeThumbs>, count: number): Promise<void> {
  const sheet = await readFile(path.join(dir, FILM_STRIPE_LEGACY_SPRITE));
  const decoded = await sharp(sheet).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const raw = { width: decoded.info.width, height: decoded.info.height, channels: decoded.info.channels };
  for (let i = 0; i < count; i++) {
    const tile = sharp(decoded.data, { raw }).extract({
      left: (i % thumbs.columns) * thumbs.width,
      top: Math.floor(i / thumbs.columns) * thumbs.height,
      width: thumbs.width,
      height: thumbs.height,
    });
    await writeFile(path.join(dir, filmStripeThumbName(i)), await encodeThumb(tile, thumbs.width, thumbs.height));
  }
  await rm(path.join(dir, FILM_STRIPE_LEGACY_SPRITE), { force: true });
}

/**
 * Path of thumbnail `index` of a stripe, or null when there is none. A stripe from the
 * first version-3 builds keeps its thumbnails in one sprite sheet; that sheet is split
 * into thumbnail files on the first request, so those stripes need no recompute.
 */
export async function filmStripeThumbPath(dir: string, manifest: FilmStripeManifest, index: number): Promise<string | null> {
  if (!manifest.thumbs || !Number.isInteger(index) || index < 0 || index >= manifest.colors.length) return null;
  const file = path.join(dir, filmStripeThumbName(index));
  if (await access(file).then(() => true, () => false)) return file;

  const { columns } = manifest.thumbs;
  if (!columns) return null;
  let split = spriteSplits.get(dir);
  if (!split) {
    split = splitLegacySprite(dir, { ...manifest.thumbs, columns }, manifest.colors.length);
    spriteSplits.set(dir, split);
    void split.catch(() => undefined).finally(() => spriteSplits.delete(dir));
  }
  try {
    await split;
  } catch {
    return null;
  }
  return await access(file).then(() => file, () => null);
}

/** The cached stripe of a video, or null when none (or a corrupt one, or one from a newer
 *  server) is on disk. A stripe from an older method is returned — see `isFilmStripeCurrent`. */
export async function readFilmStripe(dir: string): Promise<FilmStripeManifest | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path.join(dir, 'stripe.json'), 'utf8'));
    return isManifest(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** The part of a manifest the show gets. */
export function toFilmStripeData(manifest: FilmStripeManifest): FilmStripeData {
  return {
    colors: manifest.colors,
    frames: manifest.frames,
    framePositions: manifest.framePositions,
    start: manifest.start,
    end: manifest.end,
    ...(manifest.thumbs ? { thumbs: { width: manifest.thumbs.width, height: manifest.thumbs.height } } : {}),
    createdAt: manifest.createdAt,
  };
}

/**
 * Add the cached stripe to every question of a film-stripe game. Cache only: a
 * film whose stripe was never computed (or whose path is not a plain path under
 * `/videos/`) is returned as it is, and the show says that the stripe is missing.
 */
export async function attachFilmStripes<T extends { video: string }>(
  questions: readonly T[],
  videoCacheBase: string,
  isSafePath: (relPath: string) => boolean,
): Promise<(T & { stripe?: FilmStripeData })[]> {
  return Promise.all(questions.map(async q => {
    const relPath = typeof q.video === 'string' ? q.video.replace(/^\/+videos\/+/, '') : '';
    if (!relPath || !isSafePath(relPath)) return q;
    const manifest = await readFilmStripe(filmStripeDir(videoCacheBase, relPath));
    return manifest ? { ...q, stripe: toFilmStripeData(manifest) } : q;
  }));
}

/**
 * Was the stripe computed with the current method, from the file that is there now?
 * `source === null` means the file cannot be stat'ed (NAS unmounted): nothing says the
 * file changed, and the stripe is the only copy there is, so only the method counts.
 */
export function isFilmStripeCurrent(manifest: FilmStripeManifest, source: FilmStripeSource | null): boolean {
  if (manifest.version !== FILM_STRIPE_VERSION) return false;
  if (!source) return true;
  return manifest.source.size === source.size && Math.abs(manifest.source.mtimeMs - source.mtimeMs) < 2000;
}

export type FrameExtractor = (seconds: number) => Promise<Buffer>;

export interface FrameExtractorOptions {
  ffmpegBin: string;
  sourcePath: string;
  /** Video filters applied after the scale — the HDR→SDR tone map for an HDR source.
   *  After, not before: tone-mapping a 4K frame in float costs seconds per frame,
   *  the same on the 640 px frame a fraction of that, and the average colour is the
   *  same either way. */
  toneMapFilter?: string;
  width?: number;
  timeoutMs?: number;
  /** How ffmpeg is spawned. The server passes its low-priority background spawner. */
  spawnFfmpeg?: (args: string[], options: SpawnOptions) => ChildProcess;
}

/**
 * One seek + one decoded frame, as a JPEG no wider than `width`.
 *
 * The process always has an `'error'` listener and is killed after `timeoutMs`:
 * an unhandled `'error'` event takes the server down (specs/crash-recovery.md), and
 * a read from a stale network mount never returns on its own.
 */
export function createFrameExtractor(options: FrameExtractorOptions): FrameExtractor {
  const width = options.width ?? FILM_STRIPE_FRAME_WIDTH;
  const timeoutMs = options.timeoutMs ?? FILM_STRIPE_FRAME_TIMEOUT_MS;
  const spawnFfmpeg = options.spawnFfmpeg ?? ((args, opts) => spawn(options.ffmpegBin, args, opts));
  const filters = [`scale='min(${width},iw)':-2`, options.toneMapFilter].filter(Boolean).join(',');

  return (seconds: number) => new Promise<Buffer>((resolve, reject) => {
    const proc = spawnFfmpeg([
      '-hide_banner', '-loglevel', 'error',
      // Take the keyframe at or before the timestamp instead of decoding forward to
      // the exact frame. A stripe does not care which frame of a second it gets, and
      // on a 4K HEVC file the frames in between are most of the work.
      '-noaccurate_seek',
      '-ss', seconds.toFixed(3), '-i', options.sourcePath,
      '-frames:v', '1', '-an', '-sn',
      '-vf', filters,
      '-q:v', '4', '-f', 'image2', 'pipe:1',
    ], { stdio: ['ignore', 'pipe', 'ignore'] });

    const chunks: Buffer[] = [];
    let settled = false;
    const finish = (err: Error | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(Buffer.concat(chunks));
    };
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch { /* already gone */ }
      finish(new Error(`ffmpeg frame extract timed out after ${timeoutMs} ms`));
    }, timeoutMs);

    proc.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk));
    proc.on('error', err => finish(err));
    proc.on('close', code => {
      if (code === 0 && chunks.length > 0) finish(null);
      else finish(new Error(`ffmpeg frame extract exited ${code}`));
    });
  });
}

export interface BuildFilmStripeOptions {
  /** Target directory (`filmStripeDir`). Replaced as a whole when the build succeeds. */
  dir: string;
  source: FilmStripeSource;
  /** Runtime of the film in seconds. */
  duration: number;
  extractFrame: FrameExtractor;
  onProgress?: (done: number, total: number) => void;
  columns?: number;
  frameEvery?: number;
}

/**
 * Sample the film, write stills + manifest into a temporary directory and swap it
 * in. A failed build leaves the previous stripe untouched.
 *
 * A frame that cannot be extracted (a damaged stretch of the file) takes the colour
 * of the frame before it; the build only fails when too many are missing.
 */
export async function buildFilmStripe(options: BuildFilmStripeOptions): Promise<FilmStripeManifest> {
  const columns = options.columns ?? FILM_STRIPE_COLUMNS;
  const frameEvery = options.frameEvery ?? FILM_STRIPE_FRAME_EVERY;
  if (!(options.duration > 0)) throw new Error('Dauer des Videos unbekannt');

  const { start, end } = filmStripeWindow(options.duration);
  const timestamps = sampleTimestamps(start, end, columns);
  const tmpPrefix = `${path.basename(options.dir)}.tmp-`;
  // A build that was cut off (server restart, crash) leaves its temporary directory
  // behind. Only one build per video runs at a time, so any that exist are stale.
  const parent = path.dirname(options.dir);
  for (const entry of await readdir(parent).catch(() => [] as string[])) {
    if (entry.startsWith(tmpPrefix)) await rm(path.join(parent, entry), { recursive: true, force: true });
  }
  const tmpDir = path.join(parent, `${tmpPrefix}${process.pid}-${Date.now()}`);
  await mkdir(tmpDir, { recursive: true });

  try {
    const colors: (string | null)[] = new Array<string | null>(columns).fill(null);
    // Every decoded frame, kept until the sprite is built: 240 JPEGs of ≤ 640 px.
    const frames: (Buffer | null)[] = new Array<Buffer | null>(columns).fill(null);
    const stills = new Map<number, Buffer>();
    let done = 0;
    let failed = 0;
    let next = 0;

    const worker = async (): Promise<void> => {
      while (next < columns) {
        const i = next++;
        try {
          const frame = await options.extractFrame(timestamps[i]!);
          colors[i] = await frameColor(frame);
          frames[i] = frame;
          if (i % frameEvery === 0) stills.set(i, frame);
        } catch {
          failed++;
        }
        done++;
        options.onProgress?.(done, columns);
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL_SEEKS, columns) }, () => worker()));

    if (failed > columns * MAX_FAILED_SHARE) {
      throw new Error(`${failed} von ${columns} Bildern nicht lesbar`);
    }

    // Fill gaps from the left neighbour (or the first readable frame).
    const firstKnown = colors.find((c): c is string => c !== null) ?? '#000000';
    let previous = firstKnown;
    const filled = colors.map(c => {
      if (c !== null) previous = c;
      return c ?? previous;
    });

    const framePositions = [...stills.keys()].sort((a, b) => a - b);
    for (let n = 0; n < framePositions.length; n++) {
      await writeFile(path.join(tmpDir, filmStripeFrameName(n)), stills.get(framePositions[n]!)!);
    }

    const thumbnails = await buildThumbnails(frames);
    if (thumbnails) {
      for (let i = 0; i < thumbnails.images.length; i++) {
        await writeFile(path.join(tmpDir, filmStripeThumbName(i)), thumbnails.images[i]!);
      }
    }

    const manifest: FilmStripeManifest = {
      version: FILM_STRIPE_VERSION,
      colors: filled,
      frames: framePositions.length,
      framePositions,
      ...(thumbnails ? { thumbs: thumbnails.thumbs } : {}),
      source: options.source,
      start,
      end,
      createdAt: new Date().toISOString(),
    };
    await writeFile(path.join(tmpDir, 'stripe.json'), JSON.stringify(manifest) + '\n');

    await rm(options.dir, { recursive: true, force: true });
    await mkdir(path.dirname(options.dir), { recursive: true });
    await rename(tmpDir, options.dir);
    return manifest;
  } catch (err) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
}
