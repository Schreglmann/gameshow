import { useState, useEffect, useRef, useCallback, type FormEvent } from 'react';
import SuggestInput from './SuggestInput';
import { useGamemasterAnswer, useGamemasterControls, useSendGamemasterCommand, requestShowReemit } from '@/hooks/useGamemasterSync';
import { useGameContext } from '@/context/GameContext';
import { getJoker } from '@/data/jokers';
import JokerIcon from '@/components/common/JokerIcon';
import type { JokerTeam } from '@/types/jokers';
import type { GamemasterAnswerData, GamemasterControl, GamemasterButtonDef, GamemasterGroupRename, GamemasterInputDef } from '@/types/game';
import { PHASE_SCREEN_LABELS } from '@/types/game';
import { toMediaSrc } from '@/utils/assetUrl';
import CorrectAnswersTracker from '@/components/common/CorrectAnswersTracker';
import QuestionScorePanel from '@/components/common/QuestionScorePanel';
import ScoreHistoryPanel from '@/components/common/ScoreHistoryPanel';
import { NO_QUESTION_KEY } from '@/types/game';
import { teamName, hasNamedTeams } from '@/utils/teamNames';
import { teamDisplayOrder } from '@/utils/teamOrder';
import { teamJokersUsed, teamKeys, trailingTeams } from '@/utils/teams';
import '@/styles/gamemaster.css';
import FilmStripeBar from './FilmStripeBar';
import FilmFramePreview from './FilmFramePreview';
import TeamDot from './TeamDot';
import GmButtonMenu from './GmButtonMenu';

/** Neutral stand-in for a masked answer text — never derived from the answer, so its
 *  length gives nothing away. */
const ANSWER_MASK = '•••••';

interface GamemasterViewProps {
  showAnswerImages?: boolean;
  /** When true, suppress every answer-bearing element (answer, answer image, extra
   *  info, next-question preview) so the host can show the GM screen to the players.
   *  See specs/gamemaster-hide-answers.md. */
  hideAnswers?: boolean;
  /** Raised while a control's popover (a button `menu`) is open, so the
   *  /gamemaster screen's document-level click/key handlers don't advance the
   *  show behind it. See specs/team-management.md ("GM button menu"). */
  onOverlayActiveChange?: (active: boolean) => void;
}

/**
 * Shared gamemaster view: answer card + controls panel.
 * Used by both /gamemaster (full-screen) and /admin#answers (embedded).
 */
export default function GamemasterView({ showAnswerImages = false, hideAnswers = false, onOverlayActiveChange }: GamemasterViewProps = {}) {
  const data = useGamemasterAnswer();
  const controlsData = useGamemasterControls();
  const sendCommand = useSendGamemasterCommand();

  const controls = controlsData?.controls ?? [];

  // Desync guard: the answer card mirrors the `gamemaster-answer` channel and
  // the controls/tracker mirror the `gamemaster-controls` channel — two
  // independently-cached streams. If the answer shows a non-game screen label
  // (e.g. "Startseite") while the controls say we're mid-game, the two have
  // drifted apart (a stale emit from a lingering start-page surface, a
  // connect-timing window, etc.). Surface it and offer a one-click resync that
  // asks the active show to re-broadcast its truth. See specs/cross-device-gamemaster.md.
  const phase = controlsData?.phase;
  const screenLabel = data?.screenLabel;
  const desynced = phase != null && !!screenLabel && screenLabel !== PHASE_SCREEN_LABELS[phase];

  // "Letzte Wertungen" is only useful in two moments: on a game's title screen
  // (reviewing/correcting between games) and DURING a game whose scoring changes
  // points live (bet-quiz / quizjagd / final-quiz / wer-kennt-mehr — these set
  // `hideCorrectTracker`, the same "points already reflected inline" signal).
  // For every other game it's clutter mid-play, so it stays hidden until the
  // next title screen. See specs/gamemaster-cockpit.md.
  const pointsChangingGame = controlsData?.hideCorrectTracker === true;
  const showScoreHistory = phase === 'landing' || (phase === 'game' && pointsChangingGame);

  // Per-question breakdown. Only meaningful while a game is actually being played:
  // on a landing screen `gameIndex` is already the NEXT game, so the panel would
  // show empty rows for a game nobody has played yet. Between-games review is what
  // "Letzte Wertungen" is for. See specs/gamemaster-question-scores.md.
  // ...and only when the show is actually keeping score. With no scoring — 0
  // teams, or a game whose type the team count cannot score — every row could
  // only ever read "keine Wertung", so the panel promises a breakdown that will
  // never arrive. The flag comes from the show because `pointSystemEnabled` is
  // resolved PER GAME by `GET /api/game/:index`; the GM never fetches that.
  // See specs/team-count.md and specs/gamemaster-question-scores.md.
  const showQuestionScores =
    controlsData?.pointsDisabled !== true
    && (phase === 'game' || phase === 'points') && typeof controlsData?.gameIndex === 'number';
  // The question the show says is live. Undefined on the example question and on
  // every non-game screen — deliberately NOT `questionNumber`, whose 0 is
  // ambiguous between "Beispiel" and "nothing known".
  const scoringQuestion = data?.scoringQuestion;
  const tallyQuestionKey =
    typeof scoringQuestion === 'number' ? String(scoringQuestion) : NO_QUESTION_KEY;

  return (
    <div className="gamemaster-content">
      {desynced && (
        <div className="gm-desync-banner" role="alert">
          <div className="gm-desync-text">
            <strong className="gm-desync-title">Anzeige möglicherweise veraltet</strong>
            <span className="gm-desync-detail">
              Die angezeigte Antwort passt nicht zur aktuellen Spielphase. Synchronisiere neu, um die aktuelle Antwort zu laden.
            </span>
          </div>
          <button
            type="button"
            className="gm-btn gm-btn--primary gm-desync-btn"
            onClick={requestShowReemit}
          >
            Jetzt synchronisieren
          </button>
        </div>
      )}
      <div className="gamemaster-card">
        {data?.screenLabel ? (
          <>
            <div className="gamemaster-title">{data.gameTitle}</div>
            <div className="gamemaster-screen-label">{data.screenLabel}</div>
          </>
        ) : data ? (
          <>
            <div className="gamemaster-meta">
              {data.questionNumber === 0 ? 'Beispiel' : `Frage ${data.questionNumber} / ${data.totalQuestions}`}
            </div>
            <div className="gamemaster-title">{data.gameTitle}</div>
            {data.question && <div className="gamemaster-question">{data.question}</div>}
            {data.questionImage && showAnswerImages && (
              <GmPreviewImage
                className="gamemaster-question-image"
                src={data.questionImage}
                alt="Aktuelles Bild"
              />
            )}
            {data.filmStripe && (
              <GmFilmStripe
                stripe={data.filmStripe}
                revealed={Boolean(controlsData?.answerRevealed)}
                onPreview={index => sendCommand('film-stripe-preview', index === null ? '' : String(index))}
              />
            )}
            {data.answerList ? (
              // The rank rows double as the host's reveal control, so they stay
              // rendered and clickable while answers are hidden — only their text
              // is masked. See specs/gamemaster-hide-answers.md.
              <ul className="gamemaster-answer-list">
                {data.answerList.map(item => (
                  <li key={item.rank}>
                    <button
                      type="button"
                      className={`gamemaster-answer-item${item.revealed ? ' revealed' : ' pending'}`}
                      onClick={() => sendCommand(`rank-${item.rank}`)}
                      title="In Frontend bis hierher aufdecken"
                    >
                      <span className="gamemaster-answer-rank">{item.rank}</span>
                      <span className={`gamemaster-answer-text${hideAnswers ? ' gamemaster-answer-text--masked' : ''}`}>
                        {hideAnswers ? ANSWER_MASK : item.text}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : hideAnswers ? (
              <div className="gamemaster-answer gamemaster-answer--hidden">Antworten versteckt</div>
            ) : (
              <div className="gamemaster-answer">{data.answer}</div>
            )}
            {data.hintList && data.hintList.length > 0 && (
              // Hints, not answers: the revealed rows are already on the projector,
              // so they stay legible while answers are hidden — only the pending
              // ones (clues the host has not introduced yet) are masked. The rows
              // are reveal controls only when the game listens for `hint-<n>`.
              <div className="gamemaster-hints">
                <div className="gamemaster-hints-label">Hinweise</div>
                <ul className="gamemaster-answer-list">
                  {data.hintList.map(item => {
                    const stateClass = item.revealed ? ' revealed' : ' pending';
                    const text = (
                      <>
                        <span className="gamemaster-answer-rank">{item.rank}</span>
                        <span className={`gamemaster-answer-text${hideAnswers && !item.revealed ? ' gamemaster-answer-text--masked' : ''}`}>
                          {hideAnswers && !item.revealed ? ANSWER_MASK : item.text}
                        </span>
                      </>
                    );
                    return (
                      <li key={item.rank}>
                        {data.hintListClickable ? (
                          <button
                            type="button"
                            className={`gamemaster-answer-item${stateClass}`}
                            onClick={() => sendCommand(`hint-${item.rank}`)}
                            title="In Frontend bis hierher aufdecken"
                          >
                            {text}
                          </button>
                        ) : (
                          <div className={`gamemaster-answer-item gamemaster-answer-item--static${stateClass}`}>
                            {text}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {data.answerImage && showAnswerImages && !hideAnswers && (
              <img
                className="gamemaster-image"
                src={data.answerImage}
                alt="Antwort"
              />
            )}
            {/* Extra info is answer content in its own right: simple-quiz / bet-quiz put the
                full answerList here and q1 the false statement — so it goes when answers are
                hidden, together with its harmless parts ("Kategorie: …", "Platz 2/5"). */}
            {data.extraInfo && !hideAnswers && (
              <div className="gamemaster-extra">
                {data.extraInfo.split('\n').map((line, i) => (
                  <div key={i} className={line.includes(data.answer) ? 'gamemaster-extra-highlight' : undefined}>
                    {line}
                  </div>
                ))}
              </div>
            )}
            {/* Host-only note (spec: specs/gamemaster-info.md). Not answer-shaped, but the host
                may have the card turned towards the players, so it hides with the answer. */}
            {data.gmInfo && !hideAnswers && (
              <div className="gamemaster-gm-info">
                <div className="gamemaster-gm-info-label">Info für Gamemaster</div>
                <div className="gamemaster-gm-info-text">{data.gmInfo}</div>
              </div>
            )}
            {!hideAnswers && controlsData?.answerRevealed && data.nextAnswer && (
              <div className="gamemaster-next">
                <div className="gamemaster-next-label">Nächste Frage</div>
                {data.nextAnswer.question && (
                  <div className="gamemaster-next-question">{data.nextAnswer.question}</div>
                )}
                {data.nextAnswer.image && showAnswerImages && (
                  <GmPreviewImage
                    className="gamemaster-next-image"
                    src={data.nextAnswer.image}
                    alt="Nächstes Bild"
                  />
                )}
                <div className="gamemaster-next-answer">{data.nextAnswer.answer}</div>
              </div>
            )}
          </>
        ) : (
          <div className="gamemaster-waiting">
            <div className="gamemaster-waiting-icon">📝</div>
            <div className="gamemaster-waiting-title">Gamemaster-Ansicht</div>
            <div className="gamemaster-waiting-description">
              Hier wird während einer laufenden Gameshow die aktuelle Antwort angezeigt.
              Starte ein Spiel in einem anderen Tab — die Lösung erscheint dann automatisch hier.
            </div>
            <div className="gamemaster-waiting-description">
              Sobald die Steuerung entsperrt ist, funktionieren Pfeiltasten und Klicks wie im Frontend:
              Pfeil rechts / Leertaste / Klick blättert weiter, Pfeil links zurück.
            </div>
          </div>
        )}
      </div>

      {controls.length > 0 && (
        <div className="gamemaster-controls-panel">
          {controls.map(control => (
            <ControlRenderer
              key={control.id}
              control={control}
              onCommand={sendCommand}
              onOverlayActiveChange={onOverlayActiveChange}
            />
          ))}
        </div>
      )}

      {(controlsData?.phase === 'game' || controlsData?.phase === 'points')
        && typeof controlsData.gameIndex === 'number'
        && !controlsData.hideCorrectTracker && (
        <CorrectAnswersTracker
          gameIndex={controlsData.gameIndex}
          question={tallyQuestionKey}
          readOnly={desynced || controlsData.tallyReadOnly === true}
        />
      )}

      {showQuestionScores && typeof controlsData?.gameIndex === 'number' && (
        <QuestionScorePanel
          gameIndex={controlsData.gameIndex}
          currentQuestion={scoringQuestion ?? null}
          inlineScored={pointsChangingGame}
          readOnly={desynced || controlsData?.tallyReadOnly === true}
        />
      )}

      {data && <JokerControls />}

      {showScoreHistory && <ScoreHistoryPanel />}
    </div>
  );
}

// ── Preview image with loading indicator ──

/**
 * A gamemaster preview image (e.g. the random-frame current/next still) that shows a
 * spinner while a new source loads. When the GM re-rolls a frame, the `src` changes to a
 * not-yet-extracted URL; this keeps the previous frame dimmed and overlays a spinner so the
 * host gets immediate feedback that something is happening instead of a frozen-looking image.
 */
function GmPreviewImage({ src, className, alt }: { src: string; className: string; alt: string }) {
  const [loading, setLoading] = useState(true);
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = imgRef.current;
    // A frame the GM already previewed (e.g. the re-rolled next image becoming the
    // current image) is served from cache: the browser marks the <img> complete
    // synchronously and never fires onLoad for the new handler, leaving the spinner
    // stuck. Clear it up front in that case; otherwise show the spinner until onLoad.
    if (img && img.complete && img.naturalWidth > 0) {
      setLoading(false);
    } else {
      setLoading(true);
    }
  }, [src]);
  return (
    <div className="gamemaster-image-wrap">
      <img
        ref={imgRef}
        className={className}
        // Encoded at the DOM boundary — all three GM image sources
        // (questionImage, answerImage, nextAnswer.image) are raw config paths,
        // so a filename containing '#', '?' or '&' silently failed to load and
        // the gamemaster saw a blank preview for the answer they were about to
        // read out. `toMediaSrc` passes '/api/…' URLs through unchanged, so it
        // is safe to apply uniformly here.
        src={toMediaSrc(src) ?? src}
        alt={alt}
        onLoad={() => setLoading(false)}
        onError={() => setLoading(false)}
        style={{ opacity: loading ? 0.4 : 1, transition: 'opacity 0.2s ease' }}
      />
      {loading && (
        <div className="gamemaster-image-loading" role="status" aria-live="polite">
          <div className="video-loading-spinner" />
        </div>
      )}
    </div>
  );
}

/**
 * The current film's stripe on the GM card (`film-stripe` game). Once the answer is
 * revealed, hovering or clicking it — or tapping, holding or sliding a finger on it —
 * shows the frame in a popover here AND, through `film-stripe-preview`, large on the
 * show. Before the reveal it is only a picture: a frame would give the film away.
 * `data-gm-no-nav`: a click on it must not advance the show. See specs/games/film-stripe.md.
 */
function GmFilmStripe({ stripe, revealed, onPreview }: {
  stripe: NonNullable<GamemasterAnswerData['filmStripe']>;
  revealed: boolean;
  onPreview: (index: number | null) => void;
}) {
  return (
    <div className="gamemaster-film-stripe" data-gm-no-nav>
      <FilmStripeBar
        key={`${stripe.video}|${stripe.createdAt}|${revealed}`}
        colors={stripe.colors}
        className="film-stripe-bar--gm"
        previewWidth={stripe.thumbs?.width}
        previewAspect={stripe.thumbs ? stripe.thumbs.width / stripe.thumbs.height : undefined}
        renderPreview={revealed ? index => <FilmFramePreview path={stripe.video} stripe={stripe} index={index} /> : undefined}
        onHoverChange={revealed ? onPreview : undefined}
      />
      <div className="gamemaster-film-stripe-hint">
        {revealed
          ? 'Überfahren, anklicken oder antippen (zum Durchsuchen gedrückt halten und ziehen): zeigt das Bild auch im Frontend'
          : 'Bildvorschau nach der Auflösung'}
      </div>
    </div>
  );
}

// ── Joker controls ──

function JokerControls() {
  const { state, dispatch } = useGameContext();
  const controlsData = useGamemasterControls();
  const sendCommand = useSendGamemasterCommand();
  // Collapsed by default — the GM panel already has a lot going on; the joker
  // grid only needs to appear when the GM actually wants to flip state.
  const [collapsed, setCollapsed] = useState(true);
  // Joker confirmation: when a joker is turned ON, surface its manual-resolution
  // text so the GM doesn't have to remember each joker's effect. Pure client
  // render off JOKER_CATALOG; auto-clears. See specs/gamemaster-cockpit.md.
  const [lastUsed, setLastUsed] = useState<{ team: JokerTeam; jokerId: string } | null>(null);
  useEffect(() => {
    if (!lastUsed) return;
    const id = window.setTimeout(() => setLastUsed(null), 7000);
    return () => window.clearTimeout(id);
  }, [lastUsed]);

  const enabled = state.settings.enabledJokers ?? [];
  if (enabled.length === 0) return null;

  // Use the WS-broadcast gameIndex/totalGames so the last-game check works on
  // a gamemaster running on a different device (iPad) than the show — the
  // localStorage `currentGame` is per-device, but `controlsData` rides over
  // the WebSocket and reaches every connected gamemaster.
  const ci = controlsData?.gameIndex;
  const tg = controlsData?.totalGames;
  const isLastGame =
    typeof ci === 'number' && typeof tg === 'number' && ci === tg - 1;
  // Match the frontend's TeamJokers behaviour: hide the joker section entirely
  // in the last game unless the gameshow allows jokers there.
  if (isLastGame && state.settings.jokersInLastGame !== true) return null;

  // Comeback joker (Aufholjoker) gating: only a team strictly behind the leader
  // may arm it; on an all-way tie nobody may. Same helper the show's TeamJokers
  // uses, so the two surfaces can't drift. Read time — never stored.
  const activeTeams = teamKeys(state.settings.teamCount);
  // At 0-1 teams there is no team to name — the audience simply holds the
  // jokers. See specs/team-count.md.
  const named = hasNamedTeams(state.settings.teamCount);
  const canComeback = trailingTeams(state.teams, activeTeams);

  const toggle = (team: JokerTeam, jokerId: string, used: boolean) => {
    dispatch({ type: 'SET_JOKER_USED', payload: { team, jokerId, used } });
    sendCommand('use-joker', { team, jokerId, used: used ? 'true' : 'false' });
    if (jokerId === 'comeback') {
      dispatch(used
        ? { type: 'ARM_DOUBLE_NEXT_GAME', payload: { team } }
        : { type: 'CLEAR_DOUBLE_NEXT_GAME' });
    }
    setLastUsed(used ? { team, jokerId } : null);
  };

  const usedCount =
    state.teams.team1JokersUsed.length + state.teams.team2JokersUsed.length;
  const totalCount = enabled.length * 2;
  const lastUsedDef = lastUsed ? getJoker(lastUsed.jokerId) : undefined;

  return (
    <div className={`gm-jokers${collapsed ? ' collapsed' : ''}`}>
      <button
        type="button"
        className="gm-jokers-header"
        aria-expanded={!collapsed}
        aria-controls="gm-jokers-body"
        onClick={() => setCollapsed(c => !c)}
      >
        <span className="gm-jokers-header-title">Joker</span>
        <span className="gm-jokers-header-count" aria-hidden="true">
          {usedCount} / {totalCount}
        </span>
        <span className="gm-jokers-header-chevron" aria-hidden="true">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </span>
      </button>
      {lastUsedDef && lastUsed && (
        <div className="gm-joker-confirm" role="status" aria-live="polite">
          {named && <span className="gm-joker-confirm-team" data-team={lastUsed.team}><TeamDot team={lastUsed.team} />{teamName(state.teams, lastUsed.team)}</span>}
          <span className="gm-joker-confirm-name">{lastUsedDef.name}</span>
          <span className="gm-joker-confirm-desc">{lastUsedDef.description}</span>
        </div>
      )}
      {!collapsed && (
        <div id="gm-jokers-body" className="gm-jokers-body">
          <div className="gm-jokers-teams" data-team-count={activeTeams.length}>
            {/* GM faces the crowd → mirror the frontend team order. */}
            {teamDisplayOrder(
              state.teams.orderSwapped,
              true,
              state.settings.teamMirrorEnabled,
              state.settings.teamCount,
            ).map(teamKey => (
              <JokerTeamCard
                key={teamKey}
                team={teamKey}
                label={named ? teamName(state.teams, teamKey) : 'Joker'}
                enabled={enabled}
                used={teamJokersUsed(state.teams, teamKey)}
                canUseComeback={canComeback.includes(teamKey)}
                onToggle={toggle}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface JokerTeamCardProps {
  team: JokerTeam;
  label: string;
  enabled: string[];
  used: string[];
  /** May this team spend the Aufholjoker? (It is behind the leader.) */
  canUseComeback: boolean;
  onToggle: (team: JokerTeam, jokerId: string, used: boolean) => void;
}

function JokerTeamCard({ team, label, enabled, used, canUseComeback, onToggle }: JokerTeamCardProps) {
  const usedCount = enabled.filter(id => used.includes(id)).length;
  return (
    <div className="gm-joker-team" data-team={team}>
      <div className="gm-joker-team-label">
        <span><TeamDot team={team} />{label}</span>
        <span className="gm-joker-team-remaining" aria-label={`${usedCount} von ${enabled.length} genutzt`}>
          {usedCount} / {enabled.length}
        </span>
      </div>
      <div className="gm-joker-team-list">
        {enabled.map(id => {
          const def = getJoker(id);
          if (!def) return null;
          const isUsed = used.includes(id);
          // Comeback joker locked for the leading team / on a tie unless already used.
          const locked = id === 'comeback' && !isUsed && !canUseComeback;
          return (
            <button
              key={id}
              type="button"
              role="switch"
              aria-checked={isUsed}
              disabled={locked}
              className={`gm-joker-toggle${isUsed ? ' used' : ''}${locked ? ' locked' : ''}`}
              title={locked ? `${def.name} — nur das zurückliegende Team` : def.description}
              onClick={() => onToggle(team, id, !isUsed)}
            >
              <span className="gm-joker-toggle-icon" aria-hidden="true">
                <JokerIcon id={id} size={20} />
              </span>
              <span className="gm-joker-toggle-name">{def.name}</span>
              <span className="gm-joker-toggle-status" aria-hidden="true">
                {isUsed ? '✓' : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Generic control renderer ──

interface ControlRendererProps {
  control: GamemasterControl;
  onCommand: (controlId: string, value?: string | Record<string, string>) => void;
  onOverlayActiveChange?: (active: boolean) => void;
}

function ControlRenderer({ control, onCommand, onOverlayActiveChange }: ControlRendererProps) {
  switch (control.type) {
    case 'nav':
      return <NavControl control={control} onCommand={onCommand} />;
    case 'button':
      return <ButtonControl control={control} onCommand={onCommand} />;
    case 'button-group':
      return <ButtonGroupControl control={control} onCommand={onCommand} onOverlayActiveChange={onOverlayActiveChange} />;
    case 'input-group':
      return <InputGroupControl control={control} onCommand={onCommand} />;
    case 'info':
      return <div className="gm-info">{control.text}</div>;
    default:
      return null;
  }
}

function NavControl({ control, onCommand }: { control: Extract<GamemasterControl, { type: 'nav' }>; onCommand: (id: string) => void }) {
  if (control.hideBack && control.hideForward) return null;
  return (
    <div className="gm-nav-row">
      {!control.hideBack && (
        <button className="gm-btn" onClick={() => onCommand('nav-back')}>
          Zurück
        </button>
      )}
      {!control.hideForward && (
        <button className="gm-btn gm-btn--primary" onClick={() => onCommand('nav-forward')}>
          Weiter
        </button>
      )}
    </div>
  );
}

function ButtonControl({ control, onCommand }: {
  control: Extract<GamemasterControl, { type: 'button' }>;
  onCommand: (id: string) => void;
}) {
  const variantClass = control.variant ? ` gm-btn--${control.variant}` : '';
  return (
    <button
      className={`gm-btn${variantClass}`}
      disabled={control.disabled}
      onClick={() => onCommand(control.id)}
    >
      {control.label}
    </button>
  );
}

function ButtonGroupControl({ control, onCommand, onOverlayActiveChange }: {
  control: Extract<GamemasterControl, { type: 'button-group' }>;
  onCommand: (id: string, value?: string | Record<string, string>) => void;
  onOverlayActiveChange?: (active: boolean) => void;
}) {
  // A button with a `menu` opens a popover instead of sending its own id.
  const [openMenu, setOpenMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const closeMenu = useCallback(() => setOpenMenu(null), []);
  const menuButton = openMenu ? control.buttons.find(b => b.id === openMenu.id) : undefined;
  // The button vanished (e.g. the player was moved by another device): drop the menu.
  const menuOpen = !!(openMenu && menuButton?.menu?.length);
  useEffect(() => {
    if (!onOverlayActiveChange) return;
    onOverlayActiveChange(menuOpen);
    return () => { if (menuOpen) onOverlayActiveChange(false); };
  }, [menuOpen, onOverlayActiveChange]);
  return (
    <div className={`gm-button-group${control.team ? ' gm-button-group--team' : ''}`} data-team={control.team}>
      {control.rename ? (
        <GroupLabelRename control={control} rename={control.rename} onCommand={onCommand} />
      ) : control.label && (
        <div className="gm-group-label">
          {control.team && <TeamDot team={control.team} />}
          {control.label}
        </div>
      )}
      <div className={`gm-button-row${control.layout === 'grid' ? ' gm-button-row--grid' : ''}`}>
        {control.buttons.map((btn: GamemasterButtonDef) => {
          const variantClass = btn.variant ? ` gm-btn--${btn.variant}` : '';
          const activeClass = btn.active ? ' gm-btn--active' : '';
          return (
            <button
              key={btn.id}
              className={`gm-btn${variantClass}${activeClass}${btn.sublabel ? ' gm-btn--stacked' : ''}${openMenu?.id === btn.id ? ' gm-btn--menu-open' : ''}`}
              disabled={btn.disabled}
              aria-haspopup={btn.menu ? 'menu' : undefined}
              aria-expanded={btn.menu ? openMenu?.id === btn.id : undefined}
              onClick={e => {
                if (btn.menu?.length) setOpenMenu({ id: btn.id, anchor: e.currentTarget });
                else onCommand(btn.id);
              }}
            >
              <span className="gm-btn-label">{btn.label}</span>
              {btn.sublabel && <span className="gm-btn-sublabel">{btn.sublabel}</span>}
            </button>
          );
        })}
      </div>
      {menuOpen && openMenu && menuButton && (
        <GmButtonMenu
          anchor={openMenu.anchor}
          title={menuButton.menuTitle ?? menuButton.label}
          items={menuButton.menu!}
          onSelect={onCommand}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

/**
 * A button-group label that is edited in place (the team name on a start-screen
 * team card). Tap → input; Enter, ✓ or a tap outside saves, Escape or ✕
 * cancels. The draft lives here — the show only gets `<id>:change` for the
 * long-name hint and `<id>` on save. See specs/team-management.md.
 */
function GroupLabelRename({ control, rename, onCommand }: {
  control: Extract<GamemasterControl, { type: 'button-group' }>;
  rename: GamemasterGroupRename;
  onCommand: (id: string, value?: string | Record<string, string>) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const editing = draft !== null;

  const open = () => {
    setDraft(rename.value);
    onCommand(`${rename.id}:change`, { name: rename.value });
  };
  const change = (name: string) => {
    setDraft(name);
    onCommand(`${rename.id}:change`, { name });
  };
  const save = () => {
    if (draft === null) return;
    setDraft(null);
    if (draft !== rename.value) onCommand(rename.id, { name: draft });
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  // A tap outside the editor saves. This is a document click listener, not
  // `onBlur`: on iPad a tap on empty space does not reliably blur the input,
  // and a blur-driven save unmounts the editor before the tap's `click`, which
  // then reached GamemasterScreen's document handler and advanced the show. In
  // the capture phase we see the click first, so a tap on empty space is kept
  // from advancing; a tap on another control still does what it does.
  useEffect(() => {
    if (!editing) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target || formRef.current?.contains(target)) return;
      if (!target.closest('button, input, textarea, select, a, [role="button"]')) e.stopPropagation();
      saveRef.current();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [editing]);

  if (!editing) {
    return (
      <button
        type="button"
        className="gm-group-label gm-group-label--editable"
        aria-label={`${rename.ariaLabel ?? control.label ?? ''} ändern`}
        title="Teamname ändern"
        onClick={open}
      >
        {control.team && <TeamDot team={control.team} />}
        <span className="gm-group-label-text">{control.label}</span>
        <svg className="gm-group-label-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
    );
  }

  return (
    <form
      ref={formRef}
      className="gm-group-rename"
      data-gm-no-nav
      onSubmit={e => { e.preventDefault(); save(); }}
    >
      <div className="gm-group-rename-row">
        {control.team && <TeamDot team={control.team} />}
        <input
          className="gm-input gm-group-rename-input"
          autoFocus
          value={draft}
          placeholder={rename.placeholder}
          aria-label={rename.ariaLabel}
          autoComplete="off"
          enterKeyHint="done"
          onChange={e => change(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') { e.preventDefault(); setDraft(null); }
          }}
        />
        <button type="submit" className="gm-btn gm-btn--primary gm-group-rename-btn" aria-label="Speichern" title="Speichern">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </button>
        <button type="button" className="gm-btn gm-group-rename-btn" aria-label="Abbrechen" title="Abbrechen" onClick={() => setDraft(null)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {rename.hint && <div className="gm-group-rename-hint" role="status">{rename.hint}</div>}
    </form>
  );
}

function InputGroupControl({ control, onCommand }: {
  control: Extract<GamemasterControl, { type: 'input-group' }>;
  onCommand: (id: string, value?: string | Record<string, string>) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  // While the operator is typing in one of these fields we must NOT re-seed from
  // an incoming broadcast: emitOnChange controls round-trip every keystroke
  // through the show and echo it straight back, and a re-seed mid-type (with WS
  // lag) would move the caret / drop characters. The GM owns the value while a
  // field is focused; external values only reseed once focus is released.
  const focusedRef = useRef(false);

  // Seed local state from the broadcast values. Keyed on id + value so a value
  // that arrives AFTER the control first mounts still lands — e.g. the
  // assign-teams roster (loaded asynchronously from /api/settings) or any
  // show-side edit mirrored here. Skipped while a field is focused (see above).
  // Per-question resets don't depend on this: those controls either remount
  // (GuessingGame/FinalQuiz) or change their input ids (bet-q<idx>, count-q<idx>).
  // See specs/team-management.md.
  useEffect(() => {
    if (focusedRef.current) return;
    const initial: Record<string, string> = {};
    for (const input of control.inputs) {
      initial[input.id] = input.value ?? '';
    }
    setValues(initial);
  }, [control.inputs.map((i: GamemasterInputDef) => `${i.id}=${i.value ?? ''}`).join(',')]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onCommand(control.id, values);
    // Add fields start empty for the next name. See specs/players.md.
    if (control.clearOnSubmit) setValues(Object.fromEntries(control.inputs.map(i => [i.id, ''])));
  };

  return (
    <form className="gm-input-group" onSubmit={handleSubmit}>
      {control.inputs.map((input: GamemasterInputDef) => (
        <div key={input.id} className="gm-input-field">
          <label className="gm-input-label" htmlFor={`gm-input-${control.id}-${input.id}`}>{input.label}</label>
          {input.suggestions ? (
            // Player add fields: registry autocomplete. A pick fills in the
            // name; submitting sends it like typed text. See specs/players.md.
            <SuggestInput
              id={`gm-input-${control.id}-${input.id}`}
              className="gm-input"
              type={input.inputType}
              placeholder={input.placeholder}
              value={values[input.id] ?? ''}
              suggestions={input.suggestions}
              onFocus={() => { focusedRef.current = true; }}
              onBlur={() => { focusedRef.current = false; }}
              onValueChange={text => {
                const next = { ...values, [input.id]: text };
                setValues(next);
                if (input.emitOnChange) onCommand(`${control.id}:change`, next);
              }}
            />
          ) : (
            <input
              id={`gm-input-${control.id}-${input.id}`}
              className="gm-input"
              type={input.inputType}
              placeholder={input.placeholder}
              value={values[input.id] ?? ''}
              onFocus={() => { focusedRef.current = true; }}
              onBlur={() => { focusedRef.current = false; }}
              onChange={e => {
                const next = { ...values, [input.id]: e.target.value };
                setValues(next);
                if (input.emitOnChange) onCommand(`${control.id}:change`, next);
              }}
            />
          )}
        </div>
      ))}
      <button
        type="submit"
        className="gm-btn gm-btn--primary"
        disabled={control.submitDisabled}
      >
        {control.submitLabel}
      </button>
    </form>
  );
}
