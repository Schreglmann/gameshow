/**
 * Pure helpers behind the admin hover preview of a film stripe: which frame a colour
 * came from, where it is in the film, and the URLs of its images.
 * See specs/games/film-stripe.md.
 */

/** Seconds into the film at which colour `index` of `count` was sampled (the
 *  midpoint of its slice of the sampled window, as the server samples it). */
export function stripeColumnTime(index: number, count: number, start: number, end: number): number {
  if (count <= 0) return start;
  return start + ((end - start) * (index + 0.5)) / count;
}

/** `h:mm:ss`, or `m:ss` under an hour. */
export function formatTimecode(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Index of the still closest to colour `index`; -1 when there are none.
 *  On a tie the earlier still wins. */
export function nearestStill(index: number, framePositions: readonly number[]): number {
  let best = -1;
  let bestDistance = Infinity;
  framePositions.forEach((pos, n) => {
    const d = Math.abs(pos - index);
    if (d < bestDistance) { best = n; bestDistance = d; }
  });
  return best;
}

/** URL of the hover-preview thumbnail of colour `index`. `createdAt` gives a recomputed
 *  stripe new URLs, so the browser may cache a thumbnail for good. */
export function filmStripeThumbUrl(relPath: string, index: number, createdAt: string | null): string {
  const params = new URLSearchParams({ path: relPath, i: String(index) });
  if (createdAt) params.set('v', createdAt);
  return `/api/film-stripe/thumb?${params}`;
}

/** URL of still `index` (the preview's fallback when a thumbnail is missing). */
export function filmStripeStillUrl(relPath: string, index: number): string {
  return `/api/film-stripe/frame?path=${encodeURIComponent(relPath)}&i=${index}`;
}
