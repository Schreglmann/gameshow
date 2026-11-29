import { createContext, useContext, useState, useEffect, useRef, useMemo } from 'react';
import { isTouchDevice } from '@/utils/isTouchDevice';
import type { GameshowConfig, GameFileSummary, GameType, Player, PointMode } from '@/types/config';
import { fetchGames } from '@/services/backendApi';
import { gameTypeMatchesQuery, gameSupportsTeamCount, gameUsesCorrectAnswerTally, teamCountSupportLabel } from '@/data/gameTypeInfo';
import { DEFAULT_TEAM_COUNT, normalizeTeamCount } from '@/utils/teams';
import { DEFAULT_POINT_MODE, normalizePointMode } from '@/utils/pointMode';
import { DEFAULT_SHOW_TITLE } from '@/utils/showTitle';
import { useDragReorder } from './useDragReorder';
import { JOKER_CATALOG } from '@/data/jokers';
import JokerIcon from '@/components/common/JokerIcon';
import { useTheme } from '@/context/ThemeContext';
import { useConfirm } from './ConfirmContext';
import { OVERLAP_BADGE, OVERLAP_BADGE_GAME, OVERLAP_ORDER, gameRefs } from './overlapBadges';
import { openPlayer } from './openPlayer';
import { gameEditorHash } from './openGame';
import { adminLabel, fullName, nameKey, normalizePlayerName, playerMatchesQuery } from '@/utils/playerNames';
import { playerById, playerLabel, playerShortLabels } from '@/utils/playerRegistry';
import {
  buildOverlapContext,
  classifyOverlap,
  classifyGameOverlap,
  refProvenance,
  playersWhoPlayed,
  type Overlap,
  type OverlapContext,
} from '@/utils/playerStats';

/**
 * The player registry by id, for the helpers below that print player names
 * (overlap tooltips, provenance lines). Gameshows store ids; the admin always
 * shows full names. See specs/players.md.
 */
const PlayerRegistryContext = createContext<ReadonlyMap<string, Player>>(new Map());

// ── Overlap helpers ───────────────────────────────────────────────────────────
//
// "Played" is derived from gameshow membership + config order, not a per-game
// field — see src/utils/playerStats.ts and specs/game-planning.md.

/** Instance keys offered in the add-to-gameshow pickers: non-template, non-disabled.
 *  See specs/game-disable.md. */
function enabledInstances(g: GameFileSummary): string[] {
  const disabled = g.disabledInstances ?? [];
  return g.instances.filter(i => i !== 'template' && !disabled.includes(i));
}

/**
 * The instance a gameOrder row gets when its game is switched to `g`: the row's
 * current instance if `g` has it, else `g`'s only enabled instance, else none
 * (the operator picks one). Shared by the pick and the row's ↗ editor links so
 * both point at the same instance.
 */
function rowInstanceFor(g: GameFileSummary, currentInstance: string): string {
  if (g.isSingleInstance) return '';
  const instances = enabledInstances(g);
  return instances.includes(currentInstance) ? currentInstance
    : instances.length === 1 ? instances[0]!
    : '';
}

/**
 * Tooltip for an overlap badge. For partial/full badges it names the current
 * players who already know the game (from happened shows); otherwise the static
 * description.
 */
function overlapTitle(
  overlap: Overlap,
  ref: string,
  ctx: OverlapContext,
  base: string,
  byId: ReadonlyMap<string, Player>,
): string {
  if (overlap === 'partial' || overlap === 'full') {
    const who = playersWhoPlayed(ref, ctx);
    if (who.length) return `Kennen das Spiel schon: ${who.map(id => playerLabel(id, byId)).join(', ')}`;
  }
  return base;
}

// ── Players combobox (multi-select with tag chips) ───────────────────────────
//
// Picks players from the global registry by id. A name that is not in the
// registry offers "„…“ neu anlegen", which opens a first/last-name form and
// creates the player in the registry and in this gameshow in one step.
// See specs/players.md.

interface PlayersComboboxProps {
  /** Player ids of this gameshow. */
  selected: string[];
  registry: Player[];
  onChange: (ids: string[]) => void;
  /** Create a registry player and add them here. Returns a German error, or null on success. */
  onCreate: (firstName: string, lastName: string, nickname: string) => string | null;
  onPlayerClick: (id: string) => void;
  /** Deleted players (the local bin): offered only for a name typed in full. */
  binned?: Player[];
  /** Bring a binned player back into the registry and add them here. */
  onRestore?: (player: Player) => void;
  /** The input got the focus (the tab refreshes the bin). */
  onFocusInput?: () => void;
}

interface CreateDraft {
  firstName: string;
  lastName: string;
  nickname: string;
  error: string | null;
}

/** "anna maria müller" → first "Anna", last "Maria Müller" (the form lets you fix a double first name). */
function splitTyped(query: string): { firstName: string; lastName: string } {
  const name = normalizePlayerName(query);
  const space = name.indexOf(' ');
  return space < 0 ? { firstName: name, lastName: '' } : { firstName: name.slice(0, space), lastName: name.slice(space + 1) };
}

function PlayersCombobox({ selected, registry, onChange, onCreate, onPlayerClick, binned = [], onRestore, onFocusInput }: PlayersComboboxProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [hlIndex, setHlIndex] = useState(-1);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<CreateDraft | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => playerById(registry), [registry]);

  const q = query.trim().toLowerCase();
  // Binned (deleted) players count as disabled here: only a name typed in full.
  const binnedIds = useMemo(() => {
    const inRegistry = new Set(registry.map(p => p.id));
    return new Set(binned.filter(p => !inRegistry.has(p.id)).map(p => p.id));
  }, [registry, binned]);
  // Disabled players only for a name typed in full. See specs/players.md.
  const suggestions = useMemo(
    () => [...registry, ...binned.filter(p => binnedIds.has(p.id)).map(p => ({ ...p, disabled: true }))]
      .filter(p => !selected.includes(p.id) && playerMatchesQuery(p, q))
      .sort((a, b) => fullName(a).localeCompare(fullName(b), 'de')),
    [registry, binned, binnedIds, selected, q],
  );
  // Offer to create the typed name unless the registry already has exactly it.
  const typedKey = q ? nameKey(splitTyped(query)) : '';
  const exact = q ? registry.find(p => nameKey(p) === typedKey) : undefined;
  const binnedExact = q && !exact ? binned.find(p => binnedIds.has(p.id) && nameKey(p) === typedKey) : undefined;
  const offerCreate = q !== '' && !exact && !binnedExact;
  const itemCount = suggestions.length + (offerCreate ? 1 : 0);

  const reset = () => { setQuery(''); setHlIndex(-1); };

  const add = (player: Player) => {
    if (binnedIds.has(player.id)) onRestore?.(binned.find(p => p.id === player.id) ?? player);
    else if (!selected.includes(player.id)) onChange([...selected, player.id]);
    setNote(null);
    reset();
  };

  const remove = (id: string) => onChange(selected.filter(p => p !== id));

  const startCreate = () => {
    setDraft({ ...splitTyped(query), nickname: '', error: null });
    setOpen(false);
    setNote(null);
  };

  const submitCreate = () => {
    if (!draft) return;
    const error = onCreate(draft.firstName, draft.lastName, draft.nickname);
    if (error) { setDraft({ ...draft, error }); return; }
    setDraft(null);
    reset();
    inputRef.current?.focus();
  };

  const pick = (i: number) => {
    if (i < suggestions.length) add(suggestions[i]!);
    else if (offerCreate) startCreate();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open && itemCount) setHlIndex(i => Math.min(i + 1, itemCount - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) setHlIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (hlIndex >= 0 && hlIndex < itemCount) {
        pick(hlIndex);
      } else if (exact) {
        if (selected.includes(exact.id)) setNote(`„${adminLabel(exact)}“ ist bereits in dieser Gameshow.`);
        else add(exact);
      } else if (binnedExact) {
        add(binnedExact);
      } else if (open && suggestions.length === 1) {
        // Exactly one match shown → Enter adds it directly, no need to arrow-key down first.
        add(suggestions[0]!);
      } else if (offerCreate) {
        startCreate();
      }
    } else if (e.key === 'Backspace' && !query && selected.length) {
      remove(selected[selected.length - 1]!);
    }
  };

  return (
    <div className="players-combobox-wrap">
      <div className="players-combobox">
        {selected.map(id => {
          const known = byId.has(id);
          const label = playerLabel(id, byId);
          return (
            <span key={id} className={`player-tag${known ? '' : ' unknown'}`}>
              <button
                type="button"
                className="player-tag-name"
                onMouseDown={e => { e.preventDefault(); if (known) onPlayerClick(id); }}
                title={known ? `${label} öffnen` : 'Nicht in der Spielerliste'}
              >{label}</button>
              <button className="player-tag-remove" onMouseDown={e => { e.preventDefault(); remove(id); }}>×</button>
            </span>
          );
        })}
        <div className="players-input-wrap">
          <input
            ref={inputRef}
            className="players-combobox-input"
            value={query}
            onChange={e => { setQuery(e.target.value); setOpen(true); setHlIndex(-1); setNote(null); }}
            onFocus={() => { setOpen(true); onFocusInput?.(); }}
            onBlur={() => setTimeout(() => { setOpen(false); setHlIndex(-1); }, 150)}
            onKeyDown={handleKeyDown}
            placeholder="Spieler hinzufügen…"
          />
          {open && itemCount > 0 && (
            <div className="players-combobox-dropdown">
              {suggestions.map((p, i) => (
                <button
                  key={p.id}
                  className={`players-combobox-item${i === hlIndex ? ' highlighted' : ''}`}
                  onMouseDown={e => { e.preventDefault(); add(p); }}
                  onMouseEnter={() => setHlIndex(i)}
                >
                  {adminLabel(p)}
                  {binnedIds.has(p.id) && <span className="players-combobox-binned"> · aus dem Papierkorb</span>}
                </button>
              ))}
              {offerCreate && (
                <button
                  className={`players-combobox-item players-combobox-create${hlIndex === suggestions.length ? ' highlighted' : ''}`}
                  onMouseDown={e => { e.preventDefault(); startCreate(); }}
                  onMouseEnter={() => setHlIndex(suggestions.length)}
                >
                  + „{query.trim()}“ neu anlegen
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {note && <p className="be-field-hint" role="status">{note}</p>}
      {draft && (
        <form
          className="player-create-form"
          onSubmit={e => { e.preventDefault(); submitCreate(); }}
        >
          <input
            className="be-input"
            autoFocus
            aria-label="Vorname"
            placeholder="Vorname"
            value={draft.firstName}
            onChange={e => setDraft({ ...draft, firstName: e.target.value, error: null })}
          />
          <input
            className="be-input"
            aria-label="Nachname"
            placeholder="Nachname"
            value={draft.lastName}
            onChange={e => setDraft({ ...draft, lastName: e.target.value, error: null })}
          />
          <input
            className="be-input"
            aria-label="Spitzname"
            placeholder={draft.firstName.trim() ? `Spitzname (${draft.firstName.trim()})` : 'Spitzname (sonst Vorname)'}
            title="So heißt der Spieler in der Show. Leer = Vorname."
            value={draft.nickname}
            onChange={e => setDraft({ ...draft, nickname: e.target.value, error: null })}
          />
          <button type="submit" className="admin-button">Anlegen</button>
          <button type="button" className="admin-button secondary" onClick={() => setDraft(null)}>Abbrechen</button>
          {draft.error && <p className="be-field-hint be-field-error" role="alert">{draft.error}</p>}
        </form>
      )}
    </div>
  );
}

// ── Searchable game combobox ──────────────────────────────────────────────────

interface ComboboxProps {
  games: GameFileSummary[];
  value: string;
  onChange: (fileName: string) => void;
  placeholder?: string;
  ctx?: OverlapContext;
  /** Instance each entry's ↗ editor link opens. Ignored for single-instance games. */
  linkInstance?: (g: GameFileSummary) => string | undefined;
}

/**
 * ↗ link beside a dropdown entry that opens the game in the Spiele tab's editor.
 * A sibling of the entry's select button (a link inside a button is invalid
 * HTML). preventDefault on mousedown keeps the input focused so its blur timer
 * doesn't close the dropdown first; Cmd/Ctrl/middle-click opens a new tab.
 */
function EditorLink({ fileName, instance, label }: { fileName: string; instance?: string; label: string }) {
  const title = `„${label}“ im Editor öffnen`;
  return (
    <a
      className="game-combobox-open"
      href={`#${gameEditorHash(fileName, instance)}`}
      title={title}
      aria-label={title}
      onMouseDown={e => e.preventDefault()}
    >↗</a>
  );
}

function GameCombobox({ games, value, onChange, placeholder = 'Spiel suchen...', ctx, linkInstance }: ComboboxProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [hlIndex, setHlIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = games.find(g => g.fileName === value);
  const displayValue = open ? query : (selected ? selected.title : '');

  const filtered = games.filter(g =>
    !query ||
    g.title.toLowerCase().includes(query.toLowerCase()) ||
    g.fileName.toLowerCase().includes(query.toLowerCase()) ||
    gameTypeMatchesQuery(g.type, query)
  );

  const select = (fileName: string) => {
    onChange(fileName);
    setQuery('');
    setOpen(false);
    setHlIndex(-1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open && filtered.length) setHlIndex(i => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) setHlIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (hlIndex >= 0 && hlIndex < filtered.length) select(filtered[hlIndex]!.fileName);
      else if (open && filtered.length === 1) select(filtered[0]!.fileName); // single match → Enter selects it
    } else if (e.key === 'Escape') {
      setOpen(false);
      setHlIndex(-1);
      inputRef.current?.blur();
    }
  };

  return (
    <div className="game-combobox">
      <input
        ref={inputRef}
        className="be-input"
        value={displayValue}
        placeholder={placeholder}
        onChange={e => { setQuery(e.target.value); setOpen(true); setHlIndex(-1); }}
        onFocus={() => { setQuery(''); setOpen(true); setHlIndex(-1); }}
        onClick={() => { setQuery(''); setOpen(true); setHlIndex(-1); }}
        onBlur={() => setTimeout(() => { setOpen(false); setHlIndex(-1); }, 120)}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <div className="game-combobox-dropdown">
          {filtered.length === 0 ? (
            <div className="game-combobox-empty">Keine Treffer</div>
          ) : (
            filtered.map((g, i) => {
              const ol = ctx ? classifyGameOverlap(gameRefs(g), ctx) : null;
              const badge = ol ? OVERLAP_BADGE_GAME[ol] : null;
              const linkInst = g.isSingleInstance ? undefined : linkInstance?.(g);
              return (
                <div
                  key={g.fileName}
                  className={`game-combobox-row ${g.fileName === value ? 'selected' : ''}${i === hlIndex ? ' highlighted' : ''}`}
                  onMouseEnter={() => setHlIndex(i)}
                >
                  <button
                    className="game-combobox-item"
                    onMouseDown={e => { e.preventDefault(); select(g.fileName); }}
                  >
                    <span className="game-combobox-title">{g.title}</span>
                    <span className="game-combobox-file">{g.fileName}</span>
                    {badge && <span className={`overlap-badge ${badge.className}`} title={badge.title}>{badge.label}</span>}
                  </button>
                  <EditorLink fileName={g.fileName} instance={linkInst} label={linkInst ? `${g.title} (${linkInst})` : g.title} />
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

// ── Instance combobox ─────────────────────────────────────────────────────────

interface InstanceComboboxProps {
  instances: string[];
  value: string;
  onChange: (inst: string) => void;
  gameData?: GameFileSummary;
  /** Undefined hides the overlap badges (e.g. for already-played gameshows). */
  ctx?: OverlapContext;
  placeholder?: string;
}

function InstanceCombobox({ instances, value, onChange, gameData, ctx, placeholder = 'Instanz...' }: InstanceComboboxProps) {
  const playerRegistry = useContext(PlayerRegistryContext);
  const [open, setOpen] = useState(false);
  const [hlIndex, setHlIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);

  const select = (inst: string) => { onChange(inst); setOpen(false); setHlIndex(-1); };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (open && instances.length) setHlIndex(i => Math.min(i + 1, instances.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open) setHlIndex(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (hlIndex >= 0 && hlIndex < instances.length) select(instances[hlIndex]!);
      else if (open && instances.length === 1) select(instances[0]!); // single instance → Enter selects it
    } else if (e.key === 'Escape') {
      setOpen(false);
      setHlIndex(-1);
      inputRef.current?.blur();
    }
  };

  return (
    <div className="game-combobox" style={{ width: 150, flex: 'none' }}>
      <input
        ref={inputRef}
        className="be-input"
        value={value}
        placeholder={placeholder}
        readOnly
        onFocus={() => { setOpen(true); setHlIndex(-1); }}
        onClick={() => { setOpen(true); setHlIndex(-1); }}
        onBlur={() => setTimeout(() => { setOpen(false); setHlIndex(-1); }, 120)}
        onKeyDown={handleKeyDown}
      />
      {open && (
        <div className="game-combobox-dropdown">
          {instances.map((inst, i) => {
            const ref = gameData ? `${gameData.fileName}/${inst}` : inst;
            const ol = ctx ? classifyOverlap(ref, ctx) : null;
            const badge = (ol && (ol === 'fresh' || ctx!.currentPlayerIds.length > 0)) ? OVERLAP_BADGE_GAME[ol] : null;
            return (
              <div
                key={inst}
                className={`game-combobox-row ${inst === value ? 'selected' : ''}${i === hlIndex ? ' highlighted' : ''}`}
                onMouseEnter={() => setHlIndex(i)}
              >
                <button
                  className="game-combobox-item"
                  onMouseDown={e => { e.preventDefault(); select(inst); }}
                >
                  <span className="game-combobox-title">{inst}</span>
                  {badge && <span className={`overlap-badge ${badge.className}`} title={ol && ctx ? overlapTitle(ol, ref, ctx, badge.title, playerRegistry) : badge.title}>{badge.label}</span>}
                </button>
                {gameData && <EditorLink fileName={gameData.fileName} instance={inst} label={`${gameData.title} (${inst})`} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Planning overview ─────────────────────────────────────────────────────────

interface PlanningProps {
  games: GameFileSummary[];
  ctx: OverlapContext;
  gameshows: Record<string, GameshowConfig>;
  addedRefs: ReadonlySet<string>;
  onAdd: (ref: string) => void;
  /** When false, overlap badges + provenance are hidden (already-played gameshow). */
  showBadges: boolean;
}

/**
 * Where a ref was played (past gameshows) / is planned (following gameshows),
 * limited to shows that share a current-roster member. Replaces the old raw
 * `_players` session strings.
 */
function ProvenanceList({ refValue, ctx, gameshows }: { refValue: string; ctx: OverlapContext; gameshows: Record<string, GameshowConfig> }) {
  const playerRegistry = useContext(PlayerRegistryContext);
  const prov = refProvenance(refValue, ctx, gameshows);
  if (!prov.playedIn.length && !prov.plannedIn.length) return null;
  const line = (kind: 'played' | 'planned', s: { id: string; name: string; overlapPlayers: string[] }) => {
    const shortNames = playerShortLabels(s.overlapPlayers, playerRegistry);
    return (
      <span key={`${kind}-${s.id}`} className={`planning-session${kind === 'planned' ? ' planned' : ''}`}>
        <span className="planning-session-label">{kind === 'played' ? 'Gespielt' : 'Eingeplant'} · {s.name}</span>
        {s.overlapPlayers.length > 0 && (
          <>: {s.overlapPlayers.map((p, pi) => (
            <span key={pi}>
              {playerRegistry.has(p)
                ? <button type="button" className="session-player matched is-link" onClick={() => openPlayer(p)} title={playerLabel(p, playerRegistry)}>{shortNames[pi]}</button>
                : <span className="session-player matched">{shortNames[pi]}</span>}
              {pi < s.overlapPlayers.length - 1 ? ', ' : ''}
            </span>
          ))}</>
        )}
      </span>
    );
  };
  return (
    <div className="planning-sessions">
      {prov.playedIn.map(s => line('played', s))}
      {prov.plannedIn.map(s => line('planned', s))}
    </div>
  );
}

/**
 * The effective scoring mode of one `gameOrder` entry. Single-instance files
 * store it under `''`; multi-instance files under the instance key.
 */
function scoringModeOf(game: GameFileSummary | undefined, instance: string): string | undefined {
  if (!game?.scoringModes) return undefined;
  return game.isSingleInstance ? game.scoringModes[''] : game.scoringModes[instance];
}

function PlanningOverview({ games, ctx, gameshows, addedRefs, onAdd, showBadges }: PlanningProps) {
  const playerRegistry = useContext(PlayerRegistryContext);
  const [search, setSearch] = useState('');

  const rows = useMemo(() => {
    const result: Array<{
      ref: string; title: string; instance: string | null; type: GameType; overlap: Overlap;
    }> = [];
    for (const g of games) {
      if (g.disabled) continue; // whole game disabled — never a planning candidate
      if (g.isSingleInstance) {
        result.push({ ref: g.fileName, title: g.title, instance: null, type: g.type, overlap: classifyOverlap(g.fileName, ctx) });
      } else {
        // The archive instance is never a real planning candidate here, even in the
        // fallback case where the server exposes it as the only selectable instance
        // (that fallback is for the manual add-game picker, not the Planung overview).
        // Disabled instances are skipped too (specs/game-disable.md).
        const disabledInst = g.disabledInstances ?? [];
        for (const inst of g.instances.filter(i => i !== 'template' && i.toLowerCase() !== 'archive' && !disabledInst.includes(i))) {
          const ref = `${g.fileName}/${inst}`;
          result.push({ ref, title: g.title, instance: inst, type: g.type, overlap: classifyOverlap(ref, ctx) });
        }
      }
    }
    result.sort((a, b) => {
      const d = OVERLAP_ORDER[a.overlap] - OVERLAP_ORDER[b.overlap];
      return d !== 0 ? d : a.title.localeCompare(b.title);
    });
    return result;
  }, [games, ctx]);

  const q = search.toLowerCase();
  const filtered = rows.filter(r =>
    !q ||
    r.title.toLowerCase().includes(q) ||
    (r.instance ?? '').toLowerCase().includes(q) ||
    gameTypeMatchesQuery(r.type, q)
  );

  return (
    <div className="planning-overview">
      <input
        className="be-input"
        placeholder="Suchen…"
        value={search}
        onChange={e => setSearch(e.target.value)}
        autoFocus={!isTouchDevice()}
        style={{ marginBottom: 8 }}
      />
      {filtered.length === 0 ? (
        <div className="be-empty">Keine Spiele gefunden</div>
      ) : (
        <div className="planning-list">
          {filtered.map(row => {
            const badge = OVERLAP_BADGE[row.overlap];
            const isAdded = addedRefs.has(row.ref);
            return (
              <div key={row.ref} className={`planning-row${isAdded ? ' added' : ''}`}>
                <div className="planning-row-main">
                  {showBadges && <span className={`overlap-badge ${badge.className}`} title={overlapTitle(row.overlap, row.ref, ctx, badge.title, playerRegistry)}>{badge.label}</span>}
                  <span className="planning-title">{row.title}</span>
                  {row.instance && <span className="planning-instance">{row.instance}</span>}
                  <button
                    className="be-icon-btn planning-add-btn"
                    onClick={() => onAdd(row.ref)}
                    disabled={isAdded}
                    title={isAdded ? 'Bereits hinzugefügt' : `${row.ref} hinzufügen`}
                  >+</button>
                </div>
                {showBadges && <ProvenanceList refValue={row.ref} ctx={ctx} gameshows={gameshows} />}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface Props {
  id: string;
  gameshow: GameshowConfig;
  allGameshows: Record<string, GameshowConfig>;
  /** The global player registry (`AppConfig.players`). */
  registry: Player[];
  /** Create a registry player and add them to this gameshow. Returns a German error, or null. */
  onCreatePlayer: (firstName: string, lastName: string, nickname: string) => string | null;
  /** Deleted players (the local bin), for the combobox. See specs/players.md ("Player bin"). */
  binnedPlayers?: Player[];
  /** Restore a binned player into the registry and add them to this gameshow. */
  onRestorePlayer?: (player: Player) => void;
  /** The player combobox got the focus: time to refresh the bin. */
  onPlayersFocus?: () => void;
  /** Global `AppConfig.showTitle` — shown as the placeholder this gameshow inherits. */
  globalShowTitle?: string;
  /** Id of the active gameshow — the "now" divider for played vs. upcoming. */
  activeGameshow: string;
  isActive: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onSetActive: () => void;
  onChange: (updated: GameshowConfig) => void;
  onRename: (newName: string) => void;
  onDelete: () => void;
}

export default function GameshowEditor({ id, gameshow, allGameshows, registry, onCreatePlayer, binnedPlayers, onRestorePlayer, onPlayersFocus, globalShowTitle, activeGameshow, isActive, expanded, onToggleExpand, onSetActive, onChange, onRename, onDelete }: Props) {
  const confirmDialog = useConfirm();
  const [availableGames, setAvailableGames] = useState<GameFileSummary[]>([]);
  const [pickGame, setPickGame] = useState('');
  const [pickInstance, setPickInstance] = useState('');
  const [showPlanning, setShowPlanning] = useState(false);
  // Inline name editing — click the name to rename in place (like DAM filenames).
  const [editingName, setEditingName] = useState(false);
  const [editName, setEditName] = useState('');
  const drag = useDragReorder(gameshow.gameOrder, order => onChange({ ...gameshow, gameOrder: order }));

  useEffect(() => {
    fetchGames().then(setAvailableGames).catch(() => {});
  }, []);

  const registryById = useMemo(() => playerById(registry), [registry]);

  const pickedGameData = availableGames.find(g => g.fileName === pickGame);
  const pickIsSingle = pickedGameData?.isSingleInstance ?? false;
  const currentPlayers = useMemo(() => gameshow.players ?? [], [gameshow.players]);
  // Timeline split (played / upcoming-earlier gameshows) for overlap classification.
  const overlapCtx = useMemo(
    () => buildOverlapContext(allGameshows, id, currentPlayers, activeGameshow),
    [allGameshows, id, currentPlayers, activeGameshow],
  );
  // A gameshow that already happened (before the active one). Its overlap badges
  // are planning aids that no longer apply, so they are hidden.
  const isPlayedShow = useMemo(() => {
    const ids = Object.keys(allGameshows);
    const ci = ids.indexOf(id);
    const ai = ids.indexOf(activeGameshow);
    return ai >= 0 && ci >= 0 && ci < ai;
  }, [allGameshows, id, activeGameshow]);
  const badgeCtx = isPlayedShow ? undefined : overlapCtx;

  // Which gameOrder entries can't be scored at this gameshow's team count. They
  // still play — the server serves them `pointSystemEnabled: false` — so this
  // only drives the warnings. See specs/team-count.md.
  const teamCount = normalizeTeamCount(gameshow.teamCount ?? DEFAULT_TEAM_COUNT);
  const unscorableRefs = useMemo(() => {
    const refs = new Set<string>();
    // At 0 teams nothing scores anyway, so there is nothing to warn about.
    if (teamCount === 0) return refs;
    for (const ref of gameshow.gameOrder) {
      const slash = ref.indexOf('/');
      const name = slash >= 0 ? ref.slice(0, slash) : ref;
      const inst = slash >= 0 ? ref.slice(slash + 1) : '';
      const data = availableGames.find(g => g.fileName === name);
      if (!data) continue; // a broken reference is a different problem
      if (!gameSupportsTeamCount(data.type, teamCount, scoringModeOf(data, inst))) refs.add(ref);
    }
    return refs;
  }, [gameshow.gameOrder, availableGames, teamCount]);

  // In `per-correct-answer`, games without a correct-answer tally keep their own
  // scoring instead. They still play and still score, so this is a hint, not a
  // conflict — EXCEPT when `unscorableRefs` already claims the ref: a game that
  // doesn't score at all at this team count has nothing to say about "keeping its
  // own scoring", and showing both badges reads as a contradiction ("doesn't
  // score" next to "scores its own way"). `unscorableRefs` wins. See
  // specs/point-system.md.
  const pointMode = normalizePointMode(gameshow.pointMode);
  const ownScoringRefs = useMemo(() => {
    const refs = new Set<string>();
    if (teamCount === 0 || pointMode !== 'per-correct-answer') return refs;
    for (const ref of gameshow.gameOrder) {
      if (unscorableRefs.has(ref)) continue;
      const slash = ref.indexOf('/');
      const name = slash >= 0 ? ref.slice(0, slash) : ref;
      const data = availableGames.find(g => g.fileName === name);
      if (data && !gameUsesCorrectAnswerTally(data.type)) refs.add(ref);
    }
    return refs;
  }, [gameshow.gameOrder, availableGames, teamCount, pointMode, unscorableRefs]);

  const addedRefs = useMemo(() => new Set(gameshow.gameOrder), [gameshow.gameOrder]);
  const pickerGames = useMemo(() => availableGames.filter(g => {
    if (g.disabled) return false; // whole game disabled — never offered (specs/game-disable.md)
    if (g.isSingleInstance) return !addedRefs.has(g.fileName);
    const instances = enabledInstances(g);
    if (instances.length === 0) return false;
    return !instances.some(inst => addedRefs.has(`${g.fileName}/${inst}`));
  }), [availableGames, addedRefs]);

  // Total questions across every game referenced in this gameshow's order.
  const totalQuestions = useMemo(() => {
    return gameshow.gameOrder.reduce((sum, ref) => {
      const slashIdx = ref.indexOf('/');
      const gameName = slashIdx >= 0 ? ref.slice(0, slashIdx) : ref;
      const instance = slashIdx >= 0 ? ref.slice(slashIdx + 1) : '';
      const data = availableGames.find(g => g.fileName === gameName);
      if (!data) return sum;
      const count = data.isSingleInstance
        ? (data.questionCount ?? 0)
        : (data.questionCounts?.[instance] ?? 0);
      return sum + count;
    }, 0);
  }, [gameshow.gameOrder, availableGames]);

  const addGame = (ref?: string) => {
    if (ref) {
      onChange({ ...gameshow, gameOrder: [...gameshow.gameOrder, ref] });
      return;
    }
    if (!pickGame) return;
    if (!pickIsSingle && !pickInstance) return;
    const newRef = pickIsSingle ? pickGame : `${pickGame}/${pickInstance}`;
    onChange({ ...gameshow, gameOrder: [...gameshow.gameOrder, newRef] });
    setPickGame('');
    setPickInstance('');
  };

  const updateEntry = (i: number, newGame: string, newInstance: string) => {
    const gameData = availableGames.find(g => g.fileName === newGame);
    const isSingle = gameData?.isSingleInstance ?? false;
    const ref = !newGame ? '' : isSingle ? newGame : newInstance ? `${newGame}/${newInstance}` : newGame;
    const order = [...gameshow.gameOrder];
    order[i] = ref;
    onChange({ ...gameshow, gameOrder: order });
  };

  return (
    <PlayerRegistryContext.Provider value={registryById}>
    <div className="backend-card" id={`gs-card-${id}`}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: expanded ? 6 : 0 }}>
        <button
          className="be-icon-btn gs-collapse-toggle"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          aria-label={expanded ? 'Gameshow einklappen' : 'Gameshow ausklappen'}
          title={expanded ? 'Einklappen' : 'Ausklappen'}
          style={{ flexShrink: 0 }}
        >
          <span className={`gs-collapse-chevron${expanded ? ' open' : ''}`}>▶</span>
        </button>
        {editingName ? (
          <input
            className="be-input"
            style={{ flex: 1, minWidth: 140, fontSize: 'var(--admin-sz-14, 14px)', fontWeight: 600 }}
            value={editName}
            autoFocus
            onChange={e => setEditName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') { e.preventDefault(); setEditingName(false); }
            }}
            onBlur={() => {
              setEditingName(false);
              onRename(editName);
              // Committing re-renders the gameshow list synchronously, mid-click. The
              // reflow relocates the selection anchor the browser set on the click-out's
              // mousedown, so mouseup drags a stray text selection across the page. Drop
              // it next frame (after mouseup, before paint) so it never becomes visible.
              requestAnimationFrame(() => window.getSelection()?.removeAllRanges());
            }}
            placeholder="Gameshow-Name"
          />
        ) : (
          <span
            className="gs-name-text"
            style={{ flex: 1, minWidth: 140, fontSize: 'var(--admin-sz-14, 14px)', fontWeight: 600 }}
            title="Klicken zum Umbenennen"
            onClick={() => { setEditName(gameshow.name); setEditingName(true); }}
          >{gameshow.name}</span>
        )}
        {!expanded && (
          <span style={{ fontSize: 'var(--admin-sz-11, 11px)', color: 'rgba(var(--text-rgb), max(0.35, var(--text-fade-floor, 0)))', flexShrink: 0, whiteSpace: 'nowrap' }}>
            {gameshow.gameOrder.length} Spiel{gameshow.gameOrder.length !== 1 ? 'e' : ''}
            {' · '}{totalQuestions} Frage{totalQuestions !== 1 ? 'n' : ''}
          </span>
        )}
        {isActive ? (
          <span className="gs-active-badge">✓ Aktiv</span>
        ) : (
          <button className="be-icon-btn" onClick={onSetActive}>Als aktiv setzen</button>
        )}
        <button className="be-delete-btn" onClick={onDelete} title="Gameshow löschen">🗑</button>
      </div>

      {expanded && (
      <>
      <div style={{ fontSize: 'var(--admin-sz-11, 11px)', color: 'rgba(var(--text-rgb), max(0.35, var(--text-fade-floor, 0)))', marginBottom: 8 }}>
        ID: <code style={{ color: 'rgba(var(--text-rgb), max(0.55, var(--text-fade-floor, 0)))' }}>{id}</code>
        &nbsp;·&nbsp; {gameshow.gameOrder.length} Spiel{gameshow.gameOrder.length !== 1 ? 'e' : ''}
        &nbsp;·&nbsp; {totalQuestions} Frage{totalQuestions !== 1 ? 'n' : ''}
      </div>

      {/* Show title override — blank inherits the global title from the Konfiguration
          tab (shown as the placeholder). See specs/show-title.md. */}
      <div className="gs-players-row">
        <label className="gs-players-label" htmlFor={`show-title-${id}`}>Titel</label>
        <input
          id={`show-title-${id}`}
          className="be-input gs-show-title"
          value={gameshow.showTitle ?? ''}
          placeholder={globalShowTitle?.trim() || DEFAULT_SHOW_TITLE}
          onChange={e => {
            const next = e.target.value;
            // Empty is stored as absent, so untouched gameshows keep a clean
            // config.json — exactly like teamCount and pointMode.
            onChange({ ...gameshow, showTitle: next === '' ? undefined : next });
          }}
          title="Überschrift auf der Startseite, wenn diese Gameshow aktiv ist. Leer = globaler Titel aus dem Tab „Konfiguration“."
        />
      </div>

      {/* Team count, point mode, and the roster group — one row, wraps as needed */}
      <div className="gs-players-row">
        <label className="gs-players-label" htmlFor={`teams-${id}`}>Teams</label>
        <select
          id={`teams-${id}`}
          className="be-select gs-team-count"
          value={gameshow.teamCount ?? DEFAULT_TEAM_COUNT}
          onChange={e => {
            const next = Number(e.target.value);
            // 2 is the default — store it as absent so untouched gameshows keep
            // a clean config.json, exactly like scoringMode's "Standard".
            onChange({ ...gameshow, teamCount: next === DEFAULT_TEAM_COUNT ? undefined : next as 0 | 1 | 3 | 4 });
          }}
          title="Mit wie vielen Teams diese Gameshow gespielt wird. 0 = ohne Wertung, 1 = Publikum gegen die Show (Punkte, aber keine Teameinteilung)."
        >
          <option value={0}>0 – ohne Wertung</option>
          <option value={1}>1 – Publikum gegen die Show</option>
          <option value={2}>2 Teams</option>
          <option value={3}>3 Teams</option>
          <option value={4}>4 Teams</option>
        </select>
        <label className="gs-players-label" htmlFor={`point-mode-${id}`}>Punkte</label>
        <select
          id={`point-mode-${id}`}
          className="be-select gs-point-mode"
          value={pointMode}
          onChange={e => {
            const next = normalizePointMode(e.target.value);
            // The default is stored as absent, so untouched gameshows keep a clean
            // config.json — exactly like teamCount and scoringMode.
            onChange({ ...gameshow, pointMode: next === DEFAULT_POINT_MODE ? undefined : next as PointMode });
          }}
          title="Wie diese Gameshow Punkte vergibt."
        >
          {/* Short labels — the full mode names live in the tooltips. */}
          <option value="positional" title="Spiel 1 ist 1 Punkt wert, Spiel 2 zwei Punkte, usw.">Nach Reihenfolge</option>
          <option value="flat" title="Jedes Spiel ist genau 1 Punkt wert, unabhängig von seiner Position.">Jedes Spiel 1 Punkt</option>
          <option value="per-correct-answer" title="Jedes Team bekommt einen Punkt pro richtiger Antwort — gezählt über die Richtig-Zähler des Gamemasters.">Pro richtige Antwort</option>
        </select>
        {/* Grouped so the roster wraps to its own line as a WHOLE when the row runs
            out of room, instead of the combobox getting squeezed until its input
            drops below the tags. See specs/point-system.md. */}
        <div className="gs-roster-group">
          <label className="gs-players-label">Spieler</label>
          <PlayersCombobox
            selected={currentPlayers}
            registry={registry}
            onChange={players => onChange({ ...gameshow, players })}
            onCreate={onCreatePlayer}
            onPlayerClick={openPlayer}
            binned={binnedPlayers}
            onRestore={onRestorePlayer}
            onFocusInput={onPlayersFocus}
          />
          <button
            className={`be-icon-btn ${showPlanning ? 'active' : ''}`}
            onClick={() => setShowPlanning(v => !v)}
            title="Spielplanung"
            style={{ flexShrink: 0 }}
          >
            {showPlanning ? '▲ Planung' : '▼ Planung'}
          </button>
        </div>
      </div>

      {/* Planning overview */}
      {showPlanning && (
        <PlanningOverview
          games={availableGames}
          ctx={overlapCtx}
          gameshows={allGameshows}
          addedRefs={addedRefs}
          onAdd={ref => addGame(ref)}
          showBadges={!isPlayedShow}
        />
      )}

      {/* Game order list */}
      {unscorableRefs.size > 0 && (
        <div className="be-conflict-banner" role="status" style={{ marginBottom: 10 }}>
          <span className="be-conflict-banner-icon" aria-hidden="true">⚠</span>
          <span className="be-conflict-banner-text">
            {unscorableRefs.size === 1 ? '1 Spiel passt' : `${unscorableRefs.size} Spiele passen`} nicht zu{' '}
            {teamCount} {teamCount === 1 ? 'Team' : 'Teams'} und {unscorableRefs.size === 1 ? 'wird' : 'werden'}{' '}
            ohne Wertung gespielt.
          </span>
        </div>
      )}

      {ownScoringRefs.size > 0 && (
        <div className="be-conflict-banner" role="status" style={{ marginBottom: 10 }}>
          <span className="be-conflict-banner-icon" aria-hidden="true">⚠</span>
          <span className="be-conflict-banner-text">
            {ownScoringRefs.size === 1 ? '1 Spiel zählt' : `${ownScoringRefs.size} Spiele zählen`} keine richtigen
            Antworten mit und {ownScoringRefs.size === 1 ? 'vergibt' : 'vergeben'} weiterhin Punkte nach eigener Logik.
          </span>
        </div>
      )}

      {gameshow.gameOrder.length === 0 ? (
        <div className="be-empty" style={{ padding: '12px 0' }}>Keine Spiele — füge unten welche hinzu</div>
      ) : (
        gameshow.gameOrder.map((ref, i) => {
          const slashIdx = ref.indexOf('/');
          const gameName = slashIdx >= 0 ? ref.slice(0, slashIdx) : ref;
          const instance = slashIdx >= 0 ? ref.slice(slashIdx + 1) : '';
          const gameData = availableGames.find(g => g.fileName === gameName);
          const isSingle = gameData?.isSingleInstance ?? false;

          const overlap = classifyOverlap(ref, overlapCtx);
          const badge = (!isPlayedShow && (overlap === 'fresh' || currentPlayers.length > 0)) ? OVERLAP_BADGE[overlap] : null;
          // This ref points at a disabled game/instance but is kept because it's already
          // in this gameshow. Mark it so the operator can see it's disabled. See
          // specs/game-disable.md.
          const isRefDisabled = !!gameData && (gameData.disabled === true || (!isSingle && (gameData.disabledInstances ?? []).includes(instance)));
          // This game's mechanic can't be scored at the configured team count, so
          // it will play without scoring. It still runs — this is a heads-up, not
          // an error. See specs/team-count.md.
          const isUnscorable = unscorableRefs.has(ref);
          const isOwnScoring = ownScoringRefs.has(ref);

          return (
            <div
              key={i}
              className={`be-list-row ${drag.overIdx === i ? 'be-dragging' : ''}`}
              draggable
              onDragStart={drag.onDragStart(i)}
              onDragOver={drag.onDragOver(i)}
              onDragEnd={drag.onDragEnd}
            >
              <span className="drag-handle">⠿</span>
              <span style={{ color: 'rgba(var(--text-rgb), max(0.3, var(--text-fade-floor, 0)))', fontSize: 'var(--admin-sz-11, 11px)', minWidth: 22, flexShrink: 0 }}>{i + 1}.</span>
              {!isPlayedShow && (
                <span
                  className={`overlap-badge ${badge?.className ?? ''}`}
                  style={{ flexShrink: 0, visibility: badge ? 'visible' : 'hidden' }}
                  title={badge ? overlapTitle(overlap, ref, overlapCtx, badge.title, registryById) : undefined}
                >
                  {badge?.label ?? 'Ungespielt'}
                </span>
              )}
              <GameCombobox
                games={availableGames.filter(g => !g.disabled || g.fileName === gameName)}
                value={gameName}
                onChange={newGame => {
                  if (newGame === gameName) { updateEntry(i, newGame, instance); return; }
                  const newData = availableGames.find(g => g.fileName === newGame);
                  updateEntry(i, newGame, newData ? rowInstanceFor(newData, instance) : '');
                }}
                linkInstance={g => g.fileName === gameName && instance
                  ? instance
                  : rowInstanceFor(g, instance) || enabledInstances(g)[0]}
                ctx={badgeCtx}
              />
              {gameName && !isSingle && (
                <InstanceCombobox
                  instances={(gameData?.instances ?? []).filter(k => k !== 'template' && (!(gameData?.disabledInstances ?? []).includes(k) || k === instance))}
                  value={instance}
                  onChange={inst => updateEntry(i, gameName, inst)}
                  gameData={gameData}
                  ctx={badgeCtx}
                />
              )}
              {isUnscorable && (
                <span
                  title={`"${gameData?.title ?? gameName}" unterstützt ${teamCountSupportLabel(gameData!.type, scoringModeOf(gameData, instance))} — bei ${teamCount} Teams wird diese Runde ohne Wertung gespielt.`}
                  style={{
                    flexShrink: 0,
                    fontSize: 'var(--admin-sz-11, 11px)',
                    padding: '2px 7px',
                    borderRadius: 6,
                    whiteSpace: 'nowrap',
                    background: 'rgba(var(--warning-rgb), 0.14)',
                    color: 'var(--warning)',
                    border: '1px solid rgba(var(--warning-rgb), 0.45)',
                  }}
                >Ohne Wertung</span>
              )}
              {isOwnScoring && (
                <span
                  title={`"${gameData?.title ?? gameName}" führt keine Richtig-Zähler und vergibt seine Punkte selbst — der Modus "1 Punkt pro richtiger Antwort" greift hier nicht.`}
                  style={{
                    flexShrink: 0,
                    fontSize: 'var(--admin-sz-11, 11px)',
                    padding: '2px 7px',
                    borderRadius: 6,
                    whiteSpace: 'nowrap',
                    background: 'rgba(var(--warning-rgb), 0.14)',
                    color: 'var(--warning)',
                    border: '1px solid rgba(var(--warning-rgb), 0.45)',
                  }}
                >Eigene Wertung</span>
              )}
              {isRefDisabled && (
                <span
                  title="Dieses Spiel ist deaktiviert, wird aber in dieser Gameshow weiter verwendet."
                  style={{
                    flexShrink: 0,
                    fontSize: 'var(--admin-sz-11, 11px)',
                    padding: '2px 7px',
                    borderRadius: 6,
                    whiteSpace: 'nowrap',
                    background: 'rgba(var(--text-rgb), 0.08)',
                    color: 'rgba(var(--text-rgb), max(0.5, var(--text-fade-floor, 0)))',
                    border: '1px solid rgba(var(--text-rgb), 0.15)',
                  }}
                >Deaktiviert</span>
              )}
              {/* Opens this row's game on the row's instance; with none picked yet,
                  the first enabled one. A spacer keeps the trash column aligned. */}
              {gameName && gameData ? (() => {
                const linkInst = isSingle ? undefined : (instance || enabledInstances(gameData)[0]);
                const title = `„${gameData.title}${linkInst ? ` (${linkInst})` : ''}“ im Editor öffnen`;
                return (
                  <a className="gs-row-open" href={`#${gameEditorHash(gameName, linkInst)}`} title={title} aria-label={title}>↗</a>
                );
              })() : <span className="gs-row-open-spacer" aria-hidden="true" />}
              <button
                className="be-delete-btn"
                onClick={async () => { if (await confirmDialog({ title: 'Spiel aus der Liste entfernen?', confirmLabel: 'Entfernen' })) onChange({ ...gameshow, gameOrder: gameshow.gameOrder.filter((_, idx) => idx !== i) }); }}
                title="Entfernen"
              >🗑</button>
            </div>
          );
        })
      )}

      {/* Add new game */}
      <div className="gs-picker-row">
        <GameCombobox
          games={pickerGames}
          value={pickGame}
          onChange={game => {
            const data = availableGames.find(g => g.fileName === game);
            const instances = data ? enabledInstances(data) : [];
            const ref = data?.isSingleInstance ? game : `${game}/${instances[0] ?? ''}`;
            onChange({ ...gameshow, gameOrder: [...gameshow.gameOrder, ref] });
            setPickGame('');
            setPickInstance('');
          }}
          placeholder="Spiel hinzufügen..."
          ctx={badgeCtx}
          linkInstance={g => enabledInstances(g)[0]}
        />
      </div>

      <JokersSelector
        enabled={gameshow.enabledJokers ?? []}
        onChange={enabledJokers => onChange({ ...gameshow, enabledJokers })}
      />
      </>
      )}

    </div>
    </PlayerRegistryContext.Provider>
  );
}

// ── Verfügbare Joker ──────────────────────────────────────────────────────────

interface JokersSelectorProps {
  enabled: string[];
  onChange: (ids: string[]) => void;
}

function JokersSelector({ enabled, onChange }: JokersSelectorProps) {
  const { adminTheme } = useTheme();
  const [expanded, setExpanded] = useState(false);

  const toggle = (id: string) => {
    if (enabled.includes(id)) {
      onChange(enabled.filter(e => e !== id));
    } else {
      onChange([...enabled, id]);
    }
  };

  return (
    <div className="gs-jokers">
      <button
        type="button"
        className="gs-jokers-header"
        aria-expanded={expanded}
        onClick={() => setExpanded(v => !v)}
      >
        <span className={`gs-jokers-chevron${expanded ? ' open' : ''}`} aria-hidden="true">▸</span>
        <span>Verfügbare Joker</span>
        <span className="gs-jokers-count">{enabled.length}/{JOKER_CATALOG.length}</span>
      </button>
      {expanded && (
        <div className="gs-jokers-list">
          {JOKER_CATALOG.map(joker => {
            const active = enabled.includes(joker.id);
            return (
              <button
                key={joker.id}
                type="button"
                role="switch"
                aria-checked={active}
                className={`gs-joker-card${active ? ' active' : ''}`}
                onClick={() => toggle(joker.id)}
                title={joker.description}
              >
                <span className="gs-joker-card-icon" aria-hidden="true">
                  <JokerIcon id={joker.id} theme={adminTheme} size={28} />
                </span>
                <span className="gs-joker-card-text">
                  <span className="gs-joker-card-name">{joker.name}</span>
                  <span className="gs-joker-card-desc">{joker.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
