import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GameProvider } from '@/context/GameContext';
import { MusicProvider } from '@/context/MusicContext';
import FilmStripe from '@/components/games/FilmStripe';
import type { FilmStripeConfig, FilmStripeQuestion } from '@/types/config';
import type { GamemasterAnswerData, GamemasterControl } from '@/types/game';
import * as backendSocket from '@/services/useBackendSocket';

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({
    pointSystemEnabled: true,
    teamRandomizationEnabled: true,
    globalRules: [],
  }),
  fetchBackgroundMusic: vi.fn().mockResolvedValue([]),
}));

const defaultProps = {
  gameId: 'game-1',
  currentIndex: 0,
  totalGames: 5,
  pointSystemEnabled: true,
  onNextGame: vi.fn(),
  onAwardPoints: vi.fn(),
};

const STRIPE = {
  colors: ['#101010', '#202020', '#303030', '#404040', '#505050', '#606060'],
  frames: 3,
  framePositions: [0, 2, 4],
  start: 60,
  end: 660,
  thumbs: { width: 854, height: 480 },
  createdAt: '2026-11-28T10:00:00.000Z',
};

const NEMO: FilmStripeQuestion = { video: '/videos/Findet Nemo.m4v', answer: 'Findet Nemo', stripe: STRIPE };
const DUNE: FilmStripeQuestion = { video: '/videos/Dune.m4v', answer: 'Dune', answerImage: '/images/Movie Posters/dune.jpg', stripe: STRIPE };

function makeConfig(overrides: Partial<FilmStripeConfig> = {}): FilmStripeConfig {
  return {
    type: 'film-stripe',
    title: 'Filmstreifen',
    rules: ['Errate den Film.'],
    questions: [NEMO, DUNE],
    ...overrides,
  };
}

function renderGame(config?: FilmStripeConfig) {
  return render(
    <MemoryRouter>
      <GameProvider>
        <MusicProvider>
          <FilmStripe {...defaultProps} config={config ?? makeConfig()} />
        </MusicProvider>
      </GameProvider>
    </MemoryRouter>,
  );
}

function key(k: string) {
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: k })); });
  act(() => { document.dispatchEvent(new KeyboardEvent('keyup', { key: k })); });
}

async function enterGame() {
  await waitFor(() => expect(screen.getByText('Filmstreifen')).toBeInTheDocument());
  key('ArrowRight'); // landing → rules
  key('ArrowRight'); // rules → game
  await waitFor(() => expect(document.querySelector('.film-stripe-stage')).toBeInTheDocument());
}

let commandSeq = 0;
function emitCommand(controlId: string, value?: string) {
  act(() => {
    backendSocket.__emitChannelForTests('gamemaster-command', { controlId, value, timestamp: Date.now() + commandSeq++ });
  });
}

function stripeColors(): string[] {
  return Array.from(document.querySelectorAll('.film-stripe-bar__colors rect')).map(r => r.getAttribute('fill') ?? '');
}

/** jsdom has no layout: the show's stripe as 600 px wide, 100 px per colour. */
function stubStripeBox(): HTMLElement {
  const hover = document.querySelector<HTMLElement>('.film-stripe-hover')!;
  hover.getBoundingClientRect = () => ({ left: 0, width: 600, top: 0, height: 100, right: 600, bottom: 100, x: 0, y: 0, toJSON: () => ({}) });
  return hover;
}

function answerText(): string | null {
  return document.querySelector('.quiz-answer p')?.textContent ?? null;
}

describe('FilmStripe', () => {
  let fetchedUrls: string[];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    defaultProps.onNextGame = vi.fn();
    defaultProps.onAwardPoints = vi.fn();
    fetchedUrls = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      fetchedUrls.push(String(url));
      return { ok: true, blob: async () => new Blob(['x']) } as unknown as Response;
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders the landing screen with the title', async () => {
    renderGame();
    await waitFor(() => expect(screen.getByText('Filmstreifen')).toBeInTheDocument());
  });

  it('opens a film with its stripe only, labelled as the example', async () => {
    renderGame();
    await enterGame();
    expect(screen.getByText('Beispiel')).toBeInTheDocument();
    expect(screen.getByText('Welcher Film ist das?')).toBeInTheDocument();
    expect(stripeColors()).toEqual(STRIPE.colors);
    expect(document.querySelector('.film-stripe-bar__marker')).toBeNull();
    expect(answerText()).toBeNull();
    // No time-lapse stills are loaded any more.
    expect(fetchedUrls.filter(u => u.includes('/api/film-stripe/frame'))).toHaveLength(0);
  });

  it('has no preview while the answer is hidden', async () => {
    renderGame();
    await enterGame();
    // The stripe is only a picture: no hover tracking, and a GM preview is ignored.
    expect(document.querySelector('.film-stripe-hover')).toBeNull();
    emitCommand('film-stripe-preview', '2');
    expect(screen.queryByTestId('film-stripe-stage-preview')).not.toBeInTheDocument();
  });

  it('after the reveal, shows the frame a colour came from large on hover and on a click', async () => {
    renderGame();
    await enterGame();
    key('ArrowRight'); // reveal
    await waitFor(() => expect(answerText()).toBe('Findet Nemo'));
    const hover = stubStripeBox();
    fireEvent.pointerMove(hover, { clientX: 250 }); // colour 2 of 6: 60 s + 600 s · 2.5 / 6 = 5:10
    const overlay = screen.getByTestId('film-stripe-stage-preview');
    const img = screen.getByAltText('Bild bei 5:10');
    expect(overlay).toContainElement(img);
    expect(img.getAttribute('src')).toBe('/api/film-stripe/thumb?path=Findet+Nemo.m4v&i=2&v=2026-11-28T10%3A00%3A00.000Z');
    expect(overlay).toHaveTextContent('#303030');
    // A thin copy of the stripe with a marker on the hovered colour.
    expect(overlay.querySelector('.film-stripe-bar--mini .film-stripe-bar__marker')).not.toBeNull();
    fireEvent.pointerLeave(hover);
    expect(screen.queryByTestId('film-stripe-stage-preview')).not.toBeInTheDocument();

    // A click shows the colour under it too.
    fireEvent.pointerDown(hover, { clientX: 550 }); // colour 5 of 6: 60 s + 600 s · 5.5 / 6 = 10:10
    expect(screen.getByAltText('Bild bei 10:10')).toBeInTheDocument();

    // Hiding the answer again closes the preview and turns it off.
    key('ArrowLeft');
    await waitFor(() => expect(answerText()).toBeNull());
    expect(screen.queryByTestId('film-stripe-stage-preview')).not.toBeInTheDocument();
    expect(document.querySelector('.film-stripe-hover')).toBeNull();
  });

  it('after the reveal, opens the large preview for the colour the gamemaster hovers', async () => {
    renderGame();
    await enterGame();
    emitCommand('nav-forward-long');
    await waitFor(() => expect(answerText()).toBe('Findet Nemo'));
    emitCommand('film-stripe-preview', '4'); // 60 s + 600 s · 4.5 / 6 = 8:30
    expect(await screen.findByAltText('Bild bei 8:30')).toBeInTheDocument();
    expect(document.querySelector('.film-stripe-bar:not(.film-stripe-bar--mini) .film-stripe-bar__marker--hover')).not.toBeNull();
    emitCommand('film-stripe-preview', '');
    await waitFor(() => expect(screen.queryByTestId('film-stripe-stage-preview')).not.toBeInTheDocument());
    // An index outside the stripe is ignored.
    emitCommand('film-stripe-preview', '99');
    expect(screen.queryByTestId('film-stripe-stage-preview')).not.toBeInTheDocument();
  });

  it('uses a per-question prompt when one is authored', async () => {
    renderGame(makeConfig({ questions: [{ ...NEMO, question: 'Welcher Pixar-Film ist das?' }] }));
    await enterGame();
    expect(screen.getByText('Welcher Pixar-Film ist das?')).toBeInTheDocument();
  });

  it('renders the info subtitle above the prompt', async () => {
    renderGame(makeConfig({ questions: [{ ...NEMO, info: 'Animationsfilm, Abenteuer' }] }));
    await enterGame();
    const info = screen.getByText('Animationsfilm, Abenteuer');
    expect(info).toHaveClass('quiz-question-info');
    expect(info.nextElementSibling).toHaveTextContent('Welcher Film ist das?');
  });

  it('reveals the answer on the first advance — there is no time-lapse step', async () => {
    renderGame(makeConfig({ questions: [DUNE, NEMO] }));
    await enterGame();
    key('ArrowRight');
    await waitFor(() => expect(answerText()).toBe('Dune'));
    expect(document.querySelector('.film-stripe-timelapse')).toBeNull();
    expect(stripeColors()).toEqual(STRIPE.colors);
    expect(document.querySelector('.quiz-image')).toBeInTheDocument();
  });

  it('steps back from the answer to the bare stripe, then to the previous film', async () => {
    renderGame();
    await enterGame();
    key('ArrowRight'); // answer
    key('ArrowRight'); // film 1
    await waitFor(() => expect(screen.getByText('Film 1 von 1')).toBeInTheDocument());
    key('ArrowRight'); // answer
    await waitFor(() => expect(answerText()).toBe('Dune'));

    key('ArrowLeft');
    await waitFor(() => expect(answerText()).toBeNull());
    key('ArrowLeft');
    await waitFor(() => expect(answerText()).toBe('Findet Nemo'));
  });

  it('opens the next film with the bare stripe again', async () => {
    renderGame();
    await enterGame();
    key('ArrowRight'); // answer
    key('ArrowRight'); // film 1
    await waitFor(() => expect(screen.getByText('Film 1 von 1')).toBeInTheDocument());
    expect(answerText()).toBeNull();
  });

  it('reaches the award screen after the last answer', async () => {
    renderGame();
    await enterGame();
    key('ArrowRight'); // film 0: answer
    key('ArrowRight'); // film 1
    key('ArrowRight'); // answer
    await waitFor(() => expect(answerText()).toBe('Dune'));
    key('ArrowRight');
    await waitFor(() => expect(screen.getByText('Punkte vergeben')).toBeInTheDocument());
  });

  it('says so when a stripe was never computed, and still reveals the answer', async () => {
    renderGame(makeConfig({ questions: [{ video: '/videos/Neu.mkv', answer: 'Neuer Film' }] }));
    await enterGame();
    expect(screen.getByText('Für diesen Film wurde noch kein Farbstreifen berechnet.')).toBeInTheDocument();
    expect(document.querySelector('.film-stripe-bar')).toBeNull();

    key('ArrowRight');
    await waitFor(() => expect(answerText()).toBe('Neuer Film'));
  });

  it('sends prompt, answer and next film to the gamemaster', async () => {
    const sendWsSpy = vi.spyOn(backendSocket, 'sendWs');
    renderGame();
    await enterGame();
    await waitFor(() => {
      const calls = sendWsSpy.mock.calls.filter(([ch]) => ch === 'gamemaster-answer');
      const data = calls[calls.length - 1]?.[1] as GamemasterAnswerData | undefined;
      expect(data?.question).toBe('Welcher Film ist das?');
      expect(data?.answer).toBe('Findet Nemo');
      // The GM card draws the stripe too.
      expect(data?.filmStripe?.video).toBe('Findet Nemo.m4v');
      expect(data?.filmStripe?.colors).toEqual(STRIPE.colors);
      expect(data?.nextAnswer).toEqual({ question: 'Welcher Film ist das?', answer: 'Dune', image: '/images/Movie Posters/dune.jpg' });
    });
    sendWsSpy.mockRestore();
  });

  it('offers the gamemaster no reveal button — "Weiter" reveals first', async () => {
    const sendWsSpy = vi.spyOn(backendSocket, 'sendWs');
    renderGame();
    await enterGame();
    await waitFor(() => {
      const calls = sendWsSpy.mock.calls.filter(([ch]) => ch === 'gamemaster-controls');
      expect(calls.length).toBeGreaterThan(0);
    });
    const calls = sendWsSpy.mock.calls.filter(([ch]) => ch === 'gamemaster-controls');
    const payload = calls[calls.length - 1]?.[1] as { controls?: GamemasterControl[] } | undefined;
    const ids = (payload?.controls ?? []).flatMap(c => (c.type === 'button-group' ? c.buttons.map(b => b.id) : []));
    expect(ids).not.toContain('film-stripe-reveal');
    sendWsSpy.mockRestore();
  });

  it('reveals the answer on the gamemaster command and on a long press', async () => {
    renderGame();
    await enterGame();
    emitCommand('nav-forward-long');
    await waitFor(() => expect(answerText()).toBe('Findet Nemo'));
  });
});
