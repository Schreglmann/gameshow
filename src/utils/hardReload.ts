/**
 * Whether this page load is a hard reload (Cmd+Shift+R). The server sets a
 * short-lived `show-hard-reload` cookie on the cache-bypassing navigation
 * request (`server/hard-reload.ts`); this reads it once and deletes it, so the
 * next normal reload resumes as usual. See specs/crash-recovery.md.
 *
 * Memoized: every caller during this page load gets the same answer.
 */
const COOKIE = 'show-hard-reload';

let result: boolean | null = null;

export function consumeHardReload(): boolean {
  if (result !== null) return result;
  result = false;
  if (typeof document === 'undefined') return result;
  try {
    result = document.cookie.split(';').some((c) => c.trim().startsWith(`${COOKIE}=`));
    if (result) document.cookie = `${COOKIE}=; Path=/show; Max-Age=0; SameSite=Lax`;
  } catch { /* cookies blocked — treat as a normal load */ }
  return result;
}

/** Forgets the memoized answer. Exposed for tests. */
export function resetHardReloadForTests(): void {
  result = null;
}
