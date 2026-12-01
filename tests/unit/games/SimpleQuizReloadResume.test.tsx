import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, act, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { GameProvider } from '@/context/GameContext';
import { MusicProvider } from '@/context/MusicContext';
import SimpleQuiz from '@/components/games/SimpleQuiz';
import { hydratePlaythroughStore, setShowPosition } from '@/utils/gamePlaythroughStore';
import type { SimpleQuizConfig } from '@/types/config';

// End to end through a real game: a reload restarts it at its title screen with
// the same (shuffled) deck, and "Zurück zu Frage N" reopens the question that was
// on screen. See specs/crash-recovery.md.

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({ pointSystemEnabled: true, teamRandomizationEnabled: true, globalRules: [] }),
  fetchBackgroundMusic: vi.fn().mockResolvedValue([]),
}));

const config: SimpleQuizConfig = {
  type: 'simple-quiz',
  title: 'Reload-Quiz',
  rules: ['Regel'],
  randomizeQuestions: true,
  questions: [
    { question: 'Beispielfrage', answer: 'B' },
    ...Array.from({ length: 8 }, (_, i) => ({ question: `Frage ${String.fromCharCode(65 + i)}`, answer: `Antwort ${i}` })),
  ],
};

function renderQuiz() {
  // What GameScreen does when the game's data arrives.
  setShowPosition(3, 'reload-quiz');
  return render(
    <MemoryRouter>
      <GameProvider>
        <MusicProvider>
          <SimpleQuiz
            gameId="reload-quiz"
            currentIndex={3}
            totalGames={5}
            pointSystemEnabled
            onNextGame={vi.fn()}
            onAwardPoints={vi.fn()}
            config={config}
          />
        </MusicProvider>
      </GameProvider>
    </MemoryRouter>,
  );
}

function arrowRight() {
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
}

function shownQuestion(): string {
  const el = document.querySelector('.quiz-question');
  return el?.textContent ?? '';
}

describe('SimpleQuiz reload resume', () => {
  it('restarts with the same deck and returns to the question on screen', async () => {
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Reload-Quiz')).toBeInTheDocument());
    arrowRight(); // → rules
    await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
    arrowRight(); // → example question
    await waitFor(() => expect(shownQuestion()).toContain('Beispielfrage'));
    const deck: string[] = [];
    for (let q = 1; q <= 3; q++) {
      arrowRight(); // reveal
      arrowRight(); // next question
      await waitFor(() => expect(shownQuestion()).not.toBe(deck[deck.length - 1] ?? 'Beispielfrage'));
      deck.push(shownQuestion());
    }
    const onScreen = deck[2]!;

    // Reload: the module state is rebuilt from storage, the component tree remounts.
    cleanup();
    hydratePlaythroughStore();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Reload-Quiz')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /Zurück zu Frage 3/ }));
    await waitFor(() => expect(shownQuestion()).toBe(onScreen));

    // A second reload without using the offer: the game restarts at its first
    // question in the same order.
    cleanup();
    hydratePlaythroughStore();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Reload-Quiz')).toBeInTheDocument());
    expect(screen.queryByTestId('resume-offer-hint')).toBeInTheDocument();
    arrowRight(); // → rules (drops the offer)
    await waitFor(() => expect(screen.getByText('Regeln:')).toBeInTheDocument());
    expect(screen.queryByTestId('resume-offer-hint')).not.toBeInTheDocument();
    arrowRight(); // → example
    await waitFor(() => expect(shownQuestion()).toContain('Beispielfrage'));
    arrowRight();
    arrowRight();
    await waitFor(() => expect(shownQuestion()).toBe(deck[0]));
  });
});
