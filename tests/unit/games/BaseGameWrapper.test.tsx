import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { GameProvider } from '@/context/GameContext';
import { MusicProvider } from '@/context/MusicContext';
import BaseGameWrapper from '@/components/games/BaseGameWrapper';
import { useFullscreen, useRegisterFullscreenMedia, type FullscreenMedia } from '@/context/FullscreenContext';
import { __emitChannelForTests } from '@/services/useBackendSocket';
import { getShowPosition, hydratePlaythroughStore, noteShowPhase, peekBootResume, peekResumeOffer, setShowPosition } from '@/utils/gamePlaythroughStore';
import * as backendSocket from '@/services/useBackendSocket';

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({
    pointSystemEnabled: true,
    teamRandomizationEnabled: true,
    globalRules: [],
  }),
  fetchBackgroundMusic: vi.fn().mockResolvedValue([]),
}));

interface RenderOptions {
  pointSystemEnabled?: boolean;
  skipPointsScreen?: boolean;
  rules?: string[];
  totalQuestions?: number;
  currentIndex?: number;
  onRulesShow?: () => void;
  onNextShow?: () => void;
  onAwardPoints?: (team: 'team1' | 'team2', points: number) => void;
  onNextGame?: () => void;
  onPrevGame?: () => void;
  resumeAtEnd?: boolean;
}

function renderWrapper(opts: RenderOptions = {}) {
  const onAwardPoints = opts.onAwardPoints ?? vi.fn();
  const onNextGame = opts.onNextGame ?? vi.fn();
  const onPrevGame = opts.onPrevGame ?? vi.fn();
  const resumeArgs: boolean[] = [];
  render(
    <MemoryRouter>
      <GameProvider>
        <MusicProvider>
          <BaseGameWrapper
            title="Testspiel"
            rules={opts.rules ?? ['Regel eins', 'Regel zwei']}
            totalQuestions={opts.totalQuestions ?? 4}
            pointSystemEnabled={opts.pointSystemEnabled ?? true}
            currentIndex={opts.currentIndex ?? 2}
            skipPointsScreen={opts.skipPointsScreen}
            resumeAtEnd={opts.resumeAtEnd}
            onRulesShow={opts.onRulesShow}
            onNextShow={opts.onNextShow}
            onAwardPoints={onAwardPoints}
            onNextGame={onNextGame}
            onPrevGame={onPrevGame}
          >
            {({ onGameComplete, resumeAtEnd }) => {
              resumeArgs.push(resumeAtEnd);
              return (
                <div>
                  <div>Spielinhalt</div>
                  <button onClick={onGameComplete}>Spiel beenden</button>
                </div>
              );
            }}
          </BaseGameWrapper>
        </MusicProvider>
      </GameProvider>
    </MemoryRouter>
  );
  return { onAwardPoints, onNextGame, onPrevGame, resumeArgs };
}

// Probe rendered inside the game phase: registers the given media (drives the
// GM toggle) and exposes a button that opens a specific clicked media.
function FullscreenProbe({ media, clickMedia, onNav, setNavHandler, onBack, setBackNavHandler }: {
  media: FullscreenMedia | null;
  clickMedia?: FullscreenMedia;
  onNav?: () => void;
  setNavHandler?: (fn: (() => void) | null) => void;
  onBack?: () => boolean;
  setBackNavHandler?: (fn: (() => boolean) | null) => void;
}) {
  const { open } = useFullscreen();
  useRegisterFullscreenMedia(media);
  useEffect(() => {
    if (!onNav || !setNavHandler) return;
    setNavHandler(onNav);
    return () => setNavHandler(null);
  }, [onNav, setNavHandler]);
  useEffect(() => {
    if (!onBack || !setBackNavHandler) return;
    setBackNavHandler(onBack);
    return () => setBackNavHandler(null);
  }, [onBack, setBackNavHandler]);
  return <button onClick={() => open(clickMedia)}>show-click</button>;
}

function renderFullscreenWrapper(media: FullscreenMedia | null, clickMedia?: FullscreenMedia, onNav?: () => void, onBack?: () => boolean) {
  render(
    <MemoryRouter>
      <GameProvider>
        <MusicProvider>
          <BaseGameWrapper
            title="Testspiel"
            rules={['Regel eins', 'Regel zwei']}
            totalQuestions={4}
            pointSystemEnabled
            currentIndex={2}
            onAwardPoints={vi.fn()}
            onNextGame={vi.fn()}
          >
            {({ setNavHandler, setBackNavHandler }) => (
              <FullscreenProbe
                media={media}
                clickMedia={clickMedia}
                onNav={onNav}
                setNavHandler={setNavHandler}
                onBack={onBack}
                setBackNavHandler={setBackNavHandler}
              />
            )}
          </BaseGameWrapper>
        </MusicProvider>
      </GameProvider>
    </MemoryRouter>
  );
}

async function gotoGamePhase() {
  await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
  pressArrowRight();
  await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
  pressArrowRight();
  await waitFor(() => expect(screen.getByText('show-click')).toBeInTheDocument());
}

async function sendGmCommand(controlId: string) {
  await act(async () => {
    __emitChannelForTests('gamemaster-command', { controlId, timestamp: Date.now() + Math.random() });
  });
}

function pressArrowRight() {
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
}

function pressArrowLeft() {
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })); });
}

describe('BaseGameWrapper (shared game shell)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('walks landing → rules → game with keyboard navigation', async () => {
    const onRulesShow = vi.fn();
    renderWrapper({ onRulesShow });

    // Landing: title visible, game content not yet rendered
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
    expect(screen.queryByText('Spielinhalt')).not.toBeInTheDocument();

    // Rules: rule lines + question count, onRulesShow fired
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
    expect(screen.getByText('Regel eins')).toBeInTheDocument();
    expect(screen.getByText('Regel zwei')).toBeInTheDocument();
    expect(screen.getByText('Es gibt insgesamt 4 Fragen.')).toBeInTheDocument();
    expect(onRulesShow).toHaveBeenCalledTimes(1);

    // Game: children rendered
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
  });

  it('navigates back from rules to landing and from game to rules', async () => {
    renderWrapper();
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
    pressArrowLeft();
    await waitFor(() => expect(screen.queryByText('Regeln:')).not.toBeInTheDocument());

    pressArrowRight();
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    pressArrowLeft();
    await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
  });

  it('navigates back to the previous game from the landing phase (keyboard)', async () => {
    const { onPrevGame } = renderWrapper({ currentIndex: 2 });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    // On the title screen the in-game phases are exhausted — back steps to the
    // previous game rather than being a no-op.
    pressArrowLeft();
    expect(onPrevGame).toHaveBeenCalledTimes(1);
  });

  it('navigates back to the previous game from the landing phase (gamemaster nav-back)', async () => {
    const { onPrevGame } = renderWrapper({ currentIndex: 2 });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    await sendGmCommand('nav-back');
    expect(onPrevGame).toHaveBeenCalledTimes(1);
  });

  it('invokes onPrevGame from the landing phase on the first game too (parent decides destination)', async () => {
    // The wrapper always delegates back-from-landing to onPrevGame; GameScreen
    // routes the first game out to the global rules / start page.
    const { onPrevGame } = renderWrapper({ currentIndex: 0 });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    pressArrowLeft();
    expect(onPrevGame).toHaveBeenCalledTimes(1);
  });

  it('starts in the game phase and signals resume when resumeAtEnd is set', async () => {
    const { resumeArgs } = renderWrapper({ resumeAtEnd: true });
    // No landing/rules — game content is shown immediately.
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    expect(screen.queryByText('Regeln:')).not.toBeInTheDocument();
    // The initial game-phase render receives resumeAtEnd = true.
    expect(resumeArgs[0]).toBe(true);
  });

  it('stops signalling resume after the game phase is left (one-shot)', async () => {
    // Resume in game phase, step back to rules, then forward again: the second
    // game-phase entry must NOT resume (so forward replay starts at question 0).
    const { resumeArgs } = renderWrapper({ resumeAtEnd: true });
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    expect(resumeArgs[0]).toBe(true);

    pressArrowLeft(); // game → rules (no in-game back handler registered here)
    await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
    pressArrowRight(); // rules → game (remount of children)
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    expect(resumeArgs[resumeArgs.length - 1]).toBe(false);
  });

  it('starts at the landing screen when resumeAtEnd is not set', async () => {
    const { resumeArgs } = renderWrapper();
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
    expect(screen.queryByText('Spielinhalt')).not.toBeInTheDocument();
    expect(resumeArgs).toEqual([]); // children (game phase) not rendered yet
  });

  it('shows AwardPoints after completion and awards the winner the point value', async () => {
    const user = userEvent.setup();
    const { onAwardPoints, onNextGame } = renderWrapper({ currentIndex: 2 });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    pressArrowRight();
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());

    await user.click(screen.getByText('Spiel beenden'));
    await waitFor(() => expect(screen.getByText('Punkte vergeben')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Team 1/ }));
    await user.click(screen.getByRole('button', { name: 'Punkte vergeben & weiter' }));
    expect(onAwardPoints).toHaveBeenCalledTimes(1);
    expect(onAwardPoints).toHaveBeenCalledWith('team1', 3);
    expect(onNextGame).toHaveBeenCalledTimes(1);
  });

  it('awards both teams when both are selected (draw)', async () => {
    const user = userEvent.setup();
    const { onAwardPoints, onNextGame } = renderWrapper({ currentIndex: 1 });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    pressArrowRight();
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    await user.click(screen.getByText('Spiel beenden'));
    await waitFor(() => expect(screen.getByText('Punkte vergeben')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: /Team 1/ }));
    await user.click(screen.getByRole('button', { name: /Team 2/ }));
    await user.click(screen.getByRole('button', { name: 'Punkte vergeben & weiter' }));
    expect(onAwardPoints).toHaveBeenCalledWith('team1', 2);
    expect(onAwardPoints).toHaveBeenCalledWith('team2', 2);
    expect(onNextGame).toHaveBeenCalledTimes(1);
  });

  it('skips the points screen with skipPointsScreen and goes straight to the next game', async () => {
    const user = userEvent.setup();
    const onNextShow = vi.fn();
    const { onAwardPoints, onNextGame } = renderWrapper({ skipPointsScreen: true, onNextShow });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    pressArrowRight();
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    await user.click(screen.getByText('Spiel beenden'));

    expect(screen.queryByText('Punkte vergeben')).not.toBeInTheDocument();
    expect(onNextShow).toHaveBeenCalledTimes(1);
    expect(onNextGame).toHaveBeenCalledTimes(1);
    expect(onAwardPoints).not.toHaveBeenCalled();
  });

  it('skips the points screen when the point system is disabled', async () => {
    const user = userEvent.setup();
    const { onAwardPoints, onNextGame } = renderWrapper({ pointSystemEnabled: false });
    await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());

    pressArrowRight();
    pressArrowRight();
    await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
    await user.click(screen.getByText('Spiel beenden'));

    expect(screen.queryByText('Punkte vergeben')).not.toBeInTheDocument();
    expect(onNextGame).toHaveBeenCalledTimes(1);
    expect(onAwardPoints).not.toHaveBeenCalled();
  });

  describe('fullscreen toggle', () => {
    it('opens and closes the registered media on the toggle-fullscreen command', async () => {
      renderFullscreenWrapper({ type: 'image', src: '/images/answer.jpg' });
      await gotoGamePhase();

      // No overlay until the GM toggles it.
      expect(document.querySelector('.lightbox-image')).toBeNull();

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => {
        const img = document.querySelector('img.lightbox-image') as HTMLImageElement | null;
        expect(img).not.toBeNull();
        expect(img!.getAttribute('src')).toBe('/images/answer.jpg');
      });

      // Toggling again closes it.
      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
    });

    it('shows the specific clicked media (override) rather than the registered one', async () => {
      const user = userEvent.setup();
      renderFullscreenWrapper(
        { type: 'image', src: '/images/registered.jpg' },
        { type: 'image', src: '/images/clicked.jpg' },
      );
      await gotoGamePhase();

      await user.click(screen.getByText('show-click'));
      await waitFor(() => {
        const img = document.querySelector('img.lightbox-image') as HTMLImageElement | null;
        expect(img?.getAttribute('src')).toBe('/images/clicked.jpg');
      });
    });

    it('closes automatically when the host proceeds (nav-forward)', async () => {
      renderFullscreenWrapper({ type: 'image', src: '/images/answer.jpg' });
      await gotoGamePhase();

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      // Proceeding to the answer / next question must close the overlay.
      await sendGmCommand('nav-forward');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
    });

    it('closes automatically on nav-back', async () => {
      renderFullscreenWrapper({ type: 'image', src: '/images/answer.jpg' });
      await gotoGamePhase();

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('nav-back');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
    });

    it('auto-opens autoOpen media; the first nav-forward only closes it, the second proceeds', async () => {
      const onNav = vi.fn();
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true }, undefined, onNav);
      await gotoGamePhase();

      await waitFor(() => expect(document.querySelector('img.lightbox-image')?.getAttribute('src')).toBe('/images/q.jpg'));

      await sendGmCommand('nav-forward');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onNav).not.toHaveBeenCalled();

      await sendGmCommand('nav-forward');
      expect(onNav).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.lightbox-image')).toBeNull();
    });

    it('nav-forward-long also only closes an auto-opened overlay', async () => {
      const onNav = vi.fn();
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true }, undefined, onNav);
      await gotoGamePhase();
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('nav-forward-long');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onNav).not.toHaveBeenCalled();
    });

    it('advanceInOverlay media: nav-forward proceeds with the overlay open, but only once per media', async () => {
      const onNav = vi.fn();
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true, advanceInOverlay: true }, undefined, onNav);
      await gotoGamePhase();
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('nav-forward');
      expect(onNav).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.lightbox-image')).not.toBeNull();

      // The probe keeps registering the same media: the next one closes instead
      // of proceeding a second time behind the overlay.
      await sendGmCommand('nav-forward');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onNav).toHaveBeenCalledTimes(1);

      await sendGmCommand('nav-forward');
      expect(onNav).toHaveBeenCalledTimes(2);
    });

    it('advanceInOverlay media: a hand-closed overlay stays closed when proceeding', async () => {
      const onNav = vi.fn();
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true, advanceInOverlay: true }, undefined, onNav);
      await gotoGamePhase();
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());

      await sendGmCommand('nav-forward');
      expect(onNav).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.lightbox-image')).toBeNull();
    });

    it('backInOverlay media: nav-back opens the overlay first, then goes back with it open, but only once per media', async () => {
      const onBack = vi.fn(() => true);
      renderFullscreenWrapper({ type: 'image', src: '/images/a.jpg', backInOverlay: true }, undefined, undefined, onBack);
      await gotoGamePhase();
      expect(document.querySelector('.lightbox-image')).toBeNull();

      // Reverse of the "Weiter" that closed the overlay.
      await sendGmCommand('nav-back');
      await waitFor(() => expect(document.querySelector('img.lightbox-image')?.getAttribute('src')).toBe('/images/a.jpg'));
      expect(onBack).not.toHaveBeenCalled();

      // Reverse of the in-overlay "Weiter".
      await sendGmCommand('nav-back');
      expect(onBack).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.lightbox-image')).not.toBeNull();

      // The probe keeps registering the same media: close and go back.
      await sendGmCommand('nav-back');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onBack).toHaveBeenCalledTimes(2);
    });

    it('autoOpen media: nav-back on the open overlay closes it and goes back; a hand-closed one is not re-opened', async () => {
      const onBack = vi.fn(() => true);
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true }, undefined, undefined, onBack);
      await gotoGamePhase();
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());

      await sendGmCommand('nav-back');
      expect(onBack).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.lightbox-image')).toBeNull();
    });

    it('autoOpen media closed by "Weiter": nav-back opens it again before going back', async () => {
      const onBack = vi.fn(() => true);
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true }, undefined, vi.fn(), onBack);
      await gotoGamePhase();
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('nav-forward');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());

      await sendGmCommand('nav-back');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());
      expect(onBack).not.toHaveBeenCalled();

      await sendGmCommand('nav-back');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('a GM-toggled overlay still closes and proceeds in one nav-forward', async () => {
      const onNav = vi.fn();
      renderFullscreenWrapper({ type: 'image', src: '/images/answer.jpg' }, undefined, onNav);
      await gotoGamePhase();

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('nav-forward');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onNav).toHaveBeenCalledTimes(1);
    });

    it('an auto-opened overlay closed and re-opened by the GM toggle proceeds in one nav-forward', async () => {
      const onNav = vi.fn();
      renderFullscreenWrapper({ type: 'image', src: '/images/q.jpg', autoOpen: true }, undefined, onNav);
      await gotoGamePhase();
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).not.toBeNull());

      await sendGmCommand('nav-forward');
      await waitFor(() => expect(document.querySelector('.lightbox-image')).toBeNull());
      expect(onNav).toHaveBeenCalledTimes(1);
    });

    it('does not open when no media is registered', async () => {
      renderFullscreenWrapper(null);
      await gotoGamePhase();
      await sendGmCommand('toggle-fullscreen');
      await waitFor(() => expect(true).toBe(true));
      expect(document.querySelector('.lightbox-image')).toBeNull();
    });
  });

  // A reload restarts the game at its title screen and offers a way back to where
  // it was ("Zurück zu Frage N"). See specs/crash-recovery.md.
  describe('reload resume offer', () => {
    function reloadedIn(phase: 'rules' | 'game' | 'points', gameIndex = 2) {
      setShowPosition(gameIndex, 'quiz/v1');
      noteShowPhase(gameIndex, phase);
      hydratePlaythroughStore();
    }

    type Ctrl = { id: string; type: string; label?: string };
    function controlsSpy() {
      const spy = vi.spyOn(backendSocket, 'sendWs');
      const last = () => {
        const calls = spy.mock.calls.filter(([ch]) => ch === 'gamemaster-controls');
        return (calls[calls.length - 1]?.[1] as { controls?: Ctrl[] })?.controls ?? [];
      };
      return { spy, last };
    }

    it('restarts at the title screen and shows the hint', async () => {
      reloadedIn('game');
      renderWrapper({ currentIndex: 2 });
      await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
      expect(screen.queryByText('Spielinhalt')).not.toBeInTheDocument();
      expect(screen.getByTestId('resume-offer-hint')).toHaveTextContent('Seite neu geladen');
      expect(screen.getByRole('button', { name: /Zurück zum Spiel/ })).toBeInTheDocument();
    });

    it('makes no offer after a reload on the rules screen', async () => {
      reloadedIn('rules');
      renderWrapper({ currentIndex: 2 });
      await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
      expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
    });

    it('ignores an offer for another game index', async () => {
      reloadedIn('game', 5);
      renderWrapper({ currentIndex: 2 });
      await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
      expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
    });

    it('the show button jumps back into the game phase without a click-through', async () => {
      const onRulesShow = vi.fn();
      reloadedIn('game');
      renderWrapper({ currentIndex: 2, onRulesShow });
      await waitFor(() => expect(screen.getByTestId('resume-offer-hint')).toBeInTheDocument());
      await userEvent.click(screen.getByRole('button', { name: /Zurück zum Spiel/ }));
      await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
      expect(onRulesShow).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
      expect(getShowPosition()?.phase).toBe('game');
    });

    it('the gamemaster button jumps back to the award screen', async () => {
      const onNextShow = vi.fn();
      const { spy, last } = controlsSpy();
      reloadedIn('points');
      renderWrapper({ currentIndex: 2, onNextShow });
      await waitFor(() => expect(last().find(c => c.id === 'resume-previous')?.label)
        .toBe('Zurück zur Punktevergabe (vor dem Neuladen)'));
      await sendGmCommand('resume-previous');
      await waitFor(() => expect(screen.getByText('Punkte vergeben')).toBeInTheDocument());
      expect(onNextShow).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(last().find(c => c.id === 'resume-previous')).toBeUndefined());
      spy.mockRestore();
    });

    it('the show hint hides after 10 s, the gamemaster button stays', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const { spy, last } = controlsSpy();
        reloadedIn('game');
        renderWrapper({ currentIndex: 2 });
        await waitFor(() => expect(screen.getByTestId('resume-offer-hint')).toBeInTheDocument());
        act(() => { vi.advanceTimersByTime(10_000); });
        expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
        expect(last().find(c => c.id === 'resume-previous')).toBeDefined();
        spy.mockRestore();
      } finally {
        vi.useRealTimers();
      }
    });

    it('continuing normally drops the offer on both surfaces', async () => {
      const { spy, last } = controlsSpy();
      reloadedIn('game');
      renderWrapper({ currentIndex: 2 });
      await waitFor(() => expect(screen.getByTestId('resume-offer-hint')).toBeInTheDocument());
      pressArrowRight(); // landing → rules
      await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
      expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
      expect(peekResumeOffer()).toBeNull();
      pressArrowLeft(); // back to the title screen: the offer does not return
      await waitFor(() => expect(screen.getByText('Testspiel')).toBeInTheDocument());
      expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
      await waitFor(() => expect(last().find(c => c.id === 'resume-previous')).toBeUndefined());
      spy.mockRestore();
    });

    it('drops the resume token once the resumed phase is left', async () => {
      reloadedIn('game');
      renderWrapper({ currentIndex: 2 });
      await waitFor(() => expect(screen.getByTestId('resume-offer-hint')).toBeInTheDocument());
      await sendGmCommand('resume-previous');
      await waitFor(() => expect(screen.getByText('Spielinhalt')).toBeInTheDocument());
      expect(peekBootResume()).not.toBeNull();
      pressArrowLeft(); // game → rules
      await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
      expect(getShowPosition()?.phase).toBe('rules');
      expect(peekBootResume()).toBeNull();
    });
  });
});
