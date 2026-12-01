import type { AppConfig, GameFileSummary, AssetCategory, AssetListResponse, ColorSlice, Player } from '../types/config';
import { isStreamActive } from './networkPriority';

const BASE = '/api/backend';

// Error attached with the full parsed body so structured callers (e.g. the
// smaller-image path in the replace modal) can read `oldDims`/`newDims`
// without parsing the message string.
export class ApiError extends Error {
  body: unknown;
  /** HTTP status of the failed response, so callers can branch on it (e.g. a 404
   *  on a game re-fetch means the file was deleted/renamed in another admin tab). */
  status: number;
  constructor(message: string, body: unknown, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.body = body;
    this.status = status;
  }
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    const b = body as { error?: string; message?: string };
    const code = b.error || res.statusText;
    // Surface both the machine-readable error code and any human-readable
    // detail in the same message.
    const msg = b.message ? `${code}: ${b.message}` : code;
    throw new ApiError(msg, body, res.status);
  }
  return res.json() as Promise<T>;
}

// ── Games ──

export async function fetchGames(): Promise<GameFileSummary[]> {
  const data = await apiRequest<{ games: GameFileSummary[] }>(`${BASE}/games`);
  return data.games;
}

export async function fetchColorProfile(imagePath: string): Promise<ColorSlice[]> {
  const data = await apiRequest<{ colors: ColorSlice[] }>(
    `${BASE}/color-profile?image=${encodeURIComponent(imagePath)}`
  );
  return data.colors;
}

export async function fetchGame(fileName: string): Promise<unknown> {
  return apiRequest(`${BASE}/games/${encodeURIComponent(fileName)}`);
}

export async function saveGame(fileName: string, gameFile: unknown): Promise<void> {
  await apiRequest(`${BASE}/games/${encodeURIComponent(fileName)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(gameFile),
  });
}

export async function createGame(fileName: string, gameFile: unknown): Promise<void> {
  await apiRequest(`${BASE}/games`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, gameFile }),
  });
}

/** Generate the example games ("Beispiele") + media and activate the example gameshow. */
export async function createExampleGames(): Promise<{ createdGames: string[]; gameshow: string }> {
  return apiRequest(`${BASE}/games/examples`, { method: 'POST' });
}

/** A gameOrder reference removed from config.json as a side effect of a deletion. */
export interface RemovedGameRef {
  gameshow: string;
  ref: string;
}

export interface GameDeletionResult {
  success: true;
  removedRefs: RemovedGameRef[];
}

/** Delete a game file. Cascades: removes every gameOrder ref to it from all gameshows. */
export async function deleteGame(fileName: string): Promise<GameDeletionResult> {
  return apiRequest<GameDeletionResult>(`${BASE}/games/${encodeURIComponent(fileName)}`, { method: 'DELETE' });
}

/** Delete one instance of a multi-instance game + remove its gameOrder ref from all gameshows. */
export async function deleteGameInstance(fileName: string, instance: string): Promise<GameDeletionResult> {
  return apiRequest<GameDeletionResult>(
    `${BASE}/games/${encodeURIComponent(fileName)}/instances/${encodeURIComponent(instance)}`,
    { method: 'DELETE' },
  );
}

export async function renameGame(fileName: string, newFileName: string): Promise<{ newFileName: string }> {
  return apiRequest(`${BASE}/games/${encodeURIComponent(fileName)}/rename`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newFileName }),
  });
}

/**
 * Convert a single-instance game file to multi-instance: existing content becomes instance "v1",
 * and every bare `gameOrder` ref to it is re-pointed to `<file>/v1`. Idempotent — a file that
 * already has instances is returned unchanged (`alreadyMulti: true`).
 */
export async function convertGameToMulti(fileName: string): Promise<{
  gameFile: unknown;
  rewrittenRefs: RemovedGameRef[];
  alreadyMulti?: boolean;
}> {
  return apiRequest(`${BASE}/games/${encodeURIComponent(fileName)}/convert-to-multi`, {
    method: 'POST',
  });
}

// ── Bandle Catalog ──

export async function fetchBandleCatalog(): Promise<import('@/types/config').BandleCatalogEntry[]> {
  return apiRequest<import('@/types/config').BandleCatalogEntry[]>(`${BASE}/bandle/catalog`);
}

export async function fetchBandleUsedSongs(): Promise<string[]> {
  const data = await apiRequest<{ folders: string[] }>(`${BASE}/bandle/used-songs`);
  return data.folders;
}

// ── Config ──

export async function fetchConfig(): Promise<AppConfig> {
  return apiRequest<AppConfig>(`${BASE}/config`);
}

/** Deleted players kept in the local bin (`players-bin.json`). See specs/players.md ("Player bin"). */
export async function fetchPlayerBin(): Promise<Player[]> {
  const data = await apiRequest<{ players?: Player[] }>(`${BASE}/player-bin`);
  return Array.isArray(data.players) ? data.players : [];
}

export async function saveConfig(config: AppConfig): Promise<void> {
  await apiRequest(`${BASE}/config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
  });
}

// ── Unload beacons ──
//
// Last-gasp writes fired from `pagehide`, when an ordinary fetch would be aborted
// with the document. `keepalive` lets the request outlive the page but caps the
// body at ~64 KiB, and game files already exceed that, so oversized payloads fall
// back to a plain fetch (may be killed — still better than guaranteed loss). The
// primary path for those is the `visibilitychange` flush, which fires earlier and
// has no size limit. `sendBeacon` is not usable here: it is POST-only and both
// routes are PUT. See specs/admin-save-queue.md.

const KEEPALIVE_MAX_BYTES = 60 * 1024;

function beaconPut(url: string, payload: unknown): void {
  const body = JSON.stringify(payload);
  try {
    void fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: body.length <= KEEPALIVE_MAX_BYTES,
    }).catch(() => { /* fire-and-forget: the page is going away */ });
  } catch { /* ignore */ }
}

export function saveConfigBeacon(config: AppConfig): void {
  beaconPut(`${BASE}/config`, config);
}

export function saveGameBeacon(fileName: string, gameFile: unknown): void {
  beaconPut(`${BASE}/games/${encodeURIComponent(fileName)}`, gameFile);
}

// ── Assets ──

export async function fetchAssets(category: AssetCategory): Promise<AssetListResponse> {
  return apiRequest<AssetListResponse>(`${BASE}/assets/${category}`);
}

export interface ImageDimensionsResult {
  /** Map of category-relative path → natural pixel dimensions (raster images only).
   *  Always populated synchronously by the server (probes any missing files). Empty
   *  for non-`images` categories. Backs the DAM "Niedrige Auflösung" filter and
   *  "Auflösung" sort. */
  dimensions: Record<string, { width: number; height: number }>;
}

export async function fetchImageDimensions(category: AssetCategory): Promise<ImageDimensionsResult> {
  return apiRequest<ImageDimensionsResult>(`${BASE}/assets/${category}/dimensions`);
}

const CHUNK_SIZE = 2 * 1024 * 1024; // 2 MB
const CHUNK_THRESHOLD = 10 * 1024 * 1024; // 10 MB — files above this use chunked upload
const THROTTLED_SPEED = 2 * 1024 * 1024; // 2 MB/s when video is playing

/** Whether the current chunked upload is being throttled (for UI display). */
let _throttled = false;
export function isUploadThrottled() { return _throttled; }

export async function uploadAsset(
  category: AssetCategory,
  file: File,
  subfolder?: string,
  onProgress?: (percent: number, loaded?: number, total?: number) => void,
  onPhase?: (phase: 'uploading' | 'processing') => void,
  signal?: AbortSignal,
): Promise<string> {
  if (file.size > CHUNK_THRESHOLD) {
    return uploadAssetChunked(category, file, subfolder, onProgress, onPhase, signal);
  }
  return uploadAssetSingle(category, file, subfolder, onProgress, onPhase, signal);
}

/** Original single-request upload for small files. */
function uploadAssetSingle(
  category: AssetCategory,
  file: File,
  subfolder?: string,
  onProgress?: (percent: number, loaded?: number, total?: number) => void,
  onPhase?: (phase: 'uploading' | 'processing') => void,
  signal?: AbortSignal,
): Promise<string> {
  const formData = new FormData();
  formData.append('file', file);
  const url = subfolder
    ? `${BASE}/assets/${category}/upload?subfolder=${encodeURIComponent(subfolder)}`
    : `${BASE}/assets/${category}/upload`;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) {
        const pct = Math.round((e.loaded / e.total) * 100);
        onProgress?.(pct, e.loaded, e.total);
        if (pct >= 100) {
          onPhase?.('processing');
        }
      }
    });

    xhr.upload.addEventListener('load', () => {
      onPhase?.('processing');
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText) as { fileName: string };
          resolve(data.fileName);
        } catch {
          reject(new Error('Invalid server response'));
        }
      } else {
        try {
          const body = JSON.parse(xhr.responseText) as { error?: string };
          reject(new Error(body.error || xhr.statusText));
        } catch {
          reject(new Error(xhr.statusText));
        }
      }
    });

    xhr.addEventListener('error', () => reject(new Error('Upload fehlgeschlagen')));
    xhr.addEventListener('abort', () => reject(new DOMException('Upload abgebrochen', 'AbortError')));

    if (signal) {
      if (signal.aborted) {
        xhr.abort();
        return;
      }
      signal.addEventListener('abort', () => xhr.abort(), { once: true });
    }

    xhr.send(formData);
  });
}

/** Chunked upload for large files with dynamic throttling. */
async function uploadAssetChunked(
  category: AssetCategory,
  file: File,
  subfolder?: string,
  onProgress?: (percent: number, loaded?: number, total?: number) => void,
  onPhase?: (phase: 'uploading' | 'processing') => void,
  signal?: AbortSignal,
): Promise<string> {
  const uploadId = crypto.randomUUID();
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  let uploaded = 0;

  const sfParam = subfolder ? `&subfolder=${encodeURIComponent(subfolder)}` : '';

  try {
    for (let i = 0; i < totalChunks; i++) {
      if (signal?.aborted) throw new DOMException('Upload abgebrochen', 'AbortError');

      const start = i * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, file.size);
      const chunk = file.slice(start, end);

      const chunkStart = performance.now();

      const form = new FormData();
      form.append('chunk', chunk);

      const res = await fetch(
        `${BASE}/assets/${category}/upload-chunk?uploadId=${uploadId}&chunkIndex=${i}&totalChunks=${totalChunks}&fileName=${encodeURIComponent(file.name)}${sfParam}`,
        { method: 'POST', body: form, signal },
      );
      const resBody = await res.json().catch(() => ({ error: res.statusText }));
      if (!res.ok) {
        throw new Error((resBody as { error?: string }).error || res.statusText);
      }

      uploaded += (end - start);
      const pct = Math.round((uploaded / file.size) * 100);
      onProgress?.(pct, uploaded, file.size);

      // Dynamic throttle: if a video is playing, limit to THROTTLED_SPEED
      const streaming = isStreamActive();
      _throttled = streaming;
      if (streaming && i < totalChunks - 1) {
        const chunkBytes = end - start;
        const elapsed = (performance.now() - chunkStart) / 1000;
        const targetTime = chunkBytes / THROTTLED_SPEED;
        const delay = Math.max(0, targetTime - elapsed);
        if (delay > 0) {
          await new Promise<void>(r => {
            const timer = setTimeout(r, delay * 1000);
            signal?.addEventListener('abort', () => { clearTimeout(timer); r(); }, { once: true });
          });
        }
      }
    }

    _throttled = false;

    // All chunks sent — finalize
    onPhase?.('processing');

    const finalRes = await fetch(`${BASE}/assets/${category}/upload-finalize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId, fileName: file.name, totalChunks, subfolder }),
      signal,
    });
    if (!finalRes.ok) {
      const body = await finalRes.json().catch(() => ({ error: finalRes.statusText }));
      throw new Error((body as { error?: string }).error || finalRes.statusText);
    }
    const data = await finalRes.json() as { fileName: string };
    return data.fileName;
  } catch (e) {
    _throttled = false;
    // Best-effort cleanup on abort/error
    fetch(`${BASE}/assets/${category}/upload-abort`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
    }).catch(() => {});
    throw e;
  }
}

export interface VideoTrackInfo {
  index: number;
  codec: string;
  codecLong: string;
  channels: number;
  channelLayout: string;
  language: string;
  name: string;
  isDefault: boolean;
  browserCompatible: boolean;
}

export interface VideoStreamInfo {
  width: number;
  height: number;
  codec: string;
  codecLong: string;
  fps: number;
  duration: number;
  bitrate: number;
  fileSize: number;
  isHdr: boolean;
  colorTransfer: string;
  colorPrimaries: string;
  pixFmt: string;
  /** True when the `moov` atom sits at the start of the file so the browser can seek
   *  without downloading the whole payload. Camera-origin files (iPhone/GoPro/DSLR) and
   *  raw editor exports often have `moov` at the end — scrubbing those in a browser looks
   *  like the video "hangs on jump" because each seek forces a full-file preload. */
  faststart: boolean;
}

export interface VideoProbeResult {
  tracks: VideoTrackInfo[];
  needsTranscode: boolean;
  videoInfo: VideoStreamInfo | null;
  /** True when the source file was reachable at probe time, false when served from the
   *  persistent probe cache because the file is offline (dangling reference symlink). */
  sourceOnline?: boolean;
}

// Client-side probe cache — avoids redundant HTTP round-trips when multiple questions
// reference the same video file (e.g. collapsing one marker editor and expanding another).
const probeCache = new Map<string, { promise: Promise<VideoProbeResult>; ts: number }>();
const PROBE_CACHE_TTL = 5 * 60_000; // 5 minutes

/** Which track variants have cache files on disk for a given (video, start, end). */
export interface CachedTracks {
  compressed: number[];
  sdr: number[];
  hasNoTrackCompressed: boolean;
  hasNoTrackSdr: boolean;
}

export async function fetchCachedTracks(video: string, start: number, end: number): Promise<CachedTracks> {
  return apiRequest<CachedTracks>(
    `${BASE}/assets/videos/cached-tracks?video=${encodeURIComponent(video)}&start=${start}&end=${end}`,
  );
}

export async function probeVideo(filePath: string): Promise<VideoProbeResult> {
  const now = Date.now();
  const cached = probeCache.get(filePath);
  if (cached && now - cached.ts < PROBE_CACHE_TTL) return cached.promise;
  const promise = apiRequest<VideoProbeResult>(`${BASE}/assets/videos/probe?path=${encodeURIComponent(filePath)}`);
  probeCache.set(filePath, { promise, ts: now });
  // On failure, evict so a retry can succeed
  promise.catch(() => { probeCache.delete(filePath); });
  return promise;
}

export interface FaststartEvent {
  /** 0–100 while the remux runs. Sent periodically as ffmpeg reports progress. */
  percent?: number;
  /** Server short-circuit: the file was already faststart-clean, nothing to do. */
  alreadyFaststart?: boolean;
  /** Terminal: remux completed successfully. */
  done?: boolean;
  /** Terminal: ffmpeg failed. */
  error?: string;
}

/** Rewrite an MP4/MOV file with the `moov` atom at the start so browsers can seek without
 *  downloading the whole payload. The server runs the ffmpeg remux **independently of this
 *  HTTP request** — if the caller aborts (tab reload, navigation, `signal.abort()`), the
 *  remux keeps going to completion. A later call for the same file will either see
 *  `alreadyFaststart: true` (if it finished meanwhile) or re-subscribe to the in-flight
 *  progress stream.
 *
 *  The response is either JSON (short-circuit: already faststart-clean) or SSE carrying
 *  `FaststartEvent` records. The helper normalises both into a single `onEvent` callback. */
export async function faststartVideo(
  filePath: string,
  onEvent?: (ev: FaststartEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE}/assets/videos/faststart`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath }),
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    // Short-circuit path: already faststart-clean. Emit one event for callers that render
    // progress based on the stream.
    const data = await res.json() as FaststartEvent;
    onEvent?.(data);
    return;
  }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const event = JSON.parse(line.slice(6)) as FaststartEvent;
      onEvent?.(event);
      if (event.error) throw new Error(event.error);
    }
  }
}

/** Peek at whether a faststart remux is currently running for a given file (so a freshly
 *  reloaded client can pick the progress bar up where the previous session left off
 *  instead of silently waiting for ffmpeg to finish). */
export async function fetchFaststartStatus(filePath: string): Promise<{ running: boolean; percent: number | null }> {
  return apiRequest(`${BASE}/assets/videos/faststart-status?path=${encodeURIComponent(filePath)}`);
}

// Full-file transcoding (HDR→SDR and audio→AAC) has been removed from the client. The
// cache-based mechanic (segment cache + track remux with AAC audio) replaces it. The server
// still exposes POST /api/backend/assets/videos/transcode but no UI calls it.

export interface WarmPreviewVideo {
  path: string;
  needsHdrProbe: boolean;
  isHdr: boolean | null;
}

export async function fetchWarmPreview(): Promise<{ videos: WarmPreviewVideo[] }> {
  return apiRequest(`${BASE}/assets/videos/warm-preview`);
}

export async function warmAllVideoCaches(selected?: Array<{ path: string; hdrProbe: boolean }>): Promise<{ queued: number }> {
  return apiRequest(`${BASE}/assets/videos/warm-all`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ selected }),
  });
}

/** Operator-visible toggle for background-encoding priority. See
 *  [specs/server-asset-priority.md](../../specs/server-asset-priority.md). */
export type CacheMode = 'balanced' | 'max';

export async function fetchCacheMode(): Promise<CacheMode> {
  const { mode } = await apiRequest<{ mode: CacheMode }>(`${BASE}/cache-mode`);
  return mode;
}

export async function setCacheMode(mode: CacheMode): Promise<CacheMode> {
  const res = await apiRequest<{ mode: CacheMode }>(`${BASE}/cache-mode`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode }),
  });
  return res.mode;
}

/** Operator-configurable NAS sync settings. See
 *  [specs/nas-sync-config.md](../../specs/nas-sync-config.md). */
export interface NasSyncConfig {
  /** Configured NAS base path (persisted). */
  basePath: string;
  /** Master on/off switch for sync write/propagation (persisted, applies live). */
  enabled: boolean;
  /** NAS_BASE resolved at server boot — the path currently in effect. */
  activeBasePath: string;
  /** True when `basePath !== activeBasePath`: a restart is needed to apply the new path. */
  restartRequired: boolean;
}

export async function fetchNasSyncConfig(): Promise<NasSyncConfig> {
  return apiRequest<NasSyncConfig>(`${BASE}/nas-sync-config`);
}

export async function setNasSyncConfig(
  partial: { basePath?: string; enabled?: boolean },
): Promise<NasSyncConfig> {
  return apiRequest<NasSyncConfig>(`${BASE}/nas-sync-config`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(partial),
  });
}

export interface WarmupSdrEvent {
  percent?: number;
  done?: boolean;
  cached?: boolean;
  error?: string;
}

/**
 * Check if an HDR→SDR cached segment exists for the given video/range/track.
 * Returns true if the cache file is ready, false otherwise.
 */
export async function checkSdrCache(
  video: string,
  start: number,
  end: number,
  track?: number,
): Promise<boolean> {
  const params = new URLSearchParams({ video, start: String(start), end: String(end) });
  if (track !== undefined) params.set('track', String(track));
  const res = await fetch(`${BASE}/assets/videos/sdr-cache-status?${params}`);
  if (!res.ok) return false;
  const data = await res.json() as { cached: boolean };
  return data.cached;
}

/** Shared POST+SSE helper: sends {video,start,end,track?}, returns JSON immediately if the
 *  server reports the cache already exists, else streams `data: { percent }` events.
 *  Accepts an optional AbortSignal so the caller can cancel (e.g. preview paused > 10 s,
 *  see specs/video-caching.md idle-cancel). */
async function runSegmentWarmup(
  endpoint: 'warmup-sdr' | 'warmup-compressed',
  video: string,
  start: number,
  end: number,
  onEvent: ((event: WarmupSdrEvent) => void) | undefined,
  track: number | undefined,
  signal: AbortSignal | undefined,
): Promise<void> {
  const res = await fetch(`${BASE}/assets/videos/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ video, start, end, ...(track !== undefined && { track }) }),
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    const data = await res.json() as WarmupSdrEvent;
    onEvent?.(data);
    return;
  }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  // try/finally: without releasing the reader, an abort or a thrown warmup
  // error left the SSE response body open. Each skipped question leaked one
  // connection, and Firefox's 6-per-origin cap then starved the whole tab —
  // including the video request the round depends on.
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const event = JSON.parse(line.slice(6)) as WarmupSdrEvent;
        onEvent?.(event);
        if (event.error) throw new Error(event.error);
      }
    }
  } finally {
    try { await reader.cancel(); } catch { /* already closed */ }
    reader.releaseLock();
  }
}

/**
 * Pre-transcode an HDR video segment to SDR.
 * Returns SSE stream; calls onEvent for each progress update.
 */
export async function warmupSdr(
  video: string,
  start: number,
  end: number,
  onEvent?: (event: WarmupSdrEvent) => void,
  track?: number,
  signal?: AbortSignal,
): Promise<void> {
  return runSegmentWarmup('warmup-sdr', video, start, end, onEvent, track, signal);
}

/**
 * Pre-transcode a SDR video segment (H.264 CRF 23, max 1080p).
 * Returns SSE stream; calls onEvent for each progress update.
 */
export async function warmupCompressed(
  video: string,
  start: number,
  end: number,
  onEvent?: (event: WarmupSdrEvent) => void,
  track?: number,
  signal?: AbortSignal,
): Promise<void> {
  return runSegmentWarmup('warmup-compressed', video, start, end, onEvent, track, signal);
}

// ── Random-frame prerender (offline fallback frames for the Zufallsbild game) ──

export interface RandomFramePrerenderItem {
  path: string;
  /** Question's original (pre-shuffle) index — frames are stored per question. */
  index: number;
  frameStart?: number;
  frameEnd?: number;
}

export interface RandomFramePrerenderEvent {
  percent?: number;
  done?: boolean;
  failures?: number;
  /** Per-item success: the question key (`<path>#<index>`) and how many variants were written. */
  key?: string;
  count?: number;
  /** Per-item failure (does not abort the batch). */
  itemError?: string;
}

/** Manifest key for a (video path, question index) pair — must match the server's `prerenderKey`. */
export function randomFramePrerenderKey(path: string, index: number): string {
  return `${path}#${index}`;
}

/**
 * Prerender (download) N fallback frame variants per question so the show works when the
 * source video is unreachable. Streams SSE progress; re-running refills with fresh frames.
 */
export async function prerenderRandomFrames(
  items: RandomFramePrerenderItem[],
  onEvent?: (event: RandomFramePrerenderEvent) => void,
  count?: number,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE}/assets/videos/random-frame/prerender`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, ...(count !== undefined && { count }) }),
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      onEvent?.(JSON.parse(line.slice(6)) as RandomFramePrerenderEvent);
    }
  }
}

/** Mark which downloaded variant (raw slot index) is shown first for a question. */
export async function selectRandomFramePrerendered(path: string, index: number, first: number): Promise<void> {
  const res = await fetch(`${BASE}/assets/videos/random-frame/prerender-select`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, index, first }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
}

/** Re-extract a single fresh frame for one downloaded variant (raw slot; source must be reachable). */
export async function reloadRandomFramePrerendered(
  path: string, index: number, slot: number, frameStart?: number, frameEnd?: number,
): Promise<void> {
  const res = await fetch(`${BASE}/assets/videos/random-frame/prerender-reload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, index, slot, ...(frameStart !== undefined && { frameStart }), ...(frameEnd !== undefined && { frameEnd }) }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
}

/** Whether a video source can be read right now (local or NAS mounted). */
export async function getRandomFrameSourceReachable(path: string): Promise<boolean> {
  const params = new URLSearchParams({ path });
  const res = await fetch(`${BASE}/assets/videos/random-frame/source-reachable?${params}`);
  if (!res.ok) return false;
  const data = await res.json() as { reachable: boolean };
  return !!data.reachable;
}

export interface RandomFramePrerenderStatus {
  /** Number of downloaded fallback frames. */
  count: number;
  /** Index of the variant marked shown-first. */
  first: number;
}

/** Per-question prerender status (count + which variant is first), keyed by `<path>#<index>`. */
export async function getRandomFramePrerenderStatus(keys: string[]): Promise<Record<string, RandomFramePrerenderStatus>> {
  if (keys.length === 0) return {};
  const params = new URLSearchParams({ keys: keys.join('|') });
  const res = await fetch(`${BASE}/assets/videos/random-frame/prerender-status?${params}`);
  if (!res.ok) return {};
  const data = await res.json() as { status: Record<string, RandomFramePrerenderStatus> };
  return data.status ?? {};
}

// ── Film stripes (precomputed colour stripe + preview frames for the Filmstreifen game) ──

export interface FilmStripeStatus {
  /** A stripe is in the cache. */
  ready: boolean;
  /** The video file is unchanged since the stripe was computed. */
  current: boolean;
  /** The video file can be read right now (local or NAS). */
  sourceReachable: boolean;
  frames: number;
  /** The stripe's colours, for a preview. Empty when not ready. */
  colors: string[];
  /** For each still, the index of its colour. */
  framePositions: number[];
  /** Sampled window in seconds — colour `i` was taken at `start + (end − start) · (i + 0.5) / colors.length`. */
  start: number;
  end: number;
  /** Size of the hover-preview thumbnails (one per colour); null on stripes computed before they existed. */
  thumbs: { width: number; height: number } | null;
  /** When the stripe was computed; null when not ready. Cache-buster for the thumbnail URLs. */
  createdAt: string | null;
}


export interface FilmStripePrepareEvent {
  /** First event: the background task the run is tracked under in `system-status`. */
  taskId?: string;
  /** Relative video path the event is about; absent on batch-level events. */
  path?: string;
  /** With `path`: progress of that film. Without: progress of the whole batch. */
  percent?: number;
  ready?: boolean;
  /** Per-film failure (does not abort the batch). */
  itemError?: string;
  done?: boolean;
  failures?: number;
}

/** A film-stripe batch as the `system-status` channel carries it (`meta.filmStripe` of a
 *  `film-stripe` background task). Films run in `paths` order: the first `done` are finished. */
export interface FilmStripeRunMeta {
  paths: string[];
  done: number;
  failed: Array<{ path: string; error: string }>;
  current?: string;
  currentPercent?: number;
}

/** Stripe status per relative video path. */
export async function getFilmStripeStatus(paths: string[]): Promise<Record<string, FilmStripeStatus>> {
  if (paths.length === 0) return {};
  const params = new URLSearchParams({ paths: paths.join('|') });
  const res = await fetch(`${BASE}/assets/videos/film-stripe/status?${params}`);
  if (!res.ok) return {};
  const data = await res.json() as { status: Record<string, FilmStripeStatus> };
  return data.status ?? {};
}

/**
 * Compute the stripes of the given videos. Streams SSE progress. A stripe that is
 * already current is kept unless `force`.
 */
export async function prepareFilmStripes(
  paths: string[],
  onEvent?: (event: FilmStripePrepareEvent) => void,
  force?: boolean,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${BASE}/assets/videos/film-stripe/prepare`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths, ...(force && { force: true }) }),
    signal,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      onEvent?.(JSON.parse(line.slice(6)) as FilmStripePrepareEvent);
    }
  }
}

export interface MissingCacheEntry {
  game: string;
  instance: string | null;
  questionIndex: number;
  video: string;
  start: number;
  end: number;
  track?: number;
  kind: 'compressed' | 'sdr';
}

/** Wipe SDR + compressed segment caches and the HDR metadata cache. Caches regenerate
 *  on demand, so clearing is safe between events. */
export async function clearAllCaches(): Promise<{ cleared: { sdr: number; compressed: number; hdr: number } }> {
  return apiRequest(`${BASE}/caches/clear`, { method: 'POST' });
}

/** Starts a new deck session: every show tab deals new question orders and drops
 *  its "Zurück zu Frage N" offer. See specs/crash-recovery.md. */
export async function resetDeckSession(): Promise<{ id: string }> {
  return apiRequest(`${BASE}/deck-session/reset`, { method: 'POST' });
}

/** Pre-flight: which video-guess segment caches are missing for the active (or named)
 *  gameshow. Shown as a warning banner on HomeScreen. */
export async function fetchCacheStatus(gameshow?: string, allLanguages = false): Promise<{ gameshow: string; total: number; missing: MissingCacheEntry[] }> {
  const params = new URLSearchParams();
  if (gameshow) params.set('gameshow', gameshow);
  if (allLanguages) params.set('allLanguages', '1');
  const qs = params.toString();
  const url = qs ? `${BASE}/cache-status?${qs}` : `${BASE}/cache-status`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`cache-status ${res.status}`);
  return res.json();
}

export interface WarmAllEvent {
  index?: number;
  total?: number;
  current?: MissingCacheEntry;
  percent?: number;
  phase?: string;
  error?: string;
  done?: boolean;
  warmed?: number;
  failed?: Array<MissingCacheEntry & { error: string }>;
}

/** Warm every missing cache for a gameshow through the shared background queue.
 *  Streams SSE progress until `done: true`. The server does NOT abort on client
 *  disconnect — encodes survive a reload/navigation. Pass a signal only if you
 *  want to stop consuming SSE events locally; to actually cancel server work,
 *  call `cancelWarmAllCaches()`. Progress after reload is observable via the
 *  `system-status` WebSocket (`processes.backgroundTasks` of type
 *  `sdr-warmup` / `compressed-warmup`). */
export async function warmAllCaches(
  onEvent: (event: WarmAllEvent) => void,
  gameshow?: string,
  signal?: AbortSignal,
  allLanguages = false,
): Promise<void> {
  const params = new URLSearchParams();
  if (gameshow) params.set('gameshow', gameshow);
  if (allLanguages) params.set('allLanguages', '1');
  const qs = params.toString();
  const url = qs ? `${BASE}/cache-warm-all?${qs}` : `${BASE}/cache-warm-all`;
  const res = await fetch(url, { method: 'POST', signal });
  if (!res.ok) throw new Error(`cache-warm-all ${res.status}`);
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      onEvent(JSON.parse(line.slice(6)) as WarmAllEvent);
    }
  }
}

/** Cancel the active warm-all run, if any. Aborts the server-side AbortController
 *  that all encodes share, so ffmpeg processes terminate and queued tasks bail out. */
export async function cancelWarmAllCaches(): Promise<{ cancelled: boolean }> {
  const res = await fetch(`${BASE}/cache-warm-all/cancel`, { method: 'POST' });
  if (!res.ok) throw new Error(`cache-warm-all/cancel ${res.status}`);
  return res.json();
}

export async function fetchVideoCover(fileName: string): Promise<{ posterPath: string | null; logs: string[] }> {
  const res = await fetch(`${BASE}/assets/videos/fetch-cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName }),
  });
  const data = await res.json() as { posterPath?: string | null; logs?: string[]; error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { logs: data.logs ?? [] });
  return { posterPath: data.posterPath ?? null, logs: data.logs ?? [] };
}

// ── Reference-only videos (see specs/video-references.md) ──

export interface ReferenceRoot {
  path: string;
  reachable: boolean;
  /** Optional human-friendly name (e.g. "Home" for the user's home directory). */
  label?: string;
}

export interface ReferenceBrowseEntry {
  name: string;
  kind: 'dir' | 'file';
  size?: number;
  mtime?: number;
}

export interface ReferenceBrowseResponse {
  path: string;
  parent: string | null;
  entries: ReferenceBrowseEntry[];
}

export async function listReferenceRoots(): Promise<ReferenceRoot[]> {
  const data = await apiRequest<{ roots: ReferenceRoot[] }>(`${BASE}/assets/videos/reference-roots`);
  return data.roots;
}

export async function browseReferencePaths(absPath: string): Promise<ReferenceBrowseResponse> {
  return apiRequest<ReferenceBrowseResponse>(
    `${BASE}/assets/videos/reference-browse?path=${encodeURIComponent(absPath)}`,
  );
}

export async function addVideoReference(
  sourcePath: string,
  options?: { subfolder?: string; name?: string },
): Promise<{ fileName: string; relPath: string }> {
  return apiRequest<{ fileName: string; relPath: string }>(
    `${BASE}/assets/videos/add-reference`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath,
        subfolder: options?.subfolder || undefined,
        name: options?.name || undefined,
      }),
    },
  );
}

// ── Video-guess lock precheck (see specs/video-guess-lock.md) ──

export interface UnlockPrecheckResponse {
  missing: string[];
  offlineReferences: string[];
}

export async function unlockPrecheck(
  gameFileName: string,
  instance: string,
): Promise<UnlockPrecheckResponse> {
  return apiRequest<UnlockPrecheckResponse>(
    `${BASE}/games/${encodeURIComponent(gameFileName)}/instances/${encodeURIComponent(instance)}/unlock-precheck`,
    { method: 'POST' },
  );
}

export async function downloadImageFromUrl(
  category: AssetCategory,
  url: string,
  subfolder?: string,
  desiredName?: string,
): Promise<string> {
  const data = await apiRequest<{ fileName: string }>(`${BASE}/assets/${category}/download-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      url,
      subfolder: subfolder || undefined,
      desiredName: desiredName || undefined,
    }),
  });
  return data.fileName;
}

export async function createAssetFolder(category: AssetCategory, folderPath: string): Promise<void> {
  await apiRequest(`${BASE}/assets/${category}/mkdir`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ folderPath }),
  });
}

// ── Image search + replace (DAM "Ersetzen" flow) ─────────────────────────────

export type ImageSearchProvider = 'ddg' | 'commons' | 'github-svg';

export interface ImageSearchResult {
  url: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  source: ImageSearchProvider;
  title?: string;
  license?: string;
}

export interface ImageSearchResponse {
  results: ImageSearchResult[];
  partial: boolean;
  errors?: Partial<Record<ImageSearchProvider, string>>;
  page: number;
  hasMore: boolean;
}

export async function searchImages(
  query: string,
  opts: { limit?: number; providers?: ImageSearchProvider[]; page?: number } = {},
): Promise<ImageSearchResponse> {
  return apiRequest<ImageSearchResponse>(`${BASE}/assets/images/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      ...(opts.limit ? { limit: opts.limit } : {}),
      ...(opts.providers ? { providers: opts.providers } : {}),
      ...(opts.page ? { page: opts.page } : {}),
    }),
  });
}

export interface ImageReplaceResult {
  success: true;
  target: string;
  newFilename: string;
  oldDims?: { w: number; h: number };
  newDims: { w: number; h: number };
  oldSize: number;
  newSize: number;
  extensionChanged: boolean;
  rewrittenGames: number;
  backupPath: string;
  version: number;
  dryRun?: boolean;
}

export interface ImageReplaceNoChange { noChange: true }
export interface ImageReplaceSmallerError {
  error: 'smaller';
  oldDims: { w: number; h: number };
  newDims: { w: number; h: number };
}

export type ImageReplaceResponse = ImageReplaceResult | ImageReplaceNoChange;

// Replace via URL (server fetches it; Google/Bing image-result redirects are
// unwrapped server-side). Set `force: true` to bypass the smaller-in-both-dims
// guard; set `dryRun: true` to preview without writing.
export async function replaceImageFromUrl(
  target: string,
  url: string,
  opts: { force?: boolean; dryRun?: boolean } = {},
): Promise<ImageReplaceResponse> {
  return apiRequest<ImageReplaceResponse>(`${BASE}/assets/images/replace`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, url, ...opts }),
  });
}

// Replace via direct file (drag-and-drop or clipboard paste). The target
// filename is preserved unless the file format differs from the original — in
// which case the server uses the new extension and rewrites every game ref.
export async function replaceImageFromFile(
  target: string,
  file: File | Blob,
  opts: { force?: boolean; dryRun?: boolean } = {},
): Promise<ImageReplaceResponse> {
  const form = new FormData();
  form.append('target', target);
  form.append('file', file);
  if (opts.force) form.append('force', 'true');
  if (opts.dryRun) form.append('dryRun', 'true');
  return apiRequest<ImageReplaceResponse>(`${BASE}/assets/images/replace`, {
    method: 'POST',
    body: form,
  });
}

// ── Local-AI image upscaler (see specs/dam-image-upscale.md) ──

export type UpscaleModel = 'ultramix_balanced' | 'ultrasharp' | 'digital_art';
export type UpscaleScale = 1.5 | 2 | 3 | 4;
export const UPSCALE_SCALES: readonly UpscaleScale[] = [1.5, 2, 3, 4];

export interface UpscalerInfo {
  available: boolean;
  models: UpscaleModel[];
  scales: UpscaleScale[];
  supportedExts: string[];
}

export interface UpscaleDryRunResult {
  success: true;
  target: string;
  newDims: { w: number; h: number };
  newSize: number;
  previewUrl: string;
  durationMs: number;
  cached: boolean;
  cacheKey: string;
}

export interface UpscaleConfirmResult extends ImageReplaceResult {
  durationMs: number;
}

export async function fetchUpscalerInfo(): Promise<UpscalerInfo> {
  return apiRequest<UpscalerInfo>(`${BASE}/assets/images/upscale/info`);
}

export async function upscaleImageDryRun(
  target: string,
  model: UpscaleModel,
  scale: UpscaleScale,
  progressId?: string,
): Promise<UpscaleDryRunResult> {
  return apiRequest<UpscaleDryRunResult>(`${BASE}/assets/images/upscale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, model, scale, dryRun: true, ...(progressId ? { progressId } : {}) }),
  });
}

export async function upscaleImageConfirm(
  target: string,
  model: UpscaleModel,
  scale: UpscaleScale,
  progressId?: string,
): Promise<UpscaleConfirmResult> {
  return apiRequest<UpscaleConfirmResult>(`${BASE}/assets/images/upscale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, model, scale, dryRun: false, ...(progressId ? { progressId } : {}) }),
  });
}

// URL for the SSE progress stream. Caller opens an EventSource here BEFORE
// firing the POST so the server-side listener is registered when the first
// percent arrives.
export function upscaleProgressUrl(progressId: string): string {
  return `${BASE}/assets/images/upscale/progress/${encodeURIComponent(progressId)}`;
}

// `batchId` groups multiple deletes (e.g. bulk select) into one undoable batch server-side.
// Callers passing the same batchId across several deleteAsset calls will get a single
// undo record covering all of them. Omit for one-off deletes.
export async function deleteAsset(
  category: AssetCategory, filePath: string, batchId?: string,
): Promise<void> {
  const query = batchId ? `?batchId=${encodeURIComponent(batchId)}` : '';
  const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
  await apiRequest(`${BASE}/assets/${category}/${encodedPath}${query}`, { method: 'DELETE' });
}

export interface UndoDeleteResult {
  success: true;
  restored: number;
  conflicts: string[];
}

export async function undoLastDelete(): Promise<UndoDeleteResult> {
  return apiRequest<UndoDeleteResult>(`${BASE}/assets/undo-delete`, { method: 'POST' });
}

// ── Papierkorb (trash view) ───────────────────────────────────────────────
// Backs the DAM's Papierkorb pseudo-folder. The trash directory is hidden from
// `express.static` (dotfile-prefixed), so file previews go through `trashStreamUrl`.

export type TrashMediaType = 'image' | 'audio' | 'video' | 'other';

export interface TrashEntry {
  originalPath: string;
  isDirectory: boolean;
  sizeBytes: number;
  mediaType: TrashMediaType;
}

export interface TrashBatch {
  batchId: string;
  createdAt: number;
  expiresAt: number;
  sizeBytes: number;
  isCurrent: boolean;
  entries: TrashEntry[];
}

export interface TrashRestoreResult { success: true; restored: number; conflicts: string[]; }
export interface TrashPurgeResult { success: true; purged: number; batches: number; }

export async function listTrash(category: AssetCategory): Promise<{ batches: TrashBatch[] }> {
  return apiRequest<{ batches: TrashBatch[] }>(`${BASE}/assets/${category}/trash`);
}

/** Direct children of a path inside a trash batch — for the folder-navigation UI. */
export async function listTrashChildren(
  category: AssetCategory, batchId: string, path: string,
): Promise<{ entries: TrashEntry[] }> {
  const b = encodeURIComponent(batchId);
  const p = encodeURIComponent(path);
  return apiRequest<{ entries: TrashEntry[] }>(`${BASE}/assets/${category}/trash/list?batchId=${b}&path=${p}`);
}

/** Every trashed file across every surviving batch, flattened with batch
 *  metadata attached. Used by the Papierkorb search so it can match against
 *  files nested inside soft-deleted folders (which the top-level `/trash`
 *  listing collapses into single folder rows). Folders themselves are not
 *  emitted — only leaf files. */
export interface TrashDeepEntry {
  batchId: string;
  batchCreatedAt: number;
  batchExpiresAt: number;
  originalPath: string;
  sizeBytes: number;
  mediaType: TrashMediaType;
}

export async function listTrashAll(category: AssetCategory): Promise<{ entries: TrashDeepEntry[] }> {
  return apiRequest<{ entries: TrashDeepEntry[] }>(`${BASE}/assets/${category}/trash/all`);
}

export async function restoreTrash(
  category: AssetCategory, batchId: string, items?: string[],
): Promise<TrashRestoreResult> {
  return apiRequest<TrashRestoreResult>(`${BASE}/assets/${category}/trash/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(items === undefined ? { batchId } : { batchId, items }),
  });
}

export async function purgeTrash(
  category: AssetCategory, opts: { batchId?: string; items?: string[] } = {},
): Promise<TrashPurgeResult> {
  return apiRequest<TrashPurgeResult>(`${BASE}/assets/${category}/trash/purge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(opts),
  });
}

export function trashStreamUrl(category: AssetCategory, batchId: string, originalPath: string): string {
  const b = encodeURIComponent(batchId);
  const p = encodeURIComponent(originalPath);
  return `${BASE}/assets/${category}/trash/stream?batchId=${b}&path=${p}`;
}

export async function moveAsset(
  category: AssetCategory, from: string, to: string,
  toCategory?: AssetCategory,
): Promise<void> {
  const body: { from: string; to: string; toCategory?: AssetCategory } = { from, to };
  if (toCategory && toCategory !== category) body.toCategory = toCategory;
  await apiRequest(`${BASE}/assets/${category}/move`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export interface MergeAssetResult {
  success: true;
  rewrittenGames: number;
  cascadedCover?: { keep: string; discard: string };
}

export async function mergeAsset(
  category: AssetCategory,
  keep: string,
  discard: string,
): Promise<MergeAssetResult> {
  return apiRequest<MergeAssetResult>(`${BASE}/assets/${category}/merge`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ keep, discard }),
  });
}

export async function fetchAssetHashes(
  category: AssetCategory,
  files: string[],
): Promise<Record<string, string>> {
  const res = await apiRequest<{ hashes: Record<string, string> }>(`${BASE}/assets/${category}/hashes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files }),
  });
  return res.hashes;
}

// ── YouTube keyword search (DAM "Suchen" tab) ───────────────────────────────
// Metadata-only search; the chosen result is downloaded via youtubeDownload().

export interface YouTubeSearchResult {
  id: string;
  url: string;          // canonical watch URL — passed to youtubeDownload()
  title: string;
  channel?: string;
  duration?: number;    // seconds
  viewCount?: number;
  thumbnailUrl?: string;
}

export interface YouTubeSearchResponse {
  results: YouTubeSearchResult[];
  page: number;
  hasMore: boolean;
}

export async function searchYouTube(
  query: string,
  opts: { limit?: number; page?: number; signal?: AbortSignal } = {},
): Promise<YouTubeSearchResponse> {
  return apiRequest<YouTubeSearchResponse>(`${BASE}/assets/youtube/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      ...(opts.limit ? { limit: opts.limit } : {}),
      ...(opts.page ? { page: opts.page } : {}),
    }),
    signal: opts.signal,
  });
}

export interface YouTubeDownloadEvent {
  phase: 'resolving' | 'downloading' | 'processing' | 'done' | 'error';
  percent?: number;
  title?: string;
  fileName?: string;
  message?: string;
  jobId?: string;
  // Playlist-specific fields (only present for playlist downloads)
  playlistTitle?: string;
  trackIndex?: number;
  trackCount?: number;
}

export interface YtDownloadJob {
  id: string;
  category: string;
  phase: 'resolving' | 'downloading' | 'processing' | 'done' | 'error';
  percent: number;
  title: string;
  fileName?: string;
  error?: string;
  startedAt: number;
  playlistTitle?: string;
  trackIndex?: number;
  trackCount?: number;
  tracks?: { title: string; phase: 'resolving' | 'downloading' | 'processing' | 'done'; percent: number }[];
}

export async function cancelYtDownload(jobId: string): Promise<void> {
  await apiRequest(`${BASE}/yt-download-cancel/${jobId}`, { method: 'POST' });
}

export async function youtubeDownload(
  category: AssetCategory,
  url: string,
  subfolder?: string,
  onEvent?: (event: YouTubeDownloadEvent) => void,
  playlist?: boolean,
): Promise<string> {
  const res = await fetch(`${BASE}/assets/${category}/youtube-download`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, subfolder: subfolder || undefined, playlist: playlist || undefined }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }

  // Parse SSE stream
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fileName = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const event = JSON.parse(line.slice(6)) as YouTubeDownloadEvent;
      onEvent?.(event);
      if (event.phase === 'error') throw new Error(event.message || 'Download fehlgeschlagen');
      if (event.phase === 'done') fileName = event.fileName || '';
    }
  }

  return fileName;
}

// ── Audio cover fetch ─────────────────────────────────────────────────────────

export interface AudioCoverEvent {
  jobId?: string;
  phase: 'searching' | 'done' | 'error' | 'confirm';
  fileIndex?: number;
  fileCount?: number;
  fileName?: string;
  coverPath?: string | null;
  message?: string;
  fileDone?: boolean;
  filePhase?: 'done' | 'error';
  rateLimited?: boolean;
  // Confirm phase fields
  foundArtist?: string;
  foundTrack?: string;
  coverPreview?: string;
  source?: string;
}

export interface AudioCoverJobFile {
  name: string;
  phase: 'pending' | 'searching' | 'done' | 'error';
  coverPath?: string | null;
}

export interface AudioCoverJob {
  id: string;
  phase: 'searching' | 'done' | 'error';
  fileIndex: number;
  fileCount: number;
  fileName: string;
  files: AudioCoverJobFile[];
  startedAt: number;
  error?: string;
}

export async function fetchAudioCoverList(): Promise<string[]> {
  const data = await apiRequest<{ covers: string[] }>(`${BASE}/audio-covers/list`);
  return data.covers;
}

export async function cancelAudioCoverFetch(jobId: string): Promise<void> {
  await apiRequest(`${BASE}/audio-cover-cancel/${jobId}`, { method: 'POST' });
}

export async function dismissAudioCoverJob(jobId: string): Promise<void> {
  await apiRequest(`${BASE}/audio-cover-job/${jobId}`, { method: 'DELETE' });
}

export async function confirmAudioCover(jobId: string, fileIndex: number, accept: boolean): Promise<void> {
  await apiRequest(`${BASE}/audio-cover-confirm/${jobId}/${fileIndex}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accept }),
  });
}

export async function audioCoverFetch(
  files: string[],
  onEvent?: (event: AudioCoverEvent) => void,
): Promise<void> {
  const res = await fetch(`${BASE}/audio-cover-fetch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ files }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error || res.statusText);
  }

  // Parse SSE stream
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue;
      const event = JSON.parse(line.slice(6)) as AudioCoverEvent;
      onEvent?.(event);
      if (event.phase === 'error' && !event.fileIndex) throw new Error(event.message || 'Cover-Fetch fehlgeschlagen');
    }
  }
}

// ── Audio cover override / source metadata ──

export type AudioCoverSource = 'youtube' | 'itunes' | 'musicbrainz' | 'manual' | 'auto';

export interface AudioCoverMetaEntry {
  source: AudioCoverSource;
  setAt: number;
  origin?: { pickedFrom?: string };
}

export type AudioCoverMetaMap = Record<string, AudioCoverMetaEntry>;

export async function fetchAudioCoverMeta(): Promise<AudioCoverMetaMap> {
  const data = await apiRequest<{ meta: AudioCoverMetaMap }>(`${BASE}/audio-cover/meta`);
  return data.meta;
}

export interface OverrideAudioCoverResult {
  success: true;
  coverPath: string;
  version: number;
}

export async function overrideAudioCover(
  audioFileName: string,
  sourceImagePath: string,
): Promise<OverrideAudioCoverResult> {
  return apiRequest<OverrideAudioCoverResult>(`${BASE}/audio-cover/override`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioFileName, sourceImagePath }),
  });
}

export interface ItunesCoverCandidate {
  artist: string;
  track: string;
  url: string;
  source: 'itunes';
}

export type ItunesCoverResult =
  | { success: true; coverPath: string; version: number; source: 'itunes' }
  | { confirmRequired: true; confirmToken: string; candidate: ItunesCoverCandidate };

export async function setItunesAudioCover(
  audioFileName: string,
  confirmToken?: string,
): Promise<ItunesCoverResult> {
  const res = await fetch(`${BASE}/audio-cover/itunes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioFileName, ...(confirmToken ? { confirmToken } : {}) }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    const err = new Error((body as { error?: string }).error || res.statusText) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<ItunesCoverResult>;
}

export async function fetchAssetUsages(
  category: AssetCategory,
  file: string
): Promise<{ fileName: string; title: string; instance?: string; markers?: { start?: number; end?: number }[]; questionIndices?: number[] }[]> {
  const data = await apiRequest<{ games: { fileName: string; title: string; instance?: string; markers?: { start?: number; end?: number }[]; questionIndices?: number[] }[] }>(
    `${BASE}/asset-usages?category=${category}&file=${encodeURIComponent(file)}`
  );
  return data.games;
}

export interface AssetFolderUsageEntry {
  file: string;
  games: { fileName: string; title: string; instance?: string; markers?: { start?: number; end?: number }[]; questionIndices?: number[] }[];
}
export interface AssetFolderUsagesResult {
  truncated: boolean;
  files: AssetFolderUsageEntry[];
}

export async function fetchAssetFolderUsages(
  category: AssetCategory,
  folder: string,
): Promise<AssetFolderUsagesResult> {
  return apiRequest<AssetFolderUsagesResult>(
    `${BASE}/asset-folder-usages?category=${category}&folder=${encodeURIComponent(folder)}`,
  );
}

// Bulk variant of fetchAssetUsages: one HTTP call that scans every game JSON exactly
// once and matches all given file paths in a single pass. Result shape mirrors
// AssetFolderUsages so the delete-confirm modal can merge file + folder probes
// uniformly.
export async function fetchAssetUsagesBulk(
  category: AssetCategory,
  files: string[],
): Promise<AssetFolderUsagesResult> {
  if (files.length === 0) return { truncated: false, files: [] };
  return apiRequest<AssetFolderUsagesResult>(`${BASE}/asset-usages-bulk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category, files }),
  });
}

export interface AssetCategoryUsagesResult {
  truncated: boolean;
  usedFiles: string[];
  /** Subset of `usedFiles` referenced by any `image-guess`-typed game. Always present
   *  in responses (empty for non-image categories). Backs the per-usage threshold of
   *  the DAM "Niedrige Auflösung" filter — image-guess images are rendered at 1920×648
   *  on the projector, every other game at 1920×540. */
  imageGuessFiles: string[];
  /** Subset of `usedFiles` referenced by a game instance that any gameshow's `gameOrder`
   *  plays (an `archive` instance only when a gameshow references it). Backs the DAM
   *  "In Gameshow" filter. */
  gameshowFiles: string[];
}

export async function fetchAssetCategoryUsages(
  category: AssetCategory,
): Promise<AssetCategoryUsagesResult> {
  return apiRequest<AssetCategoryUsagesResult>(
    `${BASE}/asset-category-usages?category=${category}`,
  );
}

// ── System Status ──

export interface SystemStatusResponse {
  server: {
    uptimeSeconds: number;
    nodeVersion: string;
    memoryMB: { rss: number; heapUsed: number; heapTotal: number };
    cpu: { processPercent: number; systemPercent: number; loadAvg: [number, number, number]; cores: number };
    network: {
      bandwidthInPerSec: number;
      bandwidthOutPerSec: number;
      /** Port the server listens on — combine with `localIps` to build a connect URL. */
      port: number;
      /** Non-internal IPv4 addresses, one per interface (e.g. en0 = WiFi). */
      localIps: Array<{ iface: string; address: string }>;
      /** Public/WAN IP, or null when offline / not yet resolved. */
      publicIp: string | null;
    };
    ffmpegAvailable: boolean;
    ytDlpAvailable: boolean;
    ytDlpPath: string | null;
    /** Last unplanned server exit, from logs/last-crash.json; null when there was none.
     *  See specs/crash-recovery.md. */
    lastCrash: { at: string; reason: string } | null;
  };
  storage: {
    nasMount: { reachable: boolean };
    mode: 'local';
    basePath: string;
    categories: Array<{ name: string; fileCount: number; totalSizeBytes: number }>;
  };
  caches: {
    sdr: { count: number; totalSizeBytes: number; files: string[] };
    compressed: { count: number; totalSizeBytes: number; files: string[] };
    hdr: { count: number };
    svgManifests: SvgManifestStatus[];
  };
  processes: {
    ytDownloads: Array<{ id: string; title?: string; phase: string; percent: number; playlistTotal?: number; playlistDone?: number; elapsed?: number }>;
    backgroundTasks: Array<{
      id: string;
      type: string;
      label: string;
      status: 'queued' | 'running' | 'done' | 'error';
      detail?: string;
      elapsed: number;
      queuedAt?: number;
      runningAt?: number;
      meta?: {
        video?: string;
        start?: number;
        end?: number;
        track?: number;
        kind?: 'compressed' | 'sdr';
        filmStripe?: FilmStripeRunMeta;
      };
    }>;
    whisperJobs?: Array<{ video: string; language: string; status: string; phase?: string; percent: number; elapsed: number; error?: string }>;
  };
  config: {
    activeGameshow: string;
    gameOrderCount: number;
    totalGameFiles: number;
  };
  nasSync: {
    status: 'idle' | 'syncing' | 'error';
    queueLength: number;
    currentOp: string | null;
    throttled: boolean;
    bytesSynced: number;
    startupSync: { phase: 'scanning' | 'syncing' | 'done'; total: number; done: number } | null;
    lastRescanAt: number | null;
    /** Deletions the sync safety layers refused (Layer 2 vetoes + Layer 3 aborts). */
    conflictCount: number;
  };
}

export async function fetchSystemStatus(): Promise<SystemStatusResponse> {
  return apiRequest<SystemStatusResponse>(`${BASE}/system-status`);
}

// ── NAS sync conflicts (refused deletions) ──
//
// Deletions the sync's safety layers refused (Layer 2 loss-ratio veto + Layer 3
// bulk-cap abort). Listed in the System tab; the operator resolves each by
// restoring the surviving copy or confirming the deletion. Live count comes via
// the `system-status` push (`nasSync.conflictCount`); the full list is fetched
// here. See specs/nas-sync-conflicts.md.

export type NasSyncConflictReason = 'loss-ratio-veto' | 'bulk-cap';
export type NasSyncConflictAction = 'delete-local' | 'delete-nas';
export type NasSyncResolution = 'restore' | 'delete';

export interface NasSyncConflictEntry {
  rel: string;
  action: NasSyncConflictAction;
  folder: string;
  reason: NasSyncConflictReason;
  lossRatio?: number;
  runId: string;
  detectedAt: number;
  lastSeenAt: number;
}

export interface ResolveNasSyncConflictsResult {
  resolved: number;
  failed: Array<{ rel: string; error: string }>;
}

export async function fetchNasSyncConflicts(): Promise<NasSyncConflictEntry[]> {
  const res = await apiRequest<{ conflicts: NasSyncConflictEntry[] }>(`${BASE}/nas-sync-conflicts`);
  return res.conflicts;
}

export async function resolveNasSyncConflicts(
  rels: string[],
  resolution: NasSyncResolution,
): Promise<ResolveNasSyncConflictsResult> {
  return apiRequest<ResolveNasSyncConflictsResult>(`${BASE}/nas-sync-conflicts/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rels, resolution }),
  });
}

// ── SVG-logo manifests (github-svg search provider) ──
export type SvgManifestId = 'gilbarbara' | 'detain' | 'simple-icons';
export interface SvgManifestStatus {
  id: SvgManifestId;
  label: string;
  count: number;
  builtAt: number | null;
  sizeBytes: number;
  stale: boolean;
}

export async function fetchSvgManifestStatus(): Promise<SvgManifestStatus[]> {
  const res = await apiRequest<{ manifests: SvgManifestStatus[] }>(`${BASE}/system/svg-manifests`);
  return res.manifests;
}

export async function refreshSvgManifests(id?: SvgManifestId): Promise<SvgManifestStatus[]> {
  const res = await apiRequest<{ manifests: SvgManifestStatus[] }>(`${BASE}/system/svg-manifests/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(id ? { id } : {}),
  });
  return res.manifests;
}

export async function deleteSvgManifests(id?: SvgManifestId): Promise<SvgManifestStatus[]> {
  const res = await apiRequest<{ manifests: SvgManifestStatus[] }>(`${BASE}/system/svg-manifests`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(id ? { id } : {}),
  });
  return res.manifests;
}

// ── Whisper transcription jobs ──
//
// Per-video, persistent, controllable from the admin video detail modal. Mirrors the
// WhisperJob shape from server/whisper-jobs.ts. Live progress comes via the existing
// `system-status` WebSocket channel (filter `backgroundTasks` for `type: 'whisper-asr'`)
// — these endpoints are for snapshot reads + lifecycle commands.

export type WhisperLanguage = 'en' | 'de';
export type WhisperStatus = 'pending' | 'running' | 'paused' | 'done' | 'error' | 'interrupted';
/** Two-phase progress: ffmpeg WAV extraction (~1 min) then whisper transcription (~15-25 min). */
export type WhisperPhase = 'extracting' | 'transcribing';

export interface WhisperJob {
  videoRelPath: string;
  language: WhisperLanguage;
  status: WhisperStatus;
  /** Defined when status === 'running' or 'paused'. */
  phase?: WhisperPhase;
  percent: number;
  /** Epoch ms when the current phase started — drives the ETA reset at the phase boundary. */
  phaseStartedAt: number;
  pid: number | null;
  startedAt: number;
  updatedAt: number;
  transcriptPath: string | null;
  logPath: string;
  audioStreamIndex: number;
  error?: string;
}

export interface WhisperHealth {
  ok: boolean;
  binPath: string | null;
  modelPath: string | null;
  reason?: string;
}

const WHISPER_BASE = `${BASE}/assets/videos/whisper`;

export async function fetchWhisperHealth(): Promise<WhisperHealth> {
  return apiRequest<WhisperHealth>(`${WHISPER_BASE}/health`);
}

export async function fetchWhisperStatus(videoRelPath: string): Promise<WhisperJob | null> {
  const data = await apiRequest<{ job: WhisperJob | null }>(`${WHISPER_BASE}/status?path=${encodeURIComponent(videoRelPath)}`);
  return data.job;
}

export async function fetchWhisperJobs(): Promise<WhisperJob[]> {
  const data = await apiRequest<{ jobs: WhisperJob[] }>(`${WHISPER_BASE}/jobs`);
  return data.jobs;
}

export async function startWhisperJob(videoRelPath: string, language: WhisperLanguage): Promise<WhisperJob> {
  const data = await apiRequest<{ job: WhisperJob }>(`${WHISPER_BASE}/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: videoRelPath, language }),
  });
  return data.job;
}

async function whisperLifecycle(action: 'pause' | 'resume' | 'stop', videoRelPath: string): Promise<WhisperJob> {
  const data = await apiRequest<{ job: WhisperJob }>(`${WHISPER_BASE}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: videoRelPath }),
  });
  return data.job;
}

export const pauseWhisperJob = (p: string): Promise<WhisperJob> => whisperLifecycle('pause', p);
export const resumeWhisperJob = (p: string): Promise<WhisperJob> => whisperLifecycle('resume', p);
export const stopWhisperJob = (p: string): Promise<WhisperJob> => whisperLifecycle('stop', p);

// ── Spellcheck ("Lektorat") — German spelling + grammar via LanguageTool ──
// See specs/spellcheck.md. The feature is globally off by default.

const SPELL_BASE = `${BASE}/spellcheck`;

export interface SpellcheckConfig {
  version: number;
  /** Global master switch. Default false. */
  enabled: boolean;
  /** Skip likely proper names (capitalized, no close correction). Default true. */
  skipNames: boolean;
  allowedWords: string[];
  ignoredMatches: string[];
}

export interface SpellMatch {
  message: string;
  shortMessage: string;
  /** Offset LOCAL to the segment text (UTF-16 units). */
  offset: number;
  length: number;
  replacements: string[];
  ruleId: string;
  issueType: string;
  categoryId: string;
  categoryName: string;
  /** Stable id for "Ignorieren" — see src/utils/spellcheckFingerprint.ts. */
  fingerprint: string;
}

export interface SpellSegmentInput {
  key: string;
  text: string;
}

export interface SpellResult {
  key: string;
  matches: SpellMatch[];
}

export async function fetchSpellConfig(): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/allowlist`);
}

export async function setSpellEnabled(enabled: boolean): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/set-enabled`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
}

export async function setSpellSkipNames(enabled: boolean): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/set-skip-names`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
  });
}

export async function checkSpelling(segments: SpellSegmentInput[]): Promise<SpellResult[]> {
  const data = await apiRequest<{ results: SpellResult[] }>(`${SPELL_BASE}/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ segments }),
  });
  return data.results;
}

export async function allowSpellWord(word: string): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/allow-word`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ word }),
  });
}

export async function removeAllowSpellWord(word: string): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/remove-word`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ word }),
  });
}

export async function ignoreSpellMatch(fingerprint: string): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/ignore-match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprint }),
  });
}

export async function unignoreSpellMatch(fingerprint: string): Promise<SpellcheckConfig> {
  return apiRequest<SpellcheckConfig>(`${SPELL_BASE}/remove-ignore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprint }),
  });
}

export async function fetchSpellHealth(): Promise<{ ok: boolean; url: string; reason?: string }> {
  return apiRequest(`${SPELL_BASE}/health`);
}

export interface SpellRateStatus {
  /** True while one or more requests are parked waiting for the rate-limit window. */
  throttling: boolean;
  /** How many requests are currently waiting. */
  waiting: number;
  /** Rough ms until the per-minute window frees up (0 when not throttled). */
  retryAfterMs: number;
  /** Requests counted in the current 60 s window. */
  windowCount: number;
  /** The per-minute request cap (public API). */
  windowMax: number;
}

export async function fetchSpellRateStatus(): Promise<SpellRateStatus> {
  return apiRequest<SpellRateStatus>(`${SPELL_BASE}/rate-status`);
}

// ── Admin-managed local LanguageTool Docker container ──
export type LanguageToolDockerPhase = 'idle' | 'pulling' | 'starting' | 'running' | 'stopping' | 'error';

export interface LanguageToolDockerStatus {
  /** Docker CLI installed AND daemon reachable. */
  dockerAvailable: boolean;
  /** Docker CLI installed (even if the daemon is down). */
  dockerInstalled: boolean;
  imagePresent: boolean;
  container: 'running' | 'stopped' | 'absent';
  healthy: boolean;
  phase: LanguageToolDockerPhase;
  /** Image-pull progress 0–100 while phase === 'pulling', else null. */
  progress: number | null;
  message: string;
  url: string;
  /** True while the checker is actually routed at the local container. */
  active: boolean;
  /** True only when running, healthy AND warmed — i.e. fully ready to serve a fast scan. */
  ready: boolean;
}

export async function fetchLtDockerStatus(): Promise<LanguageToolDockerStatus> {
  return apiRequest<LanguageToolDockerStatus>(`${SPELL_BASE}/docker/status`);
}

export async function startLtDocker(): Promise<LanguageToolDockerStatus> {
  return apiRequest<LanguageToolDockerStatus>(`${SPELL_BASE}/docker/start`, { method: 'POST' });
}

export async function stopLtDocker(): Promise<LanguageToolDockerStatus> {
  return apiRequest<LanguageToolDockerStatus>(`${SPELL_BASE}/docker/stop`, { method: 'POST' });
}

export async function cancelLtDocker(): Promise<LanguageToolDockerStatus> {
  return apiRequest<LanguageToolDockerStatus>(`${SPELL_BASE}/docker/cancel`, { method: 'POST' });
}
