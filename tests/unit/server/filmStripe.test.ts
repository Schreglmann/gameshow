import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import type { ChildProcess } from 'child_process';
import {
  FILM_STRIPE_VERSION,
  attachFilmStripes,
  buildFilmStripe,
  createFrameExtractor,
  filmStripeDir,
  filmStripeFrameName,
  filmStripeSlug,
  filmStripeWindow,
  isFilmStripeCurrent,
  boostChroma,
  buildThumbnails,
  filmStripeThumbName,
  filmStripeThumbPath,
  frameColor,
  readFilmStripe,
  rgbToHex,
  weightedFrameColor,
  sampleTimestamps,
  toFilmStripeData,
  type FilmStripeManifest,
} from '../../../server/film-stripe';

/** A solid-colour JPEG, as the frame extractor would return it. */
function solidFrame(r: number, g: number, b: number): Promise<Buffer> {
  return sharp({ create: { width: 32, height: 18, channels: 3, background: { r, g, b } } }).jpeg().toBuffer();
}

const SOURCE = { mtimeMs: 1_700_000_000_000, size: 123_456 };

let tmp: string;
beforeEach(async () => { tmp = await mkdtemp(path.join(os.tmpdir(), 'film-stripe-')); });
afterEach(async () => { await rm(tmp, { recursive: true, force: true }); });

describe('paths and sampling', () => {
  it('keeps each video in its own directory under film-stripe/', () => {
    expect(filmStripeDir('/cache', 'Dune.m4v')).toBe(path.join('/cache', 'film-stripe', 'Dune'));
  });

  it('flattens folders and special characters into one safe directory name', () => {
    expect(filmStripeSlug('Harry Potter/Teil 1 & 2.m4v')).toBe('Harry_Potter__Teil_1___2');
    // NFC and NFD spellings of the same name share one cache directory.
    expect(filmStripeSlug('Die Unglaublichen – Ärger.mp4'.normalize('NFC')))
      .toBe(filmStripeSlug('Die Unglaublichen – Ärger.mp4'.normalize('NFD')));
  });

  it('pads still names to two digits', () => {
    expect(filmStripeFrameName(0)).toBe('frame-00.jpg');
    expect(filmStripeFrameName(47)).toBe('frame-47.jpg');
  });

  it('samples the midpoints of equal slices, never the edges', () => {
    expect(sampleTimestamps(0, 100, 4)).toEqual([12.5, 37.5, 62.5, 87.5]);
    const ts = sampleTimestamps(10, 20, 240);
    expect(ts).toHaveLength(240);
    expect(ts[0]!).toBeGreaterThan(10);
    expect(ts[239]!).toBeLessThan(20);
  });

  it('skips the first 3 % and the last 7 % of the runtime', () => {
    expect(filmStripeWindow(1000)).toEqual({ start: 30, end: 930 });
  });
});

describe('colour maths', () => {
  it('formats and clamps hex colours', () => {
    expect(rgbToHex(255, 128, 0)).toBe('#ff8000');
    expect(rgbToHex(-5, 300, 15.6)).toBe('#00ff10');
  });

  const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  const pixels = (...runs: Array<[number, [number, number, number]]>) =>
    Uint8Array.from(runs.flatMap(([n, rgb]) => Array.from({ length: n }, () => rgb).flat()));

  it('keeps the hue of a solid frame and only saturates it', async () => {
    const [r, g, b] = channels(await frameColor(await solidFrame(200, 40, 40)));
    // Still a red, and at least as saturated as the source (JPEG is lossy).
    expect(r).toBeGreaterThanOrEqual(190);
    expect(g).toBeLessThanOrEqual(45);
    expect(b).toBeLessThanOrEqual(45);
  });

  it('keeps a grey frame grey', () => {
    expect(weightedFrameColor(pixels([100, [90, 90, 90]]))).toBe('#5a5a5a');
  });

  it('lets a small coloured area win over a large grey one', () => {
    // 10 % saturated orange on 90 % mid grey: a plain average would be a dull
    // grey-brown; the weighted colour stays clearly orange.
    const [r, g, b] = channels(weightedFrameColor(pixels([90, [110, 110, 110]], [10, [240, 120, 20]])));
    expect(r - b).toBeGreaterThan(100);
    expect(r).toBeGreaterThan(g);
  });

  it('keeps a black-and-white frame grey when only a tiny logo has colour', () => {
    // 0.5 % red TV logo on a grey scene: the plain average, not a brown line.
    const [r, g, b] = channels(weightedFrameColor(pixels([995, [100, 100, 100]], [5, [220, 20, 30]])));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(4);
  });

  it('counts the colour share among lit pixels only, so black bars do not hide a colour', () => {
    // 60 % letterbox black, 38 % grey, 2 % orange: 5 % of the lit area is coloured.
    const [r, , b] = channels(weightedFrameColor(pixels([600, [0, 0, 0]], [380, [110, 110, 110]], [20, [240, 120, 20]])));
    expect(r - b).toBeGreaterThan(60);
  });

  it('blends between grey and the weighted colour around the threshold', () => {
    const chroma = (coloured: number) => {
      const [r, g, b] = channels(weightedFrameColor(pixels([1000 - coloured, [110, 110, 110]], [coloured, [240, 120, 20]])));
      return Math.max(r, g, b) - Math.min(r, g, b);
    };
    const grey = chroma(10); // 1 %
    const half = chroma(20); // 2 %
    const full = chroma(30); // 3 %
    expect(grey).toBeLessThan(half);
    expect(half).toBeLessThan(full);
  });

  it('raises chroma without leaving the gamut and leaves greys alone', () => {
    const [r, g, b] = boostChroma([150, 110, 90], 1.4);
    expect(r - b).toBeGreaterThan(150 - 90);
    for (const v of [r, g, b]) expect(v).toBeGreaterThanOrEqual(0);
    expect(boostChroma([128, 128, 128], 1.4)).toEqual([128, 128, 128]);
    // Already at the gamut edge: unchanged rather than clipped into another hue.
    expect(boostChroma([255, 0, 0], 1.4)).toEqual([255, 0, 0]);
  });
});

describe('isFilmStripeCurrent', () => {
  const manifest = { version: FILM_STRIPE_VERSION, source: SOURCE } as FilmStripeManifest;

  it('is current when size and mtime match', () => {
    expect(isFilmStripeCurrent(manifest, { ...SOURCE })).toBe(true);
    // File systems round mtimes differently (NAS vs. local copy).
    expect(isFilmStripeCurrent(manifest, { ...SOURCE, mtimeMs: SOURCE.mtimeMs + 900 })).toBe(true);
  });

  it('is outdated when the file was replaced', () => {
    expect(isFilmStripeCurrent(manifest, { ...SOURCE, size: SOURCE.size + 1 })).toBe(false);
    expect(isFilmStripeCurrent(manifest, { ...SOURCE, mtimeMs: SOURCE.mtimeMs + 60_000 })).toBe(false);
  });

  it('counts as current when the source cannot be read', () => {
    expect(isFilmStripeCurrent(manifest, null)).toBe(true);
  });

  it('is outdated when computed with an older method, even when the source cannot be read', () => {
    const old = { ...manifest, version: FILM_STRIPE_VERSION - 1 };
    expect(isFilmStripeCurrent(old, { ...SOURCE })).toBe(false);
    expect(isFilmStripeCurrent(old, null)).toBe(false);
  });
});

describe('readFilmStripe', () => {
  it('returns null when nothing is cached', async () => {
    expect(await readFilmStripe(path.join(tmp, 'missing'))).toBeNull();
  });

  it('returns null for a corrupt or outdated manifest', async () => {
    const dir = path.join(tmp, 'film');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'stripe.json'), '{ not json');
    expect(await readFilmStripe(dir)).toBeNull();

    await writeFile(path.join(dir, 'stripe.json'), JSON.stringify({
      version: FILM_STRIPE_VERSION + 1, colors: ['#000000'], frames: 0, framePositions: [], source: SOURCE,
    }));
    expect(await readFilmStripe(dir)).toBeNull();

    await writeFile(path.join(dir, 'stripe.json'), JSON.stringify({
      version: FILM_STRIPE_VERSION, colors: ['red'], frames: 0, framePositions: [], source: SOURCE,
    }));
    expect(await readFilmStripe(dir)).toBeNull();
  });

  it('still reads a stripe computed with an older method, so the show keeps it', async () => {
    const dir = path.join(tmp, 'old-method');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'stripe.json'), JSON.stringify({
      version: 1, colors: ['#112233'], frames: 0, framePositions: [], source: SOURCE, start: 0, end: 1, createdAt: '',
    }));
    expect((await readFilmStripe(dir))?.colors).toEqual(['#112233']);
  });
});

describe('buildFilmStripe', () => {
  it('writes one colour per sample, every n-th frame as a still, and a manifest', async () => {
    const dir = path.join(tmp, 'film');
    const seen: number[] = [];
    const progress: number[] = [];
    const manifest = await buildFilmStripe({
      dir,
      source: SOURCE,
      duration: 1000,
      columns: 20,
      frameEvery: 5,
      // Red in the first half of the film, blue in the second.
      extractFrame: async t => { seen.push(t); return t < 480 ? solidFrame(220, 20, 20) : solidFrame(20, 20, 220); },
      onProgress: done => progress.push(done),
    });

    expect(seen).toHaveLength(20);
    expect(Math.min(...seen)).toBeGreaterThan(30);
    expect(Math.max(...seen)).toBeLessThan(930);
    expect(progress[progress.length - 1]).toBe(20);

    expect(manifest.colors).toHaveLength(20);
    expect(parseInt(manifest.colors[0]!.slice(1, 3), 16)).toBeGreaterThan(180); // red
    expect(parseInt(manifest.colors[19]!.slice(5, 7), 16)).toBeGreaterThan(180); // blue
    expect(manifest.frames).toBe(4);
    expect(manifest.framePositions).toEqual([0, 5, 10, 15]);
    expect(manifest.source).toEqual(SOURCE);

    const files = (await readdir(dir)).sort();
    const thumbNames = Array.from({ length: 20 }, (_, i) => filmStripeThumbName(i));
    expect(files).toEqual(['frame-00.jpg', 'frame-01.jpg', 'frame-02.jpg', 'frame-03.jpg', 'stripe.json', ...thumbNames].sort());

    // Every sample as a WebP at 720p, the size of the hover preview.
    expect(manifest.thumbs).toEqual({ width: 1280, height: 720 });
    const thumb = await sharp(path.join(dir, 'thumb-019.webp')).metadata();
    expect([thumb.format, thumb.width, thumb.height]).toEqual(['webp', 1280, 720]);

    // Round-trips through the reader, and the show gets only what it needs.
    const read = await readFilmStripe(dir);
    expect(read).toEqual(manifest);
    expect(toFilmStripeData(read!)).toEqual({
      colors: manifest.colors, frames: 4, framePositions: [0, 5, 10, 15],
      start: manifest.start, end: manifest.end, thumbs: { width: 1280, height: 720 }, createdAt: manifest.createdAt,
    });
  });

  it('fills an unreadable frame with the colour before it', async () => {
    let call = 0;
    const manifest = await buildFilmStripe({
      dir: path.join(tmp, 'film'),
      source: SOURCE,
      duration: 100,
      columns: 10,
      frameEvery: 5,
      extractFrame: async () => {
        // The pool runs several seeks at once, so pick the failure by call order
        // only for the count — which sample fails does not matter here.
        if (call++ === 3) throw new Error('damaged');
        return solidFrame(10, 200, 10);
      },
    });
    expect(manifest.colors).toHaveLength(10);
    expect(new Set(manifest.colors).size).toBe(1);
  });

  it('fails, and keeps the previous stripe, when too many frames are unreadable', async () => {
    const dir = path.join(tmp, 'film');
    const first = await buildFilmStripe({
      dir, source: SOURCE, duration: 100, columns: 10, frameEvery: 5,
      extractFrame: () => solidFrame(1, 2, 3),
    });

    await expect(buildFilmStripe({
      dir, source: { ...SOURCE, size: 1 }, duration: 100, columns: 10, frameEvery: 5,
      extractFrame: async () => { throw new Error('unreachable'); },
    })).rejects.toThrow(/nicht lesbar/);

    expect(await readFilmStripe(dir)).toEqual(first);
    // No temporary directory is left behind.
    expect((await readdir(tmp)).filter(n => n.includes('.tmp-'))).toEqual([]);
  });

  it('replaces an existing stripe as a whole', async () => {
    const dir = path.join(tmp, 'film');
    await buildFilmStripe({ dir, source: SOURCE, duration: 100, columns: 20, frameEvery: 2, extractFrame: () => solidFrame(1, 2, 3) });
    await buildFilmStripe({ dir, source: SOURCE, duration: 100, columns: 10, frameEvery: 5, extractFrame: () => solidFrame(1, 2, 3) });
    // 10 stills from the first build must not survive next to the 2 of the second.
    expect((await readdir(dir)).filter(f => f.startsWith('frame-'))).toHaveLength(2);
  });

  it('removes the temporary directory of a build that was cut off', async () => {
    const dir = path.join(tmp, 'film');
    const stale = path.join(tmp, 'film.tmp-1-1');
    await mkdir(stale, { recursive: true });
    await writeFile(path.join(stale, 'frame-00.jpg'), 'x');
    await buildFilmStripe({ dir, source: SOURCE, duration: 100, columns: 5, frameEvery: 5, extractFrame: () => solidFrame(9, 9, 9) });
    expect((await readdir(tmp)).sort()).toEqual(['film']);
  });

  it('refuses a film of unknown length', async () => {
    await expect(buildFilmStripe({
      dir: path.join(tmp, 'film'), source: SOURCE, duration: 0, extractFrame: () => solidFrame(0, 0, 0),
    })).rejects.toThrow(/Dauer/);
  });

  it('writes valid JSON with a trailing newline', async () => {
    const dir = path.join(tmp, 'film');
    await buildFilmStripe({ dir, source: SOURCE, duration: 100, columns: 5, frameEvery: 5, extractFrame: () => solidFrame(9, 9, 9) });
    const raw = await readFile(path.join(dir, 'stripe.json'), 'utf8');
    expect(raw.endsWith('\n')).toBe(true);
    expect(() => JSON.parse(raw)).not.toThrow();
  });
});

describe('attachFilmStripes', () => {
  const isSafePath = (p: string) => !p.includes('..');

  it('adds the cached stripe to the questions that have one and leaves the rest alone', async () => {
    const cacheBase = path.join(tmp, 'cache');
    await buildFilmStripe({
      dir: filmStripeDir(cacheBase, 'Reihe/Film Eins.mp4'),
      source: SOURCE, duration: 100, columns: 10, frameEvery: 5,
      extractFrame: () => solidFrame(10, 20, 30),
    });

    const questions = [
      { video: '/videos/Reihe/Film Eins.mp4', answer: 'Film Eins' },
      { video: '/videos/Nicht berechnet.mp4', answer: 'Film Zwei' },
      { video: '/videos/../config.json', answer: 'Böse' },
    ];
    const result = await attachFilmStripes(questions, cacheBase, isSafePath);

    expect(result[0]!.answer).toBe('Film Eins');
    expect(result[0]!.stripe?.colors).toHaveLength(10);
    expect(result[0]!.stripe?.frames).toBe(2);
    expect(result[0]!.stripe?.framePositions).toEqual([0, 5]);
    // The bookkeeping (source file, window) stays on the server.
    expect(Object.keys(result[0]!.stripe!).sort()).toEqual(['colors', 'createdAt', 'end', 'framePositions', 'frames', 'start', 'thumbs']);

    expect(result[1]).toEqual(questions[1]);
    expect(result[2]).toEqual(questions[2]);
    // The input is not modified.
    expect('stripe' in questions[0]!).toBe(false);
  });
});

describe('createFrameExtractor', () => {
  /** A stand-in for the ffmpeg process: an emitter with a stdout emitter and a kill spy. */
  function fakeProcess() {
    const proc = new EventEmitter() as EventEmitter & { stdout: EventEmitter; kill: ReturnType<typeof vi.fn> };
    proc.stdout = new EventEmitter();
    proc.kill = vi.fn();
    return proc;
  }

  it('seeks before the input, scales, and resolves with the piped frame', async () => {
    const proc = fakeProcess();
    let args: string[] = [];
    const extract = createFrameExtractor({
      ffmpegBin: 'ffmpeg',
      sourcePath: '/videos/Film.mkv',
      spawnFfmpeg: a => { args = a; return proc as unknown as ChildProcess; },
    });
    const result = extract(61.5);
    proc.stdout.emit('data', Buffer.from('ab'));
    proc.stdout.emit('data', Buffer.from('cd'));
    proc.emit('close', 0);
    expect((await result).toString()).toBe('abcd');
    expect(args.indexOf('-ss')).toBeLessThan(args.indexOf('-i'));
    // Keyframe seek: must come before the input it applies to.
    expect(args.indexOf('-noaccurate_seek')).toBeGreaterThanOrEqual(0);
    expect(args.indexOf('-noaccurate_seek')).toBeLessThan(args.indexOf('-i'));
    expect(args[args.indexOf('-ss') + 1]).toBe('61.500');
    expect(args[args.indexOf('-i') + 1]).toBe('/videos/Film.mkv');
    expect(args[args.indexOf('-vf') + 1]).toBe("scale='min(1280,iw)':-2");
  });

  it('tone-maps an HDR source after scaling it down', () => {
    const proc = fakeProcess();
    let args: string[] = [];
    const extract = createFrameExtractor({
      ffmpegBin: 'ffmpeg', sourcePath: '/v.mkv', toneMapFilter: 'tonemap=hable',
      spawnFfmpeg: a => { args = a; return proc as unknown as ChildProcess; },
    });
    void extract(1).catch(() => undefined);
    proc.emit('close', 1);
    expect(args[args.indexOf('-vf') + 1]).toBe("scale='min(1280,iw)':-2,tonemap=hable");
  });

  it('rejects on a spawn error instead of leaving it unhandled', async () => {
    const proc = fakeProcess();
    const extract = createFrameExtractor({ ffmpegBin: 'ffmpeg', sourcePath: '/v.mkv', spawnFfmpeg: () => proc as unknown as ChildProcess });
    const result = extract(1);
    proc.emit('error', new Error('ENOENT'));
    await expect(result).rejects.toThrow('ENOENT');
  });

  it('rejects on a non-zero exit and on an empty output', async () => {
    const failing = fakeProcess();
    const extract = createFrameExtractor({ ffmpegBin: 'ffmpeg', sourcePath: '/v.mkv', spawnFfmpeg: () => failing as unknown as ChildProcess });
    const a = extract(1);
    failing.emit('close', 1);
    await expect(a).rejects.toThrow(/exited 1/);

    const empty = fakeProcess();
    const extract2 = createFrameExtractor({ ffmpegBin: 'ffmpeg', sourcePath: '/v.mkv', spawnFfmpeg: () => empty as unknown as ChildProcess });
    const b = extract2(1);
    empty.emit('close', 0);
    await expect(b).rejects.toThrow(/exited 0/);
  });

  it('kills a seek that does not return and rejects', async () => {
    vi.useFakeTimers();
    try {
      const proc = fakeProcess();
      const extract = createFrameExtractor({
        ffmpegBin: 'ffmpeg', sourcePath: '/v.mkv', timeoutMs: 1000,
        spawnFfmpeg: () => proc as unknown as ChildProcess,
      });
      const result = extract(1);
      const assertion = expect(result).rejects.toThrow(/timed out/);
      await vi.advanceTimersByTimeAsync(1000);
      await assertion;
      expect(proc.kill).toHaveBeenCalledWith('SIGKILL');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('thumbnails', () => {
  /** Mean RGB of an encoded image. */
  async function meanColor(image: Buffer | string): Promise<number[]> {
    const { channels } = await sharp(image).stats();
    return channels.slice(0, 3).map(c => Math.round(c.mean));
  }

  it('encodes every frame as a small WebP, the height following the first frame', async () => {
    const red = await solidFrame(230, 10, 10);
    const blue = await solidFrame(10, 10, 230);
    const result = await buildThumbnails([red, blue], 32);
    expect(result!.thumbs).toEqual({ width: 32, height: 18 });
    const meta = await sharp(result!.images[1]!).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 32, 18]);
    expect((await meanColor(result!.images[1]!))[2]).toBeGreaterThan(180);
  });

  it('repeats the thumbnail before an unreadable frame, and the first one before any', async () => {
    const red = await solidFrame(230, 10, 10);
    const blue = await solidFrame(10, 10, 230);
    const result = await buildThumbnails([null, blue, null, red], 32);
    const colors = await Promise.all(result!.images.map(meanColor));
    expect(colors[0]![2]).toBeGreaterThan(180); // nothing before: the first readable (blue)
    expect(colors[2]![2]).toBeGreaterThan(180); // the one before (blue)
    expect(colors[3]![0]).toBeGreaterThan(180);
  });

  it('is null when no frame is readable', async () => {
    expect(await buildThumbnails([null, null], 32)).toBeNull();
  });

  it('splits a legacy sprite sheet into thumbnails on first use, and deletes the sheet', async () => {
    const dir = path.join(tmp, 'legacy');
    await mkdir(dir, { recursive: true });
    // 3 tiles of 32 × 18, 2 per row: red, blue / green.
    const tile = (r: number, g: number, b: number) => sharp({ create: { width: 32, height: 18, channels: 3, background: { r, g, b } } }).png().toBuffer();
    const sheet = await sharp({ create: { width: 64, height: 36, channels: 3, background: { r: 0, g: 0, b: 0 } } })
      .composite([
        { input: await tile(230, 10, 10), left: 0, top: 0 },
        { input: await tile(10, 10, 230), left: 32, top: 0 },
        { input: await tile(10, 230, 10), left: 0, top: 18 },
      ]).jpeg().toBuffer();
    await writeFile(path.join(dir, 'thumbs.jpg'), sheet);
    const manifest = {
      version: FILM_STRIPE_VERSION, colors: ['#ff0000', '#0000ff', '#00ff00'], frames: 0, framePositions: [],
      thumbs: { width: 32, height: 18, columns: 2 }, source: SOURCE, start: 0, end: 1, createdAt: '',
    } as FilmStripeManifest;

    const [blue, green] = await Promise.all([filmStripeThumbPath(dir, manifest, 1), filmStripeThumbPath(dir, manifest, 2)]);
    expect((await meanColor(blue!))[2]).toBeGreaterThan(180);
    expect((await meanColor(green!))[1]).toBeGreaterThan(180);
    expect((await readdir(dir)).sort()).toEqual(['thumb-000.webp', 'thumb-001.webp', 'thumb-002.webp']);
    expect(await filmStripeThumbPath(dir, manifest, 3)).toBeNull();
  });

  it('has no thumbnail for a stripe computed before thumbnails existed', async () => {
    const manifest = { version: 2, colors: ['#ff0000'], frames: 0, framePositions: [], source: SOURCE } as unknown as FilmStripeManifest;
    expect(await filmStripeThumbPath(tmp, manifest, 0)).toBeNull();
  });
});
