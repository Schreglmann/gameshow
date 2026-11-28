/**
 * Hard-reload detection for the show PWA. See specs/crash-recovery.md
 * ("Hard reload restarts the game").
 *
 * The browser gives the page no way to tell a normal reload (Cmd+R) from a
 * cache-bypassing one (Cmd+Shift+R): `PerformanceNavigationTiming.type` is
 * `'reload'` for both. The navigation request does differ: Chrome and Firefox
 * send `Cache-Control: no-cache` + `Pragma: no-cache` on a hard reload and
 * `Cache-Control: max-age=0` on a normal one. The server (and the Vite dev
 * middleware) spots that and sets a short-lived cookie, which the show reads
 * once at boot (`src/utils/hardReload.ts`).
 *
 * Dependency-free on purpose: `vite.config.dev.ts` imports it too.
 */

export const HARD_RELOAD_COOKIE = 'show-hard-reload';

type HeaderValue = string | string[] | undefined;

function headerText(v: HeaderValue): string {
  return (Array.isArray(v) ? v.join(',') : v ?? '').toLowerCase();
}

/**
 * True when the request is a top-level navigation that asks to bypass the
 * cache. Requests that carry `Sec-Fetch-Mode` must be `navigate`, so a
 * `fetch(..., { cache: 'no-cache' })` from the page never counts.
 */
export function isHardReloadNavigation(method: string | undefined, headers: Record<string, HeaderValue>): boolean {
  if ((method ?? 'GET').toUpperCase() !== 'GET') return false;
  const mode = headerText(headers['sec-fetch-mode']);
  if (mode && mode !== 'navigate') return false;
  const cacheControl = headerText(headers['cache-control']);
  const pragma = headerText(headers['pragma']);
  return /(^|[\s,])no-cache($|[\s,=])/.test(cacheControl) || pragma.includes('no-cache');
}

/** The `Set-Cookie` value that flags the next show boot as a hard reload. */
export function hardReloadCookieHeader(): string {
  return `${HARD_RELOAD_COOKIE}=1; Path=/show; Max-Age=30; SameSite=Lax`;
}

/** True for paths inside the show PWA's scope (`/show`, `/show/...`). */
export function isShowPath(urlPath: string): boolean {
  return urlPath === '/show' || urlPath.startsWith('/show/');
}
