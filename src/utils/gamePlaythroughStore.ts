import type { PlayOrder } from '@/utils/questionOrder';
import type { GamePhase } from '@/types/game';

/**
 * Per-tab playthrough store, keyed by the game's stable `gameId` (the gameRef,
 * e.g. "georgs-quiz/v1").
 *
 * Per game it keeps:
 *
 *  - the shuffle **seed**, so a game re-entered via back-navigation shows the
 *    same question order it was played in (see specs/game-back-review.md),
 *  - the reconciled **play order** ([PlayOrder](./questionOrder.ts)), so editing
 *    the running game's questions in the admin adds/removes questions without
 *    re-dealing the deck (see specs/live-question-order.md),
 *  - the **high-water mark** and the **cursor** (the question on screen).
 *
 * Storing the order — not just the seed — is what makes the guarantee survive a
 * *length* change: the seeded permutation alone depends on the list length, so
 * adding or removing a question used to re-shuffle everything.
 *
 * It also keeps the show's **position** (game index, gameId, phase). Everything
 * is written through to the tab's `sessionStorage`, so a reload of the show tab
 * restarts the game it was on with the same question order, and offers a way
 * back to where it was (the resume offer below). `sessionStorage` rather than
 * `localStorage`: it is per tab, so a spare show tab never overwrites the
 * projector's position. The snapshot is tied to a token in `localStorage`
 * (`show:deckSession`): clearing localStorage before a new show deals new
 * question orders. This module persists itself, like `saveQueue` — it is a
 * utility store, not React state; teams and points still go through the
 * reducer. See specs/crash-recovery.md.
 */
interface PlaythroughEntry {
  seed: number;
  order: PlayOrder | null;
  /** Furthest play index reached this playthrough. Back-review resumes here so
   *  it never opens on a question that was appended after the game was played. */
  highWater: number;
  /** Play index currently on screen — where a reload resumes. */
  cursor: number;
}

export interface ShowPosition {
  gameIndex: number;
  gameId: string;
  phase: GamePhase;
}

/** Where a mounting game resumes: a position plus the question it was on. */
export interface BootResume extends ShowPosition {
  cursor: number;
}

/**
 * Where the show was before a reload restarted its game: the phase, the question
 * (`null` for a game without a question order, e.g. Quizjagd) and the high-water
 * mark. Offered on the title screen as "Zurück zu Frage N".
 */
export interface ResumeOffer extends ShowPosition {
  phase: 'game' | 'points';
  cursor: number | null;
  highWater: number;
}

const STORAGE_KEY = 'show:playthrough';
/** localStorage key of the deck session token. See `currentSession`. */
export const DECK_SESSION_KEY = 'show:deckSession';

const entries = new Map<string, PlaythroughEntry>();
let position: ShowPosition | null = null;
let bootResume: BootResume | null = null;
let resumeOffer: ResumeOffer | null = null;
/** The deck session token the in-memory state belongs to. */
let session: string | null = null;

const PHASES: readonly GamePhase[] = ['landing', 'rules', 'game', 'points'];

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function storage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

function localStore(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function newToken(): string {
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

/** The deck session token in localStorage, or null when there is none (cleared). */
function readDeckSession(): string | null {
  try { return localStore()?.getItem(DECK_SESSION_KEY) ?? null; } catch { return null; }
}

let warnedUnsaved = false;

/**
 * Writes a new deck session token to localStorage. `saved` is false when it did
 * not stick (storage full, blocked, or removed by an extension) — then a missing
 * token says nothing about localStorage having been cleared, and nothing may be
 * discarded because of it.
 */
function startDeckSession(): { token: string; saved: boolean } {
  const token = newToken();
  let saved = false;
  let error: unknown = null;
  try {
    localStore()?.setItem(DECK_SESSION_KEY, token);
    saved = readDeckSession() === token;
  } catch (e) {
    error = e;
  }
  if (!saved && !warnedUnsaved) {
    warnedUnsaved = true;
    console.warn(`[show] Could not save "${DECK_SESSION_KEY}" to localStorage — question orders cannot be reset by clearing localStorage.`, error ?? '(write did not persist)');
  }
  return { token, saved };
}

/**
 * The token the in-memory state belongs to. Adopts the one in localStorage, or
 * starts one when there is none. Without localStorage at all the session is
 * memory-only, and every boot deals new orders.
 */
function currentSession(): string {
  if (!session) session = readDeckSession() ?? startDeckSession().token;
  return session;
}

function persist(): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify({ session: currentSession(), entries: [...entries], position, resumeOffer }));
  } catch { /* quota / privacy mode — the in-memory store still works */ }
}

interface Snapshot {
  session: string | null;
  entries: Map<string, PlaythroughEntry>;
  position: ShowPosition | null;
  resumeOffer: ResumeOffer | null;
}

function parseOffer(raw: unknown): ResumeOffer | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<ResumeOffer>;
  if (!isNonNegInt(o.gameIndex) || typeof o.gameId !== 'string' || !o.gameId) return null;
  if (o.phase !== 'game' && o.phase !== 'points') return null;
  if (o.cursor !== null && !isNonNegInt(o.cursor)) return null;
  return {
    gameIndex: o.gameIndex,
    gameId: o.gameId,
    phase: o.phase,
    cursor: o.cursor,
    highWater: isNonNegInt(o.highWater) ? o.highWater : 0,
  };
}

/** Parses the stored snapshot. Anything malformed is dropped, never thrown. */
export function parseSnapshot(raw: string | null): Snapshot {
  const out: Snapshot = { session: null, entries: new Map(), position: null, resumeOffer: null };
  if (!raw) return out;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return out; }
  if (!parsed || typeof parsed !== 'object') return out;
  const { session: rawSession, entries: rawEntries, position: rawPos, resumeOffer: rawOffer } =
    parsed as { session?: unknown; entries?: unknown; position?: unknown; resumeOffer?: unknown };
  if (typeof rawSession === 'string' && rawSession) out.session = rawSession;
  out.resumeOffer = parseOffer(rawOffer);
  if (Array.isArray(rawEntries)) {
    for (const pair of rawEntries) {
      if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !pair[1] || typeof pair[1] !== 'object') continue;
      const e = pair[1] as Partial<PlaythroughEntry>;
      if (typeof e.seed !== 'number') continue;
      const order = e.order && typeof e.order === 'object' && Array.isArray((e.order as PlayOrder).slots) ? e.order : null;
      out.entries.set(pair[0], {
        seed: e.seed,
        order,
        highWater: isNonNegInt(e.highWater) ? e.highWater : 0,
        cursor: isNonNegInt(e.cursor) ? e.cursor : 0,
      });
    }
  }
  if (rawPos && typeof rawPos === 'object') {
    const p = rawPos as Partial<ShowPosition>;
    if (isNonNegInt(p.gameIndex) && typeof p.gameId === 'string' && p.gameId && PHASES.includes(p.phase as GamePhase)) {
      out.position = { gameIndex: p.gameIndex, gameId: p.gameId, phase: p.phase as GamePhase };
    }
  }
  return out;
}

/**
 * Loads the tab's snapshot. Runs once at module load, i.e. on every reload.
 *
 * A reload restarts the saved game from its title screen: its cursor and
 * high-water mark go back to 0, its seed and play order stay (same question
 * order). Where it was — if that was a question or the award screen — becomes
 * the resume offer. A second reload while that offer is still open keeps it.
 * Other games keep everything.
 *
 * A snapshot written under another deck session token, or with no token left in
 * localStorage (it was cleared), is discarded: every game deals a new order.
 */
export function hydratePlaythroughStore(): void {
  const store = storage();
  let raw: string | null = null;
  try { raw = store?.getItem(STORAGE_KEY) ?? null; } catch { raw = null; }
  const snap = parseSnapshot(raw);
  const token = readDeckSession();
  entries.clear();
  position = null;
  resumeOffer = null;
  bootResume = null;
  let fresh: boolean;
  if (token) {
    session = token;
    fresh = snap.session !== token;
  } else {
    // No token: localStorage was cleared (or this is the first boot) — unless
    // the token cannot be saved at all, in which case its absence means
    // nothing and the snapshot stays valid under its own session.
    const started = startDeckSession();
    fresh = started.saved || !snap.session;
    session = started.saved ? started.token : snap.session ?? started.token;
  }
  if (fresh) {
    if (raw !== null) persist();
    return;
  }
  for (const [k, v] of snap.entries) entries.set(k, v);
  position = snap.position;
  if (position) {
    const entry = entries.get(position.gameId);
    if (position.phase === 'game' || position.phase === 'points') {
      resumeOffer = {
        gameIndex: position.gameIndex,
        gameId: position.gameId,
        phase: position.phase,
        cursor: entry?.order ? entry.cursor : null,
        highWater: entry?.highWater ?? 0,
      };
    } else if (
      position.phase === 'landing' && snap.resumeOffer &&
      snap.resumeOffer.gameIndex === position.gameIndex && snap.resumeOffer.gameId === position.gameId
    ) {
      resumeOffer = snap.resumeOffer;
    }
    if (entry) entries.set(position.gameId, { ...entry, cursor: 0, highWater: 0 });
    position = { ...position, phase: 'landing' };
  }
  persist();
}

hydratePlaythroughStore();

function entryFor(gameId: string, gen: () => number): PlaythroughEntry {
  let entry = entries.get(gameId);
  if (!entry) {
    entry = { seed: gen(), order: null, highWater: 0, cursor: 0 };
    entries.set(gameId, entry);
    persist();
  }
  return entry;
}

/**
 * Returns the stored shuffle seed for `gameId`, generating and storing one via
 * `gen` on first request. Subsequent calls (including after a component remount
 * or a reload of the tab) return the same seed, so the deal reproduces the
 * identical order.
 */
export function getStableSeed(gameId: string, gen: () => number): number {
  return entryFor(gameId, gen).seed;
}

/** The play order stored for `gameId`, or `null` before the first deal. */
export function getPlayOrder(gameId: string, gen: () => number): PlayOrder | null {
  return entryFor(gameId, gen).order;
}

/** Stores the reconciled play order for `gameId`. */
export function setPlayOrder(gameId: string, order: PlayOrder): void {
  const entry = entries.get(gameId);
  // `reconcileOrder` returns the same object when nothing changed, so this
  // writes storage only on a real change (it runs during render).
  if (entry && entry.order !== order) {
    entry.order = order;
    persist();
  }
}

/** The furthest play index reached for `gameId` this session. */
export function getHighWater(gameId: string): number {
  return entries.get(gameId)?.highWater ?? 0;
}

/**
 * Records that play index `playIdx` of `gameId` is on screen: it becomes the
 * reload cursor and raises the high-water mark (never lowers it).
 */
export function noteHighWater(gameId: string, playIdx: number): void {
  const entry = entries.get(gameId);
  if (!entry) return;
  const changed = entry.cursor !== playIdx || playIdx > entry.highWater;
  entry.cursor = playIdx;
  if (playIdx > entry.highWater) entry.highWater = playIdx;
  if (changed) persist();
}

/**
 * Records which game the show is on. Called by `GameScreen` whenever a game's
 * data arrives. A different game starts at its title screen; the same game
 * (a live refresh) keeps its recorded phase.
 */
export function setShowPosition(gameIndex: number, gameId: string): void {
  if (position && position.gameIndex === gameIndex && position.gameId === gameId) return;
  // localStorage was cleared (or another tab started a new deck session) while
  // this tab stayed open: deal new orders from here on. Only checked on a game
  // change, so the running game is never re-dealt.
  const token = readDeckSession();
  if (token !== session) {
    const started = token ? null : startDeckSession();
    // An unsaveable token is no sign of a cleared localStorage: keep everything.
    if (token || started!.saved) {
      entries.clear();
      resumeOffer = null;
      bootResume = null;
      session = token ?? started!.token;
    }
  }
  if (resumeOffer && (resumeOffer.gameIndex !== gameIndex || resumeOffer.gameId !== gameId)) resumeOffer = null;
  position = { gameIndex, gameId, phase: 'landing' };
  persist();
}

/** Records the phase of the game at `gameIndex`, if it is the current position. */
export function noteShowPhase(gameIndex: number, phase: GamePhase): void {
  if (!position || position.gameIndex !== gameIndex || position.phase === phase) return;
  position = { ...position, phase };
  // Leaving the title screen ends the resume offer, used or not.
  if (phase !== 'landing') resumeOffer = null;
  persist();
}

/** The current saved position. Exposed for tests. */
export function getShowPosition(): ShowPosition | null {
  return position;
}

/**
 * The boot-resume token: armed by `acceptResumeOffer` for the game that is
 * jumping back, and read by its phase and question index as they initialise.
 * Dropped once the resumed phase is left. Read without side effects (safe
 * during render).
 */
export function peekBootResume(): BootResume | null {
  return bootResume;
}

/** The phase the game at `gameIndex` resumes in, or null. */
export function bootResumePhase(gameIndex: number): GamePhase | null {
  return bootResume && bootResume.gameIndex === gameIndex ? bootResume.phase : null;
}

/** The question `gameId` resumes at, or null (only in the game phase). */
export function bootResumeCursor(gameId: string | undefined): number | null {
  if (!gameId || !bootResume || bootResume.gameId !== gameId || bootResume.phase !== 'game') return null;
  return bootResume.cursor;
}

/** Drops the boot-resume token: the resumed game was left or never matched. */
export function clearBootResume(): void {
  bootResume = null;
}

/** The open resume offer for the game at `gameIndex`, or null. Safe during render. */
export function resumeOfferFor(gameIndex: number): ResumeOffer | null {
  return resumeOffer && resumeOffer.gameIndex === gameIndex ? resumeOffer : null;
}

/** The open resume offer, whichever game it belongs to. */
export function peekResumeOffer(): ResumeOffer | null {
  return resumeOffer;
}

/** Drops the resume offer (the loaded game is not the one it belongs to). */
export function clearResumeOffer(): void {
  if (!resumeOffer) return;
  resumeOffer = null;
  persist();
}

/**
 * Uses the resume offer of the game at `gameIndex`: restores its high-water
 * mark and arms the boot-resume token, so the game's phase and question index
 * initialise at the saved position. Returns the offer, or null if none is open.
 */
export function acceptResumeOffer(gameIndex: number): ResumeOffer | null {
  const offer = resumeOfferFor(gameIndex);
  if (!offer) return null;
  resumeOffer = null;
  const entry = entries.get(offer.gameId);
  if (entry) {
    entry.highWater = Math.max(entry.highWater, offer.highWater);
    if (offer.cursor !== null) entry.cursor = offer.cursor;
  }
  bootResume = { gameIndex: offer.gameIndex, gameId: offer.gameId, phase: offer.phase, cursor: offer.cursor ?? 0 };
  persist();
  return offer;
}

/** Clears all stored playthrough state, in memory and in storage. Exposed for tests. */
export function clearPlaythroughStore(): void {
  entries.clear();
  position = null;
  bootResume = null;
  resumeOffer = null;
  session = null;
  try { storage()?.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}
