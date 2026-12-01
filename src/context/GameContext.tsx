import {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import type {
  GlobalSettings,
  RosterPlayer,
  TeamState,
  CurrentGame,
  ScoreLogEntry,
  CorrectAnswersMap,
  CorrectAnswersByQuestion,
  QuestionTally,
} from '@/types/game';
import { NO_QUESTION_KEY } from '@/types/game';
import type { ContentChangedPayload } from '@/types/config';
import { COMEBACK_JOKER_ID } from '@/data/jokers';
import { fetchSettings } from '@/services/api';
import { DEFAULT_SHOW_TITLE, cacheShowTitle, normalizeShowTitle } from '@/utils/showTitle';
import { normalizeTeamColors } from '@/utils/teamColors';
import { useTeamColorVars } from '@/hooks/useTeamColorVars';
import { onWsOpen, sendWs, useWsChannel } from '@/services/useBackendSocket';
import { isInactiveShowTab, onBecameActive, onReemitRequest } from '@/services/showPresenceState';
import {
  ALL_TEAM_KEYS,
  DEFAULT_TEAM_COUNT,
  isTeamKey,
  normalizeTeamCount,
  teamKeys,
  type TeamKey,
} from '@/utils/teams';
import { DEFAULT_POINT_MODE, normalizePointMode } from '@/utils/pointMode';
import { applyPlayerRenames, drawTeams, reconcileDraw } from '@/utils/teamDraw';
import { normalizeRoster, normalizeSettingsPlayers, rosterTuples } from '@/utils/playerNames';

type JokerTeam = TeamKey;

// ── Fail-safe localStorage writes ──
// The reducer persists team state as it goes. A write can throw (Firefox
// QuotaExceededError when the origin's quota is full — Firefox shares one quota
// across all `localhost` ports —, Safari private mode, storage disabled) and a
// throw inside the reducer unmounts the whole React tree — every zone renders an
// empty page. So every write goes through these. A failed write falls back to
// the tab's sessionStorage (its own limit), so a reload still restores the
// state; only when that fails too is the state memory-only, logged once.
// Reads go through `readPersisted`, which prefers the fallback copy.
// See specs/crash-recovery.md ("Team state when localStorage is full").

const FALLBACK_PREFIX = 'ls-fallback:';
let storageWriteWarned = false;

function warnStorageWrite(err: unknown): void {
  if (storageWriteWarned) return;
  storageWriteWarned = true;
  console.warn('[GameContext] localStorage write failed — state is kept in memory only until storage works again.', err);
}

function fallbackStore(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
}

function persist(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    try { fallbackStore()?.removeItem(FALLBACK_PREFIX + key); } catch { /* ignore */ }
  } catch (err) {
    try {
      const fb = fallbackStore();
      if (!fb) throw err;
      fb.setItem(FALLBACK_PREFIX + key, value);
    } catch {
      warnStorageWrite(err);
    }
  }
}

function unpersist(key: string): void {
  try { fallbackStore()?.removeItem(FALLBACK_PREFIX + key); } catch { /* ignore */ }
  try { localStorage.removeItem(key); } catch (err) { warnStorageWrite(err); }
}

function clearPersisted(): void {
  try {
    const fb = fallbackStore();
    if (fb) {
      const keys: string[] = [];
      for (let i = 0; i < fb.length; i++) {
        const k = fb.key(i);
        if (k?.startsWith(FALLBACK_PREFIX)) keys.push(k);
      }
      for (const k of keys) fb.removeItem(k);
    }
  } catch { /* ignore */ }
  try { localStorage.clear(); } catch (err) { warnStorageWrite(err); }
}

/** The persisted value of `key`: the sessionStorage fallback copy if there is one, else localStorage. */
function readPersisted(key: string): string | null {
  try {
    const fallback = fallbackStore()?.getItem(FALLBACK_PREFIX + key);
    if (fallback !== null && fallback !== undefined) return fallback;
  } catch { /* ignore */ }
  return localStorage.getItem(key);
}

/**
 * Was this key actually present in a patch payload? The team-patch actions
 * distinguish "set this team to nothing" from "leave this team alone", and an
 * explicit `undefined` (clearing a name) must read as present.
 */
function hasField(payload: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(payload, key);
}

function readJokerArray(key: string): string[] {
  try {
    const raw = readPersisted(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Read a team roster from localStorage.
 *
 * Guarded like every other reader in this file. `JSON.parse` on a corrupt or
 * truncated value used to throw straight out of `getInitialState`, and since
 * there is no ErrorBoundary anywhere in the app that failed the whole React
 * tree — a white screen on all three PWAs, unrecoverable mid-show without
 * manually clearing site data.
 */
/** localStorage key of `TeamState.teamsRevealed`. */
const TEAMS_REVEALED_KEY = 'teamsRevealed';

/** Whether any team has players — the legacy stand-in for `teamsRevealed`. */
function anyRoster(teams: Partial<Record<TeamKey, unknown>>): boolean {
  return ALL_TEAM_KEYS.some(k => Array.isArray(teams[k]) && (teams[k] as unknown[]).length > 0);
}

/**
 * Restore `teamsRevealed`. State written before the hidden draw existed has no
 * key; there, rosters were only ever filled by a visible assignment, so "any
 * roster non-empty" keeps a running show visible after the update.
 */
function readTeamsRevealed(teams: TeamState): boolean {
  const raw = readPersisted(TEAMS_REVEALED_KEY);
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return anyRoster(teams);
}

/**
 * A roster from localStorage. Rosters written before players had two names
 * hold plain strings; those are converted (first word → first name), never
 * dropped. See specs/players.md.
 */
function readRoster(key: string): RosterPlayer[] {
  try {
    const raw = readPersisted(key);
    if (!raw) return [];
    return normalizeRoster(JSON.parse(raw));
  } catch {
    return [];
  }
}

/**
 * Read a team's points. A corrupt value used to yield `NaN`, which then flowed
 * through `applyPointDelta` (`Math.max(0, NaN + delta)` → `NaN`) and was
 * written back as the string "NaN" — so the scoreboard showed NaN for the rest
 * of the show and a reload did not clear it.
 */
function readPoints(key: string): number {
  try {
    const parsed = parseInt(readPersisted(key) || '0', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

/** Read an optional team name from localStorage; blank → undefined. */
function readTeamName(key: string): string | undefined {
  try {
    const raw = readPersisted(key);
    return raw && raw.trim() ? raw : undefined;
  } catch {
    return undefined;
  }
}

/** Persist an optional team name; blank/undefined removes the key. */
function writeTeamName(key: string, value: string | undefined): void {
  const normalized = value?.trim();
  if (normalized) persist(key, normalized);
  else unpersist(key);
}

// ── Current-game cross-tab sync ──
// `currentGame` is set by GameScreen (show entry) when a game mounts. Other
// entries (gamemaster, admin) need to know which game is active so checks like
// "is this the last game?" (joker lockout) work the same way they do on the
// show. Persist it to localStorage and react to storage events to keep all
// open tabs in the same origin in sync.

const CURRENT_GAME_KEY = 'currentGame';

function readCurrentGame(): CurrentGame | null {
  try {
    const raw = readPersisted(CURRENT_GAME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const ci = (parsed as { currentIndex?: unknown }).currentIndex;
    const tg = (parsed as { totalGames?: unknown }).totalGames;
    if (typeof ci !== 'number' || typeof tg !== 'number') return null;
    return { currentIndex: ci, totalGames: tg };
  } catch {
    return null;
  }
}

function writeCurrentGame(value: CurrentGame | null): void {
  try {
    if (value === null) unpersist(CURRENT_GAME_KEY);
    else persist(CURRENT_GAME_KEY, JSON.stringify(value));
  } catch { /* ignore */ }
}

// ── Correct answers map ──
// Nested: game index → question key → per-team counts. The per-game total is
// DERIVED (see src/utils/correctAnswers.ts), never stored.
//
// The key and the WS channel are deliberately NOT the old flat ones
// (`correctAnswersByGame` / `gamemaster-correct-answers`): every PWA broadcasts
// its whole map on any local mutation, so a stale installed PWA would run this
// nested map through its flat normalizer, collapse every game to 0/0, persist
// that and re-broadcast it — silent data loss on every device. Under a new name
// an old peer merely fails to sync, which is visible. No legacy migration.
// See specs/gamemaster-question-scores.md.

const CORRECT_ANSWERS_KEY = 'correctAnswersByQuestion';

/** Coerce arbitrary input (localStorage / WS payload) to a valid nested map. */
function normalizeCorrectAnswersMap(value: unknown): CorrectAnswersMap {
  if (!value || typeof value !== 'object') return {};
  const out: CorrectAnswersMap = {};
  for (const [gameKey, byQuestion] of Object.entries(value as Record<string, unknown>)) {
    if (!byQuestion || typeof byQuestion !== 'object') continue;
    const questions: CorrectAnswersByQuestion = {};
    for (const [qKey, tally] of Object.entries(byQuestion as Record<string, unknown>)) {
      if (!tally || typeof tally !== 'object') continue;
      const entry = tally as Record<string, unknown>;
      const normalized: QuestionTally = {};
      for (const team of ALL_TEAM_KEYS) {
        if (typeof entry[team] === 'number') normalized[team] = entry[team] as number;
      }
      questions[qKey] = normalized;
    }
    out[gameKey] = questions;
  }
  return out;
}

function readCorrectAnswersMap(): CorrectAnswersMap {
  try {
    const raw = readPersisted(CORRECT_ANSWERS_KEY);
    if (!raw) return {};
    return normalizeCorrectAnswersMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeCorrectAnswersMap(map: CorrectAnswersMap): void {
  persist(CORRECT_ANSWERS_KEY, JSON.stringify(map));
}

// ── Tally revision (stale-write guard) ──
// The same Lamport clock TeamState uses, for the per-question tally. Without
// it, any client re-seeding the server cache on reconnect — most often the show
// tab, whose onWsOpen handler republishes its copy — could overwrite marks the
// gamemaster had made in the meantime, and the GM's taps silently reverted.
//
// The rev rides INSIDE the map under a reserved key rather than wrapping the
// payload in `{ map, rev }`. That keeps the wire format backward compatible:
// `normalizeCorrectAnswersMap` skips any entry whose value is not an object, so
// an older installed PWA ignores the key instead of trying to read it as a
// game's question map. Changing the payload shape outright is exactly the
// failure this channel was renamed to avoid (see the comment above).
const TALLY_REV_KEY = '__rev';
const TALLY_REV_STORAGE_KEY = 'questionTallyRev';

function readTallyRev(): number {
  try {
    const raw = parseInt(readPersisted(TALLY_REV_STORAGE_KEY) || '0', 10);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

function writeTallyRev(rev: number): void {
  persist(TALLY_REV_STORAGE_KEY, String(rev));
}

/** Extract the rev carried by an inbound tally payload (0 when absent). */
function tallyRevOf(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  const raw = (value as Record<string, unknown>)[TALLY_REV_KEY];
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0;
}

/** Attach a rev to a tally map for broadcast. Never mutates the input. */
function withTallyRev(map: CorrectAnswersMap, rev: number): Record<string, unknown> {
  return { ...map, [TALLY_REV_KEY]: rev };
}

// ── Score history (audit log for scoring-undo) ──
// Every team-points mutation funnels through applyPointDelta, which appends an
// entry here so the gamemaster can undo a mis-award. The list is capped (oldest
// dropped) to bound localStorage growth and rides the cached gamemaster-team-state-v3
// channel as part of TeamState. See specs/gamemaster-cockpit.md.

const SCORE_HISTORY_KEY = 'scoreHistory';
/**
 * Exported so tests can drive the cap without hard-coding the number. Raised
 * from 30 once the log started backing the per-question breakdown panel: one
 * bet-quiz judgment in `transfer` mode writes 2 entries (4 on a re-judge), so a
 * single long game plus a few earlier ones used to exhaust it mid-play.
 */
export const SCORE_HISTORY_CAP = 60;

/**
 * Cap the log, evicting the oldest entries of OTHER games first so the running
 * game's ledger stays complete — a truncated breakdown the host trusts is worse
 * than none. Only if the current game alone overflows do its own oldest go.
 */
function trimScoreHistory(
  history: ScoreLogEntry[],
  keepGameIndex: number | undefined,
): ScoreLogEntry[] {
  if (history.length <= SCORE_HISTORY_CAP) return history;
  let excess = history.length - SCORE_HISTORY_CAP;
  // Oldest-first order, so this drops the stalest foreign entries.
  const kept = history.filter(e => {
    if (excess === 0) return true;
    if (keepGameIndex !== undefined && e.gameIndex === keepGameIndex) return true;
    excess -= 1;
    return false;
  });
  return kept.length > SCORE_HISTORY_CAP ? kept.slice(-SCORE_HISTORY_CAP) : kept;
}

let scoreEntryCounter = 0;
function makeScoreId(): string {
  scoreEntryCounter += 1;
  return `${Date.now()}-${scoreEntryCounter}`;
}

function isValidScoreEntry(v: unknown): v is ScoreLogEntry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    isTeamKey(e.team) &&
    typeof e.delta === 'number' &&
    typeof e.pointsAfter === 'number' &&
    typeof e.ts === 'number'
  );
}

/** Coerce arbitrary input (localStorage / WS payload) to a valid, capped list. */
function normalizeScoreHistory(value: unknown): ScoreLogEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isValidScoreEntry).slice(-SCORE_HISTORY_CAP);
}

function readScoreHistory(): ScoreLogEntry[] {
  try {
    const raw = readPersisted(SCORE_HISTORY_KEY);
    if (!raw) return [];
    return normalizeScoreHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeScoreHistory(history: ScoreLogEntry[]): void {
  try {
    persist(SCORE_HISTORY_KEY, JSON.stringify(history));
  } catch {
    /* ignore */
  }
}

// ── Comeback-joker armed multiplier ──
// `doubleNextGame` is the team whose next awarded game doubles its points (the
// Aufholjoker). Transient pending state — persisted so it survives a reload and
// rides the cached gamemaster-team-state-v3 channel. See specs/comeback-joker.md.

const DOUBLE_NEXT_GAME_KEY = 'doubleNextGame';

function normalizeDoubleNextGame(value: unknown): JokerTeam | null {
  return isTeamKey(value) ? value : null;
}

function readDoubleNextGame(): JokerTeam | null {
  try {
    return normalizeDoubleNextGame(readPersisted(DOUBLE_NEXT_GAME_KEY));
  } catch {
    return null;
  }
}

function writeDoubleNextGame(value: JokerTeam | null): void {
  try {
    if (value === null) unpersist(DOUBLE_NEXT_GAME_KEY);
    else persist(DOUBLE_NEXT_GAME_KEY, value);
  } catch {
    /* ignore */
  }
}

// ── Team-state revision (stale-write guard) ──
// A Lamport clock on TeamState. Every local mutation bumps it past the highest
// rev this client has seen, and the server only relays a team-state write whose
// rev beats the cached one (server/ws.ts `decideTeamStateWrite`). That is what
// stops a client holding an older snapshot — a reconnecting show re-seeding, a
// background tab taking over, a stale cache replay — from clobbering newer
// points. Persisted so it survives a reload, and deliberately NEVER reset: a
// RESET_POINTS whose rev restarted at 0 would be rejected and the old score
// would come back. See specs/cross-device-gamemaster.md.

const TEAM_STATE_REV_KEY = 'teamStateRev';

function readTeamStateRev(): number {
  try {
    const raw = parseInt(readPersisted(TEAM_STATE_REV_KEY) || '0', 10);
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

function writeTeamStateRev(rev: number): void {
  try {
    persist(TEAM_STATE_REV_KEY, String(rev));
  } catch {
    /* ignore */
  }
}

/**
 * The rev a state transition should carry.
 *
 * `remote` — we are mirroring a peer's snapshot: adopt its rev verbatim so the
 * clock advances without authoring a new version (re-broadcasting it would be
 * an echo, and on an equal-rev tie both peers would ping-pong forever).
 * Otherwise we are authoring a change and must outrank everything we have seen.
 */
export function nextTeamStateRev(
  localRev: number | undefined,
  incomingRev: number | undefined,
  remote: boolean,
): number {
  const highest = Math.max(localRev ?? 0, incomingRev ?? 0);
  return remote ? highest : highest + 1;
}

/**
 * Canonical serialization of the fields that ride the `gamemaster-team-state-v3`
 * channel, used for the value-based echo guard in GameProvider.
 *
 * An ARRAY, not the raw object: `JSON.stringify(teams)` compares key ORDER too,
 * so the guard only held as long as the inbound normalizer listed every
 * optional field in exactly the order SET_TEAM_STATE reassembles them — an
 * invariant nothing enforced, and whose breach costs an echo per client per
 * update. Listing the fields positionally makes the comparison immune to key
 * order and to a field being added to TeamState in the wrong place.
 *
 * The per-team groups are emitted by looping ALL_TEAM_KEYS, so a team added to
 * TeamState can never be forgotten here (which would silently disable the echo
 * guard for that field). Absent optional teams normalize to []/null/0, so a
 * two-team show serializes identically no matter how the state was built.
 */
function serializeTeams(t: TeamState): string {
  return JSON.stringify([
    ...ALL_TEAM_KEYS.map(k => rosterTuples(t[k] ?? [])),
    ...ALL_TEAM_KEYS.map(k => t[`${k}Name`] ?? null),
    ...ALL_TEAM_KEYS.map(k => t[`${k}Points`] ?? 0),
    ...ALL_TEAM_KEYS.map(k => t[`${k}JokersUsed`] ?? []),
    t.scoreHistory ?? [],
    t.doubleNextGame ?? null,
    t.orderSwapped === true,
    t.teamsRevealed === true,
    t.rev ?? 0,
  ]);
}

interface ScoreMeta {
  gameIndex?: number;
  /** Question the delta belongs to; omitted for whole-game (positional) awards. */
  questionNumber?: number;
  gameTitle?: string;
  reason?: string;
}

/**
 * THE single funnel for every team-points delta. Computes the clamped new total,
 * persists it to localStorage, and (unless this is an undo) appends a trimmed
 * audit entry. Keeping ALL point writes here is exactly what makes the
 * gamemaster scoring-undo reliable — no game may write team points by any other
 * path. Returns the new TeamState. See specs/gamemaster-cockpit.md.
 */
function applyPointDelta(
  teams: TeamState,
  team: JokerTeam,
  delta: number,
  meta?: ScoreMeta,
  isUndo = false,
): TeamState {
  const key = `${team}Points` as const;
  const current = teams[key] ?? 0;
  const newPoints = Math.max(0, current + delta);
  const actualDelta = newPoints - current;
  persist(key, String(newPoints));

  let scoreHistory = teams.scoreHistory ?? [];
  if (!isUndo && actualDelta !== 0) {
    const entry: ScoreLogEntry = {
      id: makeScoreId(),
      team,
      delta: actualDelta,
      pointsAfter: newPoints,
      ts: Date.now(),
      ...(meta?.gameIndex !== undefined ? { gameIndex: meta.gameIndex } : {}),
      ...(meta?.questionNumber !== undefined ? { questionNumber: meta.questionNumber } : {}),
      ...(meta?.gameTitle ? { gameTitle: meta.gameTitle } : {}),
      ...(meta?.reason ? { reason: meta.reason } : {}),
    };
    scoreHistory = trimScoreHistory([...scoreHistory, entry], meta?.gameIndex);
    writeScoreHistory(scoreHistory);
  }

  return { ...teams, [key]: newPoints, scoreHistory };
}

// ── Cold-start authority ──
// Captured once on first call (effectively page load). When the show tab
// booted with no team-state in localStorage, the first inbound on each
// of the cached WS channels is treated as a (possibly stale) server-cache
// replay and dropped if it carries data — otherwise a previous session's
// cached state, or a stale GM/admin tab re-broadcasting its in-memory
// copy on mount, would silently repopulate a deliberately-cleared show.

let coldStartFlagsCaptured = false;
let coldStartEmptyTeams = false;
let coldStartEmptyCorrect = false;

function captureColdStartFlags(): void {
  if (coldStartFlagsCaptured) return;
  coldStartFlagsCaptured = true;
  try {
    coldStartEmptyTeams =
      // Points must count too: a show run with team rosters disabled has no
      // teamN keys at all, so without these it looked "cold" on EVERY
      // load and dropped the first inbound carrying the live score.
      ALL_TEAM_KEYS.every(k =>
        readPersisted(k) === null && readPersisted(`${k}Points`) === null) &&
      readPersisted(SCORE_HISTORY_KEY) === null &&
      readPersisted(DOUBLE_NEXT_GAME_KEY) === null;
    coldStartEmptyCorrect = readPersisted(CORRECT_ANSWERS_KEY) === null;
  } catch {
    /* no localStorage (SSR/test) — leave flags false */
  }
}

// ── State ──

interface AppState {
  settings: GlobalSettings;
  teams: TeamState;
  settingsLoaded: boolean;
  currentGame: CurrentGame | null;
  /**
   * Question currently live on the show, or null when none is attributable (any
   * non-`game` phase, the example question). Set by `BaseGameWrapper`; read by
   * `AWARD_POINTS` to stamp each point delta with the question that produced it,
   * the same way `gameIndex` is read from `currentGame`. That is what keeps
   * `onAwardPoints`'s signature — and every game component — untouched.
   *
   * Deliberately NOT persisted: the active game re-establishes it on mount, and a
   * stale value would misattribute the first award after a reload.
   * See specs/gamemaster-question-scores.md.
   */
  currentQuestion: number | null;
  correctAnswersByGame: CorrectAnswersMap;
}

/** A blank slate for every team — the base both a cold read and CLEAR_ALL build on. */
function emptyTeams(): TeamState {
  const teams = {} as TeamState;
  for (const key of ALL_TEAM_KEYS) {
    teams[key] = [];
    teams[`${key}Name`] = undefined;
    teams[`${key}Points`] = 0;
    teams[`${key}JokersUsed`] = [];
  }
  return teams;
}

/**
 * Restore every team's persisted fields. Loops ALL_TEAM_KEYS so team 3/4 are
 * picked up without a second code path; a show that never had them simply reads
 * empty rosters and 0 points, exactly as before.
 */
function readTeams(): TeamState {
  const teams: TeamState = {
    ...emptyTeams(),
    scoreHistory: readScoreHistory(),
    doubleNextGame: readDoubleNextGame(),
    orderSwapped: readPersisted('teamOrderSwapped') === 'true',
    rev: readTeamStateRev(),
  };
  for (const key of ALL_TEAM_KEYS) {
    teams[key] = readRoster(key);
    teams[`${key}Name`] = readTeamName(`${key}Name`);
    teams[`${key}Points`] = readPoints(`${key}Points`);
    teams[`${key}JokersUsed`] = readJokerArray(`${key}JokersUsed`);
  }
  teams.teamsRevealed = readTeamsRevealed(teams);
  return teams;
}

function getInitialState(): AppState {
  captureColdStartFlags();
  return {
    settings: {
      showTitle: DEFAULT_SHOW_TITLE,
      pointSystemEnabled: true,
      teamCount: DEFAULT_TEAM_COUNT,
      pointMode: DEFAULT_POINT_MODE,
      incompatibleGames: [],
      teamRandomizationEnabled: true,
      teamMirrorEnabled: false,
      teamColors: {},
      globalRules: [],
      isCleanInstall: false,
      enabledJokers: [],
      jokerRules: [],
      jokersInLastGame: false,
      jokerUsageScope: 'per-gameshow',
      backgroundMusicSource: 'theme',
      players: [],
      totalGames: 0,
    },
    teams: readTeams(),
    settingsLoaded: false,
    currentGame: readCurrentGame(),
    currentQuestion: null,
    correctAnswersByGame: readCorrectAnswersMap(),
  };
}

// ── Actions ──

/** Rosters for some or all teams; an omitted team keeps its current roster. */
export type TeamRosterPatch = Partial<Record<TeamKey, RosterPlayer[]>>;
/** Names for some or all teams; an omitted team keeps its current name. */
export type TeamNamePatch = Partial<Record<`${TeamKey}Name`, string | undefined>>;

type Action =
  | { type: 'SET_SETTINGS'; payload: GlobalSettings }
  | { type: 'SET_TEAMS'; payload: TeamRosterPatch }
  | { type: 'SET_TEAM_NAMES'; payload: TeamNamePatch }
  | { type: 'SET_TEAM_ORDER'; payload: { swapped: boolean } }
  | { type: 'SET_TEAMS_REVEALED'; payload: { revealed: boolean } }
  | { type: 'AWARD_POINTS'; payload: { team: TeamKey; points: number } }
  | { type: 'UNDO_LAST_SCORE' }
  | { type: 'UNDO_SCORE_ENTRY'; payload: { id: string } }
  | { type: 'ARM_DOUBLE_NEXT_GAME'; payload: { team: JokerTeam } }
  | { type: 'CLEAR_DOUBLE_NEXT_GAME' }
  | { type: 'RESET_POINTS' }
  // `remote: true` marks a snapshot mirrored from a peer over WS — it adopts the
  // payload's rev instead of authoring a new one. Local callers (admin Session
  // tab, tests) omit it and get a fresh rev that outranks what they have seen.
  | { type: 'SET_TEAM_STATE'; payload: TeamState; remote?: boolean }
  | { type: 'SET_CURRENT_GAME'; payload: CurrentGame | null }
  | { type: 'SET_CURRENT_QUESTION'; payload: number | null }
  | { type: 'USE_JOKER'; payload: { team: JokerTeam; jokerId: string } }
  | { type: 'SET_JOKER_USED'; payload: { team: JokerTeam; jokerId: string; used: boolean } }
  | { type: 'RESET_JOKERS' }
  | { type: 'SET_JOKERS_STATE'; payload: Partial<Record<`${TeamKey}JokersUsed`, string[]>> }
  | {
      type: 'UPDATE_CORRECT_ANSWER';
      payload: { gameIndex: number; question: string; team: TeamKey; delta: number };
    }
  | { type: 'SET_CORRECT_ANSWERS'; payload: CorrectAnswersMap }
  | { type: 'REMAP_QUESTION_TALLY'; payload: { gameIndex: number; moved: readonly (number | null)[] } }
  | { type: 'RESET_GAME_TALLY'; payload: { gameIndex: number } }
  | { type: 'CLEAR_ALL' };

/**
 * Stamps a fresh `rev` on any action that actually changed `teams`, so no
 * mutating case can forget to (and a case added later gets it for free).
 * `SET_TEAM_STATE` is exempt — it decides its own rev, since mirroring a peer
 * must adopt rather than author. See nextTeamStateRev.
 */
function reducer(state: AppState, action: Action): AppState {
  const next = baseReducer(state, action);
  if (next.teams === state.teams || action.type === 'SET_TEAM_STATE') return next;
  const rev = nextTeamStateRev(state.teams.rev, undefined, false);
  writeTeamStateRev(rev);
  return { ...next, teams: { ...next.teams, rev } };
}

function baseReducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_SETTINGS':
      return { ...state, settings: action.payload, settingsLoaded: true };
    case 'SET_TEAMS': {
      // A PATCH: only the teams named in the payload move. A key that is present
      // is applied (even as an empty roster); a key that is absent keeps its
      // current value, so a caller editing one team can't wipe the others.
      const teams = { ...state.teams };
      for (const key of ALL_TEAM_KEYS) {
        if (!hasField(action.payload, key)) continue;
        const roster = action.payload[key] ?? [];
        teams[key] = roster;
        persist(key, JSON.stringify(roster));
      }
      // Persist the reveal flag with every roster write: from here on the rosters
      // can hold a hidden draw, and an absent key would be re-derived as
      // "revealed" on the next reload (see readTeamsRevealed).
      persist(TEAMS_REVEALED_KEY, String(teams.teamsRevealed === true));
      return { ...state, teams };
    }
    case 'SET_TEAM_NAMES': {
      // Same patch semantics: a present key is applied (blank/undefined clears
      // the name back to the positional fallback), an absent key is untouched.
      const teams = { ...state.teams };
      for (const key of ALL_TEAM_KEYS) {
        const field = `${key}Name` as const;
        if (!hasField(action.payload, field)) continue;
        const name = action.payload[field]?.trim() || undefined;
        teams[field] = name;
        writeTeamName(field, name);
      }
      return { ...state, teams };
    }
    case 'SET_TEAM_ORDER': {
      // Presentation-only flip of which team sits on the frontend's left; team
      // identities/points/jokers are untouched. The GM surfaces derive the
      // mirror from this same flag. See specs/team-order-mirror.md.
      const { swapped } = action.payload;
      persist('teamOrderSwapped', String(swapped));
      return { ...state, teams: { ...state.teams, orderSwapped: swapped } };
    }
    case 'SET_TEAMS_REVEALED': {
      // Random mode: lets the show display the background draw. Only the flag
      // moves — the rosters the gamemaster previewed are exactly what appears.
      // See specs/team-management.md ("Verdeckte Auslosung").
      const { revealed } = action.payload;
      if (state.teams.teamsRevealed === revealed) return state;
      persist(TEAMS_REVEALED_KEY, String(revealed));
      return { ...state, teams: { ...state.teams, teamsRevealed: revealed } };
    }
    case 'AWARD_POINTS': {
      // Sole producer of point deltas — funnels through applyPointDelta so the
      // mutation is logged for scoring-undo. gameIndex and question are read from
      // state (not passed by the caller) so the undo panel can label where the
      // points came from and the breakdown panel can group them by question.
      // `currentQuestion` is null during the points phase, which is exactly what
      // makes a whole-game positional award land in the "Gesamt" row.
      const teams = applyPointDelta(state.teams, action.payload.team, action.payload.points, {
        gameIndex: state.currentGame?.currentIndex,
        questionNumber: state.currentQuestion ?? undefined,
      });
      return { ...state, teams };
    }
    case 'UNDO_LAST_SCORE': {
      const history = state.teams.scoreHistory ?? [];
      const entry = history[history.length - 1];
      if (!entry) return state;
      const teams = applyPointDelta(state.teams, entry.team, -entry.delta, undefined, true);
      const scoreHistory = history.slice(0, -1);
      writeScoreHistory(scoreHistory);
      return { ...state, teams: { ...teams, scoreHistory } };
    }
    case 'UNDO_SCORE_ENTRY': {
      const history = state.teams.scoreHistory ?? [];
      const entry = history.find(e => e.id === action.payload.id);
      if (!entry) return state;
      const teams = applyPointDelta(state.teams, entry.team, -entry.delta, undefined, true);
      const scoreHistory = history.filter(e => e.id !== action.payload.id);
      writeScoreHistory(scoreHistory);
      return { ...state, teams: { ...teams, scoreHistory } };
    }
    case 'ARM_DOUBLE_NEXT_GAME': {
      const { team } = action.payload;
      if (state.teams.doubleNextGame === team) return state;
      writeDoubleNextGame(team);
      return { ...state, teams: { ...state.teams, doubleNextGame: team } };
    }
    case 'CLEAR_DOUBLE_NEXT_GAME': {
      if (!state.teams.doubleNextGame) return state;
      writeDoubleNextGame(null);
      return { ...state, teams: { ...state.teams, doubleNextGame: null } };
    }
    case 'RESET_POINTS': {
      const teams: TeamState = { ...state.teams, scoreHistory: [], doubleNextGame: null };
      for (const key of ALL_TEAM_KEYS) {
        teams[`${key}Name`] = undefined;
        teams[`${key}Points`] = 0;
        teams[`${key}JokersUsed`] = [];
        persist(`${key}Points`, '0');
        unpersist(`${key}Name`);
        unpersist(`${key}JokersUsed`);
      }
      unpersist(CORRECT_ANSWERS_KEY);
      unpersist(SCORE_HISTORY_KEY);
      unpersist(DOUBLE_NEXT_GAME_KEY);
      return { ...state, teams, correctAnswersByGame: {} };
    }
    case 'SET_TEAM_STATE': {
      const ts = action.payload;
      for (const key of ALL_TEAM_KEYS) {
        persist(key, JSON.stringify(ts[key] ?? []));
        writeTeamName(`${key}Name`, ts[`${key}Name`]);
        persist(`${key}Points`, String(ts[`${key}Points`] ?? 0));
        persist(`${key}JokersUsed`, JSON.stringify(ts[`${key}JokersUsed`] ?? []));
      }
      // Seating order survives a partial payload (SessionTab omits it) — only an
      // explicit boolean moves the furniture. The inbound WS path always supplies
      // it, so a remote `false` still clears a local swap.
      const orderSwapped = ts.orderSwapped ?? state.teams.orderSwapped ?? false;
      persist('teamOrderSwapped', String(orderSwapped));
      // Same for the reveal flag: SessionTab spreads the current state, but a
      // payload that omits it must not hide (or show) the teams.
      const teamsRevealed = ts.teamsRevealed ?? state.teams.teamsRevealed ?? false;
      persist(TEAMS_REVEALED_KEY, String(teamsRevealed));
      // Adopt an inbound rev when it is ahead of ours (that is how the Lamport
      // clock advances); otherwise bump, so a LOCAL edit built on top of what we
      // already know — the admin Session tab saving, say — still outranks the
      // value it is replacing. Never goes backwards.
      const rev = nextTeamStateRev(state.teams.rev, ts.rev, action.remote === true);
      writeTeamStateRev(rev);
      // Callers that omit the audit/multiplier fields (e.g. SessionTab) get them
      // filled from current state; the inbound WS path already supplies them.
      // (The team-state echo storm is prevented by the VALUE-based broadcast
      // guard in GameProvider — see lastSentTeamsJsonRef. It now compares a
      // canonical positional projection, `serializeTeams`, so this no longer has
      // to preserve each optional field's insertion position to hold.)
      const teams: TeamState = ts.scoreHistory !== undefined
        ? { ...ts, orderSwapped, teamsRevealed, rev }
        : { ...ts, orderSwapped, teamsRevealed, rev, scoreHistory: state.teams.scoreHistory ?? [], doubleNextGame: state.teams.doubleNextGame ?? null };
      writeScoreHistory(normalizeScoreHistory(teams.scoreHistory));
      writeDoubleNextGame(normalizeDoubleNextGame(teams.doubleNextGame));
      return { ...state, teams };
    }
    case 'SET_CURRENT_GAME': {
      const prev = state.currentGame;
      const next = action.payload;
      // Idempotence: avoid ping-pong with the cross-tab storage listener.
      // Storage events fire in other tabs even when the value is unchanged,
      // so without this guard the show ↔ GM tabs would re-dispatch forever.
      if (
        prev === next ||
        (prev !== null &&
          next !== null &&
          prev.currentIndex === next.currentIndex &&
          prev.totalGames === next.totalGames)
      ) {
        return state;
      }
      writeCurrentGame(next);

      // Per-game joker refresh: when the operator has chosen `per-game` scope,
      // every joker EXCEPT the Aufholjoker (comeback) becomes available again at
      // the start of each game. Gate strictly on the game INDEX changing — a
      // live gameOrder edit re-dispatches this action with a new `totalGames`
      // but the same index, which must NOT wipe mid-game joker usage. Comeback
      // (single-use per show) and the armed `doubleNextGame` multiplier are
      // preserved. The reset is deterministic, so cross-tab (storage listener)
      // and cross-device (WS team-state broadcast) copies converge.
      const indexChanged = (prev?.currentIndex ?? null) !== (next?.currentIndex ?? null);
      // A new game has no live question yet. Gate on the INDEX changing, so a live
      // gameOrder edit (same index, new totalGames) doesn't drop the attribution
      // of an award made right after it.
      const currentQuestion = indexChanged ? null : state.currentQuestion;
      if (state.settings.jokerUsageScope === 'per-game' && indexChanged) {
        const teams: TeamState = { ...state.teams };
        let changed = false;
        for (const key of ALL_TEAM_KEYS) {
          const field = `${key}JokersUsed` as const;
          const current = state.teams[field] ?? [];
          const stripped = current.filter(id => id === COMEBACK_JOKER_ID);
          if (stripped.length === current.length) continue;
          changed = true;
          teams[field] = stripped;
          persist(field, JSON.stringify(stripped));
        }
        if (changed) return { ...state, currentGame: next, currentQuestion, teams };
      }

      return { ...state, currentGame: next, currentQuestion };
    }
    case 'SET_CURRENT_QUESTION': {
      if (state.currentQuestion === action.payload) return state;
      return { ...state, currentQuestion: action.payload };
    }
    case 'USE_JOKER': {
      const { team, jokerId } = action.payload;
      const key = `${team}JokersUsed` as const;
      const current = state.teams[key] ?? [];
      if (current.includes(jokerId)) return state;
      const next = [...current, jokerId];
      persist(key, JSON.stringify(next));
      return { ...state, teams: { ...state.teams, [key]: next } };
    }
    case 'SET_JOKER_USED': {
      const { team, jokerId, used } = action.payload;
      const key = `${team}JokersUsed` as const;
      const current = state.teams[key] ?? [];
      const already = current.includes(jokerId);
      if (used === already) return state;
      const next = used ? [...current, jokerId] : current.filter(id => id !== jokerId);
      persist(key, JSON.stringify(next));
      return { ...state, teams: { ...state.teams, [key]: next } };
    }
    case 'RESET_JOKERS': {
      const teams: TeamState = { ...state.teams, doubleNextGame: null };
      for (const key of ALL_TEAM_KEYS) {
        teams[`${key}JokersUsed`] = [];
        unpersist(`${key}JokersUsed`);
      }
      unpersist(DOUBLE_NEXT_GAME_KEY);
      return { ...state, teams };
    }
    case 'SET_JOKERS_STATE': {
      // A patch, like SET_TEAMS — an omitted team keeps its used-joker list.
      const teams: TeamState = { ...state.teams };
      for (const key of ALL_TEAM_KEYS) {
        const field = `${key}JokersUsed` as const;
        if (hasField(action.payload, field)) teams[field] = action.payload[field] ?? [];
      }
      return { ...state, teams };
    }
    case 'UPDATE_CORRECT_ANSWER': {
      const { gameIndex, question, team, delta } = action.payload;
      const key = String(gameIndex);
      const byQuestion: CorrectAnswersByQuestion = state.correctAnswersByGame[key] ?? {};
      const current = byQuestion[question] ?? {};
      const nextCount = Math.max(0, (current[team] ?? 0) + delta);
      if (nextCount === (current[team] ?? 0)) return state;
      const nextMap: CorrectAnswersMap = {
        ...state.correctAnswersByGame,
        [key]: { ...byQuestion, [question]: { ...current, [team]: nextCount } },
      };
      writeCorrectAnswersMap(nextMap);
      return { ...state, correctAnswersByGame: nextMap };
    }
    case 'SET_CORRECT_ANSWERS': {
      writeCorrectAnswersMap(action.payload);
      return { ...state, correctAnswersByGame: action.payload };
    }
    case 'RESET_GAME_TALLY': {
      // Starting a self-scoring game from its title screen wipes that game's slate, so a
      // replay (or a second run of the same show) doesn't open with the previous round's
      // standing. Only this game's bucket goes — team points and the score log are
      // untouched; those are what admin's "Punkte zurücksetzen" is for.
      const key = String(action.payload.gameIndex);
      if (!state.correctAnswersByGame[key]) return state;
      const nextMap: CorrectAnswersMap = { ...state.correctAnswersByGame };
      delete nextMap[key];
      writeCorrectAnswersMap(nextMap);
      return { ...state, correctAnswersByGame: nextMap };
    }
    case 'REMAP_QUESTION_TALLY': {
      // A live question add/remove shifted the playing game's question indices.
      // The tally is keyed by index, so re-key it or every bucket after the edit
      // is silently misattributed. A deleted question's counts move to the
      // reserved 'none' bucket rather than onto its neighbour — a tap made in a
      // live show is never dropped, but it is never re-attributed either.
      const { gameIndex, moved } = action.payload;
      const key = String(gameIndex);
      const byQuestion = state.correctAnswersByGame[key];
      if (!byQuestion) return state;

      const next: CorrectAnswersByQuestion = {};
      let changed = false;
      const add = (bucket: string, tally: QuestionTally) => {
        const current = next[bucket];
        if (!current) { next[bucket] = tally; return; }
        const merged: QuestionTally = { ...current };
        for (const team of ALL_TEAM_KEYS) {
          const sum = (current[team] ?? 0) + (tally[team] ?? 0);
          if (sum !== 0) merged[team] = sum;
        }
        next[bucket] = merged;
      };
      for (const [question, tally] of Object.entries(byQuestion)) {
        const from = Number(question);
        if (!Number.isInteger(from) || from < 0 || from >= moved.length) {
          add(question, tally); // 'none' and anything out of range stays put
          continue;
        }
        const to = moved[from];
        const bucket = to === null || to === undefined ? NO_QUESTION_KEY : String(to);
        if (bucket !== question) changed = true;
        add(bucket, tally);
      }
      if (!changed) return state;

      const nextMap: CorrectAnswersMap = { ...state.correctAnswersByGame, [key]: next };
      writeCorrectAnswersMap(nextMap);
      return { ...state, correctAnswersByGame: nextMap };
    }
    case 'CLEAR_ALL': {
      clearPersisted();
      const teams: TeamState = { ...emptyTeams(), scoreHistory: [], doubleNextGame: null, orderSwapped: false, teamsRevealed: false };
      return { ...state, teams, correctAnswersByGame: {} };
    }
    default:
      return state;
  }
}

// ── Context ──

interface GameContextValue {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  loadSettings: () => Promise<void>;
  awardPoints: (team: TeamKey, points: number) => void;
  /** Full reshuffle of `players` into the active teams. Leaves `teamsRevealed` alone. */
  assignTeams: (players: RosterPlayer[]) => void;
  /** Bring the draw in line with `players` without reshuffling (add/remove only). */
  reconcileTeamDraw: (players: RosterPlayer[]) => void;
  /** Let the show display the draw ("Teams zuweisen" in random mode). */
  revealTeams: () => void;
}

const GameContext = createContext<GameContextValue | null>(null);

function isShowTab(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.startsWith('/show');
}

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, getInitialState);

  // Echo-loop guards. We dedup team-state broadcasts BY VALUE (serialized
  // last-sent/received payload) rather than by object reference: a reference
  // guard breaks the instant any reducer returns a fresh object, and a single
  // stale/cached peer that re-wraps can then perpetuate an infinite echo storm
  // (saturating the socket → 30s lag + awards clobbered to 0). With a value
  // guard, an inbound update we apply produces the same serialized teams →
  // the broadcast effect skips it, so received state is never echoed back.
  const lastSentTeamsJsonRef = useRef<string | null>(null);
  const lastRemoteCorrectAnswersRef = useRef<CorrectAnswersMap | null>(null);
  // A team-state broadcast that sendWs dropped (socket not OPEN), retried on
  // the next connection open.
  const pendingTeamsRef = useRef<TeamState | null>(null);
  // Same, for the per-question tally channel.
  const pendingCorrectRef = useRef<CorrectAnswersMap | null>(null);
  // Lamport clock for the tally channel — see TALLY_REV_KEY above.
  const tallyRevRef = useRef(readTallyRev());

  // One-shot cold-start gate (show tabs only). Flips false on the first
  // inbound message on each respective channel; while true, an inbound
  // carrying data is dropped and our (empty) state is re-asserted back to
  // the server cache. See captureColdStartFlags above for the why.
  const teamsColdGateRef = useRef(isShowTab() && coldStartEmptyTeams);
  const correctColdGateRef = useRef(isShowTab() && coldStartEmptyCorrect);

  const loadSettingsAction = useCallback(async () => {
    try {
      const data = await fetchSettings();
      // `teamCount` is the authority; `pointSystemEnabled` is exactly
      // `teamCount > 0`. A server that predates the field (or a fixture) still
      // works: fall back to the historic two teams when scoring is on.
      const teamCount = typeof data.teamCount === 'number'
        ? normalizeTeamCount(data.teamCount)
        : (data.pointSystemEnabled !== false ? DEFAULT_TEAM_COUNT : 0);
      // Cache the resolved title for `emitCachedGamemasterState()`, which runs
      // before React mounts and so cannot read state. Show tabs only — the
      // admin/gamemaster zones never emit it, and writing there would only
      // clutter their localStorage. See specs/show-title.md.
      const showTitle = normalizeShowTitle(data.showTitle);
      if (isShowTab()) cacheShowTitle(showTitle);
      dispatch({
        type: 'SET_SETTINGS',
        payload: {
          showTitle,
          pointSystemEnabled: teamCount > 0,
          teamCount,
          pointMode: normalizePointMode(data.pointMode),
          incompatibleGames: data.incompatibleGames ?? [],
          teamRandomizationEnabled: data.teamRandomizationEnabled !== false,
          teamMirrorEnabled: data.teamMirrorEnabled === true,
          // Already gated server-side — an empty map means "mark nothing".
          teamColors: normalizeTeamColors(data.teamColors),
          globalRules: data.globalRules || [],
          isCleanInstall: data.isCleanInstall === true,
          enabledJokers: data.enabledJokers || [],
          jokerRules: data.jokerRules || [],
          jokersInLastGame: data.jokersInLastGame === true,
          jokerUsageScope: data.jokerUsageScope === 'per-game' ? 'per-game' : 'per-gameshow',
          backgroundMusicSource: data.backgroundMusicSource === 'default' ? 'default' : 'theme',
          players: normalizeSettingsPlayers(data.players),
          registry: normalizeSettingsPlayers(data.registry),
          binned: normalizeSettingsPlayers(data.binned),
          totalGames: typeof data.totalGames === 'number' && data.totalGames > 0 ? data.totalGames : 0,
        },
      });
    } catch (err) {
      console.error('Failed to load settings:', err);
    }
  }, []);

  const awardPoints = useCallback(
    (team: TeamKey, points: number) => {
      dispatch({ type: 'AWARD_POINTS', payload: { team, points } });
    },
    []
  );

  // Read at call time via a ref so `assignTeams` keeps its stable identity — it
  // is a dependency of HomeScreen's gamemaster command listener, which would
  // otherwise re-register on every settings change.
  const teamCountRef = useRef(state.settings.teamCount);
  teamCountRef.current = state.settings.teamCount;

  // The rosters, read at call time so `reconcileTeamDraw` stays stable too.
  const teamsRef = useRef(state.teams);
  teamsRef.current = state.teams;

  const assignTeams = useCallback((players: RosterPlayer[]) => {
    // Shuffle + round-robin over however many teams the gameshow runs with
    // (0-4). A count of 0 has no teams to deal into. See src/utils/teamDraw.ts.
    const keys = teamKeys(teamCountRef.current);
    if (keys.length === 0) return;
    dispatch({ type: 'SET_TEAMS', payload: drawTeams(players, keys) });
  }, []);

  const reconcileTeamDraw = useCallback((players: RosterPlayer[]) => {
    const patch = reconcileDraw(teamsRef.current, players, teamKeys(teamCountRef.current));
    if (patch) {
      // Keep the ref current so a second call before the re-render (debounce
      // flush + submit) reconciles against the patched rosters.
      teamsRef.current = { ...teamsRef.current, ...patch };
      dispatch({ type: 'SET_TEAMS', payload: patch });
    }
  }, []);

  const revealTeams = useCallback(() => {
    dispatch({ type: 'SET_TEAMS_REVEALED', payload: { revealed: true } });
  }, []);

  // A registry rename while the show runs (admin Spieler tab → content-changed →
  // settings reload) reaches the drawn players, before and after the reveal —
  // and a player added live by name gets their new registry id here once the
  // show's write reached the gameshow. Only the active show tab writes it, so
  // the GM and admin don't race it. See specs/players.md.
  useEffect(() => {
    if (!isShowTab() || isInactiveShowTab()) return;
    const patch = applyPlayerRenames(teamsRef.current, state.settings.players, teamKeys(teamCountRef.current));
    if (patch) {
      teamsRef.current = { ...teamsRef.current, ...patch };
      dispatch({ type: 'SET_TEAMS', payload: patch });
    }
  }, [state.settings.players]);

  // Broadcast team state on local mutations. Skip when the serialized value is
  // unchanged from what we last sent OR just received (value-based echo guard,
  // see lastSentTeamsJsonRef above), or when this is an inactive show tab.
  useEffect(() => {
    if (isInactiveShowTab()) return;
    const json = serializeTeams(state.teams);
    if (json === lastSentTeamsJsonRef.current) return;
    // Record only what actually went out: sendWs is a no-op while the socket is
    // reconnecting, and marking a dropped payload as "sent" left the peers on
    // the old value until something else changed. Re-sent on the next open.
    if (!sendWs('gamemaster-team-state-v3', state.teams)) {
      pendingTeamsRef.current = state.teams;
      return;
    }
    pendingTeamsRef.current = null;
    lastSentTeamsJsonRef.current = json;
  }, [state.teams]);

  // Flush a broadcast that was dropped because the socket was down. Safe for
  // every zone (not just the show): the rev guard means this can only ever
  // land if nothing newer has been published in the meantime.
  useEffect(() => onWsOpen(() => {
    const pending = pendingTeamsRef.current;
    if (!pending || isInactiveShowTab()) return;
    if (sendWs('gamemaster-team-state-v3', pending)) {
      pendingTeamsRef.current = null;
      lastSentTeamsJsonRef.current = serializeTeams(pending);
    }
  }), []);

  // Broadcast the per-question tally on local mutations. Same guards.
  //
  // The send is checked, exactly like the team-state one above: `sendWs` is a
  // no-op while the socket is reconnecting (1-10s backoff on venue WiFi), and
  // dropping the payload silently meant a GM tap made in that window never
  // reached anyone — then the server's cached tally came back on reconnect and
  // overwrote it. Queue and flush instead.
  useEffect(() => {
    if (isInactiveShowTab()) return;
    if (state.correctAnswersByGame === lastRemoteCorrectAnswersRef.current) return;
    // Authoring a local change — outrank everything we have seen.
    const rev = tallyRevRef.current + 1;
    if (!sendWs('gamemaster-question-tally', withTallyRev(state.correctAnswersByGame, rev))) {
      pendingCorrectRef.current = state.correctAnswersByGame;
      return;
    }
    tallyRevRef.current = rev;
    writeTallyRev(rev);
    pendingCorrectRef.current = null;
  }, [state.correctAnswersByGame]);

  // Flush a tally broadcast that was dropped because the socket was down.
  useEffect(() => onWsOpen(() => {
    const pending = pendingCorrectRef.current;
    if (!pending || isInactiveShowTab()) return;
    const rev = tallyRevRef.current + 1;
    if (sendWs('gamemaster-question-tally', withTallyRev(pending, rev))) {
      tallyRevRef.current = rev;
      writeTallyRev(rev);
      pendingCorrectRef.current = null;
    }
  }), []);

  // Apply remote team-state updates.
  useWsChannel<TeamState | null>('gamemaster-team-state-v3', (payload) => {
    if (!payload) return;
    const next: TeamState = {
      scoreHistory: normalizeScoreHistory(payload.scoreHistory),
      doubleNextGame: normalizeDoubleNextGame(payload.doubleNextGame),
      // Seating order rides this channel — it MUST be copied through. Dropping
      // it here left every device except the one that pressed "Teams tauschen"
      // with a stale flag, so the GM surfaces that compute their own order
      // (CorrectAnswersTracker, joker cards) stopped mirroring the show.
      // Always set it explicitly: `undefined` would be treated as "omitted" by
      // SET_TEAM_STATE and resurrect the local value instead of clearing it.
      orderSwapped: payload.orderSwapped === true,
      // A legacy peer / server cache has no flag: derive it like a cold read.
      teamsRevealed: typeof payload.teamsRevealed === 'boolean' ? payload.teamsRevealed : anyRoster(payload),
      rev: typeof payload.rev === 'number' ? payload.rev : 0,
      ...emptyTeams(),
    };
    // Every team's fields are rebuilt explicitly (never spread from the payload)
    // so an untrusted peer cannot inject extra keys, and so a team the sender
    // omitted lands as empty rather than `undefined` — SET_TEAM_STATE would read
    // `undefined` as "omitted" and resurrect the local value.
    for (const key of ALL_TEAM_KEYS) {
      const roster = payload[key];
      const name = payload[`${key}Name`];
      const points = payload[`${key}Points`];
      const jokers = payload[`${key}JokersUsed`];
      // Converted, not filtered: a legacy peer or cache sends name strings.
      next[key] = normalizeRoster(roster);
      next[`${key}Name`] = typeof name === 'string' && name.trim() ? name : undefined;
      next[`${key}Points`] = typeof points === 'number' ? points : 0;
      next[`${key}JokersUsed`] = Array.isArray(jokers) ? jokers : [];
    }
    // Stale-write guard: a peer that has fallen behind — a show re-seeding on
    // reconnect, a background tab taking over, a cache replay from an earlier
    // session — must not roll our score back. Re-assert ours so the sender
    // converges on the newer value instead of the two of us diverging.
    if ((next.rev ?? 0) < (state.teams.rev ?? 0)) {
      sendWs('gamemaster-team-state-v3', state.teams);
      return;
    }
    if (teamsColdGateRef.current) {
      teamsColdGateRef.current = false;
      // An INACTIVE show tab has no authority to author a wipe. Scenario that
      // made this critical: the projector laptop dies mid-show, the operator
      // opens /show on a spare (no localStorage → cold gate armed), the server
      // pushes the real state (14:11, rev 42), the gate refuses it and authors
      // empty state at rev 43 — and the moment the operator clicks
      // "übernehmen", onBecameActive broadcasts empty@rev43, which outranks 42
      // and resets points, names, jokers and the whole score history on every
      // device. Adopt the snapshot instead; the gate only exists to stop a
      // stale cache repopulating a deliberately-cleared ACTIVE show.
      if (isInactiveShowTab()) {
        lastSentTeamsJsonRef.current = serializeTeams(next);
        dispatch({ type: 'SET_TEAM_STATE', payload: next, remote: true });
        return;
      }
      const hasData =
        ALL_TEAM_KEYS.some(k =>
          (next[k]?.length ?? 0) > 0 ||
          !!next[`${k}Name`] ||
          (next[`${k}Points`] ?? 0) > 0 ||
          (next[`${k}JokersUsed`]?.length ?? 0) > 0) ||
        (next.scoreHistory?.length ?? 0) > 0 ||
        !!next.doubleNextGame;
      if (hasData) {
        // Re-assert our (deliberately empty) state. Routed through the reducer
        // rather than a bare sendWs so it authors a rev ABOVE the snapshot we
        // just refused — otherwise the stale-write guard on the other side, or
        // the server's, would reject the wipe and the old state would return.
        dispatch({ type: 'SET_TEAM_STATE', payload: { ...state.teams, rev: next.rev } });
        return;
      }
    }
    // Record the value we're about to apply so the broadcast effect (which
    // fires on the resulting state change) recognises it as already-known and
    // does NOT echo it back. This is what breaks the cross-tab storm.
    lastSentTeamsJsonRef.current = serializeTeams(next);
    dispatch({ type: 'SET_TEAM_STATE', payload: next, remote: true });
  });

  // Apply remote per-question tally updates.
  useWsChannel<CorrectAnswersMap | null>('gamemaster-question-tally', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const next = normalizeCorrectAnswersMap(payload);
    const incomingRev = tallyRevOf(payload);
    // Stale-write guard, mirroring team-state. A peer that fell behind — most
    // often a show tab re-seeding the server cache on reconnect — must not
    // revert marks the gamemaster made in the meantime. Re-assert ours so the
    // sender converges instead of the two of us diverging. A rev-less payload
    // (rev 0, i.e. an older PWA) is only refused once we have authored
    // something ourselves, so a first-run peer still seeds normally.
    if (incomingRev < tallyRevRef.current) {
      sendWs('gamemaster-question-tally', withTallyRev(state.correctAnswersByGame, tallyRevRef.current));
      return;
    }
    tallyRevRef.current = Math.max(tallyRevRef.current, incomingRev);
    writeTallyRev(tallyRevRef.current);
    if (correctColdGateRef.current) {
      correctColdGateRef.current = false;
      // Same rule as the team-state gate above: an inactive tab adopts rather
      // than re-asserting, so a spare show tab cannot erase the GM's tally.
      if (isInactiveShowTab()) {
        lastRemoteCorrectAnswersRef.current = next;
        dispatch({ type: 'SET_CORRECT_ANSWERS', payload: next });
        return;
      }
      if (Object.keys(next).length > 0) {
        sendWs('gamemaster-question-tally', withTallyRev(state.correctAnswersByGame, tallyRevRef.current + 1));
        return;
      }
    }
    lastRemoteCorrectAnswersRef.current = next;
    dispatch({ type: 'SET_CORRECT_ANSWERS', payload: next });
  });

  // Live config reload: when config.json changes on disk, re-fetch settings so
  // point-system / global-rules / enabled-jokers / team-randomization changes
  // apply without a page reload. Pure read — no broadcast. See
  // specs/live-config-reload.md.
  useWsChannel<ContentChangedPayload>('content-changed', (payload) => {
    if (payload?.config) loadSettingsAction();
  });

  // Re-seed server cache on reconnect. Only the show tab does this;
  // otherwise an iPad gamemaster reconnecting could overwrite the
  // laptop's live state with stale data.
  const latestTeamsRef = useRef(state.teams);
  latestTeamsRef.current = state.teams;
  const latestCorrectRef = useRef(state.correctAnswersByGame);
  latestCorrectRef.current = state.correctAnswersByGame;

  useEffect(() => {
    if (!isShowTab()) return;
    return onWsOpen(() => {
      if (isInactiveShowTab()) return;
      sendWs('gamemaster-team-state-v3', latestTeamsRef.current);
      sendWs('gamemaster-question-tally', withTallyRev(latestCorrectRef.current, tallyRevRef.current));
    });
  }, []);

  // Re-emit team/correct state when this tab takes over as the active show
  // (claim or auto-promotion). Without this, the server cache keeps the
  // previous active tab's values until something mutates locally.
  useEffect(() => {
    if (!isShowTab()) return;
    return onBecameActive(() => {
      sendWs('gamemaster-team-state-v3', latestTeamsRef.current);
      sendWs('gamemaster-question-tally', withTallyRev(latestCorrectRef.current, tallyRevRef.current));
    });
  }, []);

  // Re-emit when the server asks (new GM connected, cache empty).
  useEffect(() => {
    if (!isShowTab()) return;
    return onReemitRequest(() => {
      if (isInactiveShowTab()) return;
      sendWs('gamemaster-team-state-v3', latestTeamsRef.current);
      sendWs('gamemaster-question-tally', withTallyRev(latestCorrectRef.current, tallyRevRef.current));
    });
  }, []);

  useEffect(() => {
    loadSettingsAction();
  }, [loadSettingsAction]);

  // Publish the operator's team colours to CSS for every zone at once — the show,
  // the gamemaster and the admin all mount this provider. See specs/team-colors.md.
  useTeamColorVars(state.settings.teamColors);

  // Cross-tab sync of currentGame: when the show tab dispatches
  // SET_CURRENT_GAME and writes to localStorage, the storage event fires in
  // every other same-origin tab — pick it up so the gamemaster and admin
  // stay in sync (e.g. for the joker last-game lockout).
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CURRENT_GAME_KEY) return;
      const next = readCurrentGame();
      dispatch({ type: 'SET_CURRENT_GAME', payload: next });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return (
    <GameContext.Provider
      value={{
        state,
        dispatch,
        loadSettings: loadSettingsAction,
        awardPoints,
        assignTeams,
        reconcileTeamDraw,
        revealTeams,
      }}
    >
      {children}
    </GameContext.Provider>
  );
}

export function useGameContext(): GameContextValue {
  const ctx = useContext(GameContext);
  if (!ctx) throw new Error('useGameContext must be used within GameProvider');
  return ctx;
}
