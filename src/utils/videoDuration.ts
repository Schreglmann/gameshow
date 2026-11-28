/**
 * Video durations for the admin's video fields (the `🎬 1:23:45` badge), read from the
 * file's metadata in a queue.
 *
 * Each read is a media request to the server, and from there often to the NAS. Started
 * all at once (one per video field, 27 for a film archive), they took every one of the
 * browser's ~6 connections per host; everything else on the page queued behind them —
 * the film-stripe hover preview read "Bild wird geladen…" for minutes, and with the NAS
 * unmounted for good. So: at most MAX_PARALLEL at a time, the element is released as
 * soon as the metadata is in (a live `<video>` can hold its connection open), and a
 * read that does not answer within TIMEOUT_MS gives up. Results are kept per URL.
 * See specs/asset-resilience.md.
 */

const MAX_PARALLEL = 2;
const TIMEOUT_MS = 15_000;

interface Job {
  src: string;
  resolve: (duration: number | null) => void;
}

const durations = new Map<string, number | null>();
const inFlight = new Map<string, Promise<number | null>>();
const queue: Job[] = [];
let running = 0;

/** Read one duration with a throwaway `<video>`, then free it and its connection. */
function readDuration(src: string): Promise<number | null> {
  return new Promise(resolve => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    let settled = false;
    const finish = (duration: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('error', onError);
      // Dropping the source and reloading aborts the request and releases the connection.
      video.removeAttribute('src');
      video.load();
      resolve(duration);
    };
    const onMeta = (): void => finish(Number.isFinite(video.duration) ? video.duration : null);
    const onError = (): void => finish(null);
    const timer = setTimeout(() => finish(null), TIMEOUT_MS);
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('error', onError);
    video.src = src;
  });
}

function pump(): void {
  while (running < MAX_PARALLEL && queue.length > 0) {
    const job = queue.shift()!;
    running++;
    void readDuration(job.src).then(duration => {
      running--;
      job.resolve(duration);
      pump();
    });
  }
}

/** The duration in seconds of the video at `src`, or null when it cannot be read. A
 *  failed read is not kept, so the next call tries again. */
export function loadVideoDuration(src: string): Promise<number | null> {
  if (durations.has(src)) return Promise.resolve(durations.get(src)!);
  let pending = inFlight.get(src);
  if (!pending) {
    pending = new Promise<number | null>(resolve => {
      queue.push({ src, resolve });
      pump();
    }).then(duration => {
      inFlight.delete(src);
      if (duration !== null) durations.set(src, duration);
      return duration;
    });
    inFlight.set(src, pending);
  }
  return pending;
}

/** A duration already read, without queueing anything. */
export function cachedVideoDuration(src: string): number | null {
  return durations.get(src) ?? null;
}

/** Test hook. */
export function __resetVideoDurationsForTests(): void {
  durations.clear();
  inFlight.clear();
  queue.length = 0;
  running = 0;
}
