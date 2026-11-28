import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GameProvider } from '@/context/GameContext';
import { ThemeProvider } from '@/context/ThemeContext';
import GamemasterView from '@/components/common/GamemasterView';
import type { GamemasterAnswerData, GamemasterControlsData } from '@/types/game';

// The film stripe on the GM card: hovering it previews the frame here and, through
// `film-stripe-preview`, on the show. See specs/games/film-stripe.md.

const mockAnswer: { current: GamemasterAnswerData | null } = { current: null };
const mockControls: { current: GamemasterControlsData | null } = { current: null };
const sendCommand = vi.fn();

vi.mock('@/hooks/useGamemasterSync', () => ({
  useGamemasterAnswer: () => mockAnswer.current,
  useGamemasterControls: () => mockControls.current,
  useSendGamemasterCommand: () => sendCommand,
  requestShowReemit: () => {},
}));

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({
    pointSystemEnabled: true,
    teamRandomizationEnabled: true,
    globalRules: [],
    enabledJokers: [],
  }),
  fetchTheme: vi.fn().mockResolvedValue({ frontend: 'galaxia', admin: 'galaxia' }),
  saveTheme: vi.fn().mockResolvedValue(undefined),
}));

function renderView() {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <GameProvider>
          <GamemasterView />
        </GameProvider>
      </ThemeProvider>
    </MemoryRouter>,
  );
}

describe('GamemasterView — film stripe', () => {
  beforeEach(() => {
    sendCommand.mockReset();
    mockAnswer.current = {
      gameTitle: 'Filmstreifen',
      answer: 'Dune',
      questionNumber: 1,
      totalQuestions: 3,
      question: 'Welcher Film ist das?',
      filmStripe: {
        video: 'Dune.m4v',
        colors: ['#111111', '#222222', '#333333', '#444444'],
        frames: 1,
        framePositions: [0],
        start: 0,
        end: 400,
        thumbs: { width: 854, height: 480 },
        createdAt: '2026-11-28T10:00:00.000Z',
      },
    };
    mockControls.current = { controls: [], answerRevealed: true };
  });

  it('draws the stripe but has no preview while the answer is hidden', () => {
    mockControls.current = { controls: [], answerRevealed: false };
    renderView();
    const wrap = document.querySelector<HTMLElement>('.gamemaster-film-stripe')!;
    expect(wrap.querySelectorAll('.film-stripe-bar__colors rect')).toHaveLength(4);
    expect(wrap.querySelector('.film-stripe-hover')).toBeNull();
    expect(wrap).toHaveTextContent('Bildvorschau nach der Auflösung');
    expect(sendCommand).not.toHaveBeenCalled();
  });

  it('after the reveal, previews the hovered frame here and on the show', () => {
    renderView();
    const wrap = document.querySelector<HTMLElement>('.gamemaster-film-stripe')!;
    expect(wrap).toHaveAttribute('data-gm-no-nav');
    expect(wrap.querySelectorAll('.film-stripe-bar__colors rect')).toHaveLength(4);

    const hover = wrap.querySelector<HTMLElement>('.film-stripe-hover')!;
    hover.getBoundingClientRect = () => ({ left: 0, width: 400, top: 300, height: 50, right: 400, bottom: 350, x: 0, y: 300, toJSON: () => ({}) });
    fireEvent.pointerMove(hover, { clientX: 250, pointerType: 'mouse' }); // colour 2: 250 s = 4:10
    expect(screen.getByAltText('Bild bei 4:10').getAttribute('src')).toContain('/api/film-stripe/thumb?path=Dune.m4v&i=2');
    expect(sendCommand).toHaveBeenLastCalledWith('film-stripe-preview', '2');

    fireEvent.pointerLeave(hover, { pointerType: 'mouse' });
    expect(sendCommand).toHaveBeenLastCalledWith('film-stripe-preview', '');
  });

  it('has no stripe for other games', () => {
    mockAnswer.current = { gameTitle: 'Quiz', answer: 'x', questionNumber: 1, totalQuestions: 2 };
    renderView();
    expect(document.querySelector('.gamemaster-film-stripe')).toBeNull();
  });
});
