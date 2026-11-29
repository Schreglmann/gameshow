import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { GameProvider } from '@/context/GameContext';
import { MusicProvider } from '@/context/MusicContext';
import SimpleQuiz from '@/components/games/SimpleQuiz';
import type { SimpleQuizConfig } from '@/types/config';

// Track all created Audio instances
const audioInstances: Array<{
  src: string;
  volume: number;
  paused: boolean;
  play: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
}> = [];

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({
    pointSystemEnabled: true,
    teamRandomizationEnabled: true,
    globalRules: [],
  }),
  fetchBackgroundMusic: vi.fn().mockResolvedValue([]),
}));

// Capture what the game hands to the gamemaster sync, without replacing the real hook.
const gmPayloads = vi.hoisted(() => [] as Array<Record<string, unknown> | null>);
vi.mock('@/hooks/useGamemasterSync', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useGamemasterSync')>('@/hooks/useGamemasterSync');
  return {
    ...actual,
    useGamemasterSync: (data: Parameters<typeof actual.useGamemasterSync>[0]) => {
      gmPayloads.push(data as Record<string, unknown> | null);
      actual.useGamemasterSync(data);
    },
  };
});

const defaultProps = {
  gameId: 'game-1',
  currentIndex: 0,
  totalGames: 5,
  pointSystemEnabled: true,
  onNextGame: vi.fn(),
  onAwardPoints: vi.fn(),
};

function makeConfig(overrides: Partial<SimpleQuizConfig> = {}): SimpleQuizConfig {
  return {
    type: 'simple-quiz',
    title: 'Test Quiz',
    rules: ['Rule 1'],
    questions: [
      { question: 'Example Q', answer: 'Example A' },
      { question: 'Question 1', answer: 'Answer 1' },
      { question: 'Question 2', answer: 'Answer 2' },
    ],
    ...overrides,
  };
}

function renderQuiz(config?: SimpleQuizConfig) {
  return render(
    <MemoryRouter>
      <GameProvider>
        <MusicProvider>
          <SimpleQuiz {...defaultProps} config={config || makeConfig()} />
        </MusicProvider>
      </GameProvider>
    </MemoryRouter>
  );
}

async function advanceToGame(_user: ReturnType<typeof userEvent.setup>) {
  // Landing -> Rules
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  });
  // Rules -> Game
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  });
}

describe('SimpleQuiz', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    audioInstances.length = 0;
    // Restore Audio constructor mock
    (globalThis as any).Audio = class MockAudioInstance {
      src = '';
      volume = 1;
      paused = true;
      play = vi.fn().mockImplementation(() => {
        this.paused = false;
        return Promise.resolve();
      });
      pause = vi.fn().mockImplementation(() => {
        this.paused = true;
      });
      load = vi.fn();
      addEventListener = vi.fn();
      removeEventListener = vi.fn();
      constructor(src?: string) {
        if (src) this.src = src;
        audioInstances.push(this as any);
      }
    };
  });

  it('renders landing screen with title', async () => {
    renderQuiz();
    await waitFor(() => {
      expect(screen.getByText('Test Quiz')).toBeInTheDocument();
    });
  });

  it('displays example question label for first question', async () => {
    const user = userEvent.setup();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      expect(screen.getByText('Beispiel Frage')).toBeInTheDocument();
    });
  });

  it('displays question numbering for non-example questions', async () => {
    const user = userEvent.setup();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Show answer for example
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div); // show answer
    await user.click(div); // next question
    document.body.removeChild(div);

    await waitFor(() => {
      expect(screen.getByText('Frage 1 von 2')).toBeInTheDocument();
    });
  });

  it('reveals answer when clicking', async () => {
    const user = userEvent.setup();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Verify question is shown
    await waitFor(() => {
      expect(screen.getByText('Example Q')).toBeInTheDocument();
    });
    expect(screen.queryByText('Example A')).not.toBeInTheDocument();

    // Click to reveal
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);

    await waitFor(() => {
      expect(screen.getByText('Example A')).toBeInTheDocument();
    });
  });

  it('renders question image when provided', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Img Q', answer: 'Img A', questionImage: '/images/test.jpg' },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      const img = document.querySelector('.quiz-image') as HTMLImageElement;
      expect(img).toBeInTheDocument();
      expect(img.src).toContain('/images/test.jpg');
    });
  });

  it('renders answer image when answer is revealed', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Q', answer: 'A', answerImage: '/images/answer.jpg' },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Before reveal: no answer image
    expect(document.querySelectorAll('.quiz-image')).toHaveLength(0);

    // Reveal answer
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);

    await waitFor(() => {
      const imgs = document.querySelectorAll('.quiz-image');
      expect(imgs.length).toBeGreaterThanOrEqual(1);
      const answerImg = imgs[imgs.length - 1] as HTMLImageElement;
      expect(answerImg.src).toContain('/images/answer.jpg');
    });
  });

  it('renders answer list with correct answer highlighted', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        {
          question: 'Pick one',
          answer: 'Option B',
          answerList: ['Option A', 'Option B', 'Option C'],
        },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Reveal answer
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);

    await waitFor(() => {
      const correctItem = document.querySelector('.answer-list .correct');
      expect(correctItem).toBeInTheDocument();
      expect(correctItem!.textContent).toBe('Option B');
    });

    // Wrong items should not have .correct class
    const allItems = document.querySelectorAll('.answer-list li');
    const wrongItems = Array.from(allItems).filter(li => !li.classList.contains('correct'));
    expect(wrongItems).toHaveLength(2);
  });

  it('applies large font style for emoji-only questions', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: '🎉🎊', answer: 'Party!' },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      const questionDiv = document.querySelector('.quiz-question') as HTMLElement;
      expect(questionDiv).toBeInTheDocument();
      expect(questionDiv.style.fontSize).toBe('6em');
    });
  });

  it('plays answer audio when answer is revealed', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Q', answer: 'A', answerAudio: '/audio/answer.mp3' },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Reveal answer
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);

    await waitFor(() => {
      const playedAudio = audioInstances.find(a => a.src.includes('/audio/answer.mp3'));
      expect(playedAudio).toBeTruthy();
      expect(playedAudio!.play).toHaveBeenCalled();
    });
  });

  it('plays question audio when question has questionAudio', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Q', answer: 'A', questionAudio: '/audio/question.mp3' },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      const playedAudio = audioInstances.find(a => a.src.includes('/audio/question.mp3'));
      expect(playedAudio).toBeTruthy();
      expect(playedAudio!.play).toHaveBeenCalled();
    });
  });

  it('replaces question image with answer image when replaceImage is true', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Q', answer: 'A', questionImage: '/images/question.jpg', answerImage: '/images/answer.jpg', replaceImage: true },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Before reveal: question image shown
    let imgBeforeReveal!: HTMLImageElement;
    await waitFor(() => {
      const img = document.querySelector('.quiz-image') as HTMLImageElement;
      expect(img).toBeInTheDocument();
      expect(img.src).toContain('/images/question.jpg');
      imgBeforeReveal = img;
    });

    // Reveal answer
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);

    // After reveal: image should be swapped to answer image
    await waitFor(() => {
      const imgs = document.querySelectorAll('.quiz-image');
      const questionImg = imgs[0] as HTMLImageElement;
      expect(questionImg.src).toContain('/images/answer.jpg');
    });

    // Flash-free swap: the SAME <img> DOM node is reused (only its `src`
    // changed) rather than remounted to an empty element — keying the image by
    // `questionImage` instead of the shown URL is what guarantees this, so the
    // browser holds the old frame until the answer image decodes.
    const imgAfterReveal = document.querySelector('.quiz-image') as HTMLImageElement;
    expect(imgAfterReveal).toBe(imgBeforeReveal);

    // Answer image should NOT appear separately in the answer box
    const answerBox = document.querySelector('.quiz-answer');
    const answerBoxImgs = answerBox?.querySelectorAll('.quiz-image');
    expect(answerBoxImgs?.length || 0).toBe(0);
  });

  it('hides answer box when replaceImage is true and no answer text', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Q', answer: '', questionImage: '/images/question.jpg', answerImage: '/images/answer.jpg', replaceImage: true },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Reveal answer
    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);

    // Answer box should not be rendered
    await waitFor(() => {
      expect(document.querySelector('.quiz-answer')).not.toBeInTheDocument();
    });
  });

  it('renders Timer when question has timer property', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Timed Q', answer: 'A', timer: 30 },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    // Timer should show "30s" initially
    await waitFor(() => {
      expect(screen.getByText('30')).toBeInTheDocument();
    });
  });

  it('renders color swatches when questionColors is provided', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Color Q', answer: 'A', questionColors: ['#ff0000', '#00ff00', '#0000ff'] },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      const swatches = document.querySelectorAll('.color-swatch');
      expect(swatches).toHaveLength(3);
      expect((swatches[0] as HTMLElement).style.background).toBe('rgb(255, 0, 0)');
      expect((swatches[1] as HTMLElement).style.background).toBe('rgb(0, 255, 0)');
      expect((swatches[2] as HTMLElement).style.background).toBe('rgb(0, 0, 255)');
    });
  });

  it('does not render color swatches when questionColors is absent', async () => {
    const user = userEvent.setup();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      expect(screen.getByText('Example Q')).toBeInTheDocument();
    });
    expect(document.querySelector('.color-swatches')).not.toBeInTheDocument();
  });

  describe('questionImageFullscreen', () => {
    const lightboxImg = () => document.querySelector('#imageLightbox img') as HTMLImageElement | null;
    async function clickNav(user: ReturnType<typeof userEvent.setup>) {
      const div = document.createElement('div');
      document.body.appendChild(div);
      await user.click(div);
      document.body.removeChild(div);
    }

    it('opens the question image in fullscreen as soon as the question appears', async () => {
      const user = userEvent.setup();
      renderQuiz(makeConfig({
        questions: [
          { question: 'Q', answer: 'A', questionImage: '/images/question.jpg', questionImageFullscreen: true },
          { question: 'Q2', answer: 'A2' },
        ],
      }));
      await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
      await advanceToGame(user);

      await waitFor(() => expect(lightboxImg()?.src).toContain('/images/question.jpg'));
    });

    it('does not open fullscreen without the flag', async () => {
      const user = userEvent.setup();
      renderQuiz(makeConfig({
        questions: [
          { question: 'Q', answer: 'A', questionImage: '/images/question.jpg' },
          { question: 'Q2', answer: 'A2' },
        ],
      }));
      await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
      await advanceToGame(user);

      await waitFor(() => expect(document.querySelector('.quiz-image')).toBeInTheDocument());
      expect(lightboxImg()).toBeNull();
    });

    it('without an answer image: first Weiter only closes the overlay, the next reveals; Zurück takes the same steps back', async () => {
      const user = userEvent.setup();
      renderQuiz(makeConfig({
        questions: [
          { question: 'Q', answer: 'A', questionImage: '/images/question.jpg', questionImageFullscreen: true },
          { question: 'Q2', answer: 'A2' },
        ],
      }));
      await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
      await advanceToGame(user);
      await waitFor(() => expect(lightboxImg()).not.toBeNull());

      // First Weiter: overlay closes, answer still hidden.
      await clickNav(user);
      await waitFor(() => expect(lightboxImg()).toBeNull());
      expect(document.querySelector('.quiz-answer')).not.toBeInTheDocument();

      // Second Weiter: answer revealed, overlay stays closed.
      await clickNav(user);
      await waitFor(() => expect(document.querySelector('.quiz-answer')).toBeInTheDocument());
      expect(lightboxImg()).toBeNull();

      // Zurück: the question on the card first, like on the way forward ...
      const pressArrowLeft = () => act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      });
      pressArrowLeft();
      await waitFor(() => expect(document.querySelector('.quiz-answer')).not.toBeInTheDocument());
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      expect(lightboxImg()).toBeNull();

      // ... then the question image in the overlay.
      pressArrowLeft();
      await waitFor(() => expect(lightboxImg()?.src).toContain('/images/question.jpg'));
      expect(screen.getByText('Q')).toBeInTheDocument();
    });

    describe.each([
      ['separate answer image', false],
      ['replaceImage', true],
    ])('with an answer image (%s)', (_label, replaceImage) => {
      const questions = [
        { question: 'Q', answer: 'A', questionImage: '/images/question.jpg', answerImage: '/images/answer.jpg', questionImageFullscreen: true, ...(replaceImage ? { replaceImage: true } : {}) },
        { question: 'Q2', answer: 'A2' },
      ];
      const pressArrowRight = () => act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });

      it('Weiter shows the answer image in the overlay, the next closes it, the next goes on', async () => {
        const user = userEvent.setup();
        renderQuiz(makeConfig({ questions }));
        await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
        await advanceToGame(user);
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/question.jpg'));

        // First Weiter: the answer is revealed and the overlay swaps to the answer image.
        await clickNav(user);
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/answer.jpg'));
        expect(document.querySelector('.quiz-answer') ?? document.querySelector('.quiz-image[src*="answer.jpg"]')).toBeInTheDocument();

        // Second Weiter: only the overlay closes, the question stays.
        await clickNav(user);
        await waitFor(() => expect(lightboxImg()).toBeNull());
        expect(screen.getByText('Q')).toBeInTheDocument();

        // Third Weiter: next question.
        await clickNav(user);
        await waitFor(() => expect(screen.getByText('Q2')).toBeInTheDocument());
        expect(lightboxImg()).toBeNull();
      });

      it('ArrowRight and a click on the overlay take the same steps', async () => {
        const user = userEvent.setup();
        renderQuiz(makeConfig({ questions }));
        await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
        await advanceToGame(user);
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/question.jpg'));

        pressArrowRight();
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/answer.jpg'));

        await user.click(document.getElementById('imageLightbox')!);
        await waitFor(() => expect(lightboxImg()).toBeNull());
        expect(screen.getByText('Q')).toBeInTheDocument();

        pressArrowRight();
        await waitFor(() => expect(screen.getByText('Q2')).toBeInTheDocument());
      });

      it('does not open the answer image in fullscreen once the host closed the overlay', async () => {
        const user = userEvent.setup();
        renderQuiz(makeConfig({ questions }));
        await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
        await advanceToGame(user);
        await waitFor(() => expect(lightboxImg()).not.toBeNull());

        act(() => {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        await waitFor(() => expect(lightboxImg()).toBeNull());

        // Weiter reveals on the card; the overlay stays closed.
        await clickNav(user);
        await waitFor(() => expect(document.querySelector('.quiz-image[src*="answer.jpg"]')).toBeInTheDocument());
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        expect(lightboxImg()).toBeNull();

        // And the next Weiter goes straight to the next question.
        await clickNav(user);
        await waitFor(() => expect(screen.getByText('Q2')).toBeInTheDocument());
      });

      it('Zurück takes the same steps back: answer, answer image, question image, previous answer', async () => {
        const user = userEvent.setup();
        const extra = replaceImage ? { replaceImage: true } : {};
        renderQuiz(makeConfig({
          questions: [
            { question: 'Example Q', answer: 'Example A' },
            { question: 'Q1', answer: 'A1', questionImage: '/images/q1.jpg', answerImage: '/images/a1.jpg', questionImageFullscreen: true, ...extra },
            { question: 'Q2', answer: 'A2', questionImage: '/images/q2.jpg', answerImage: '/images/a2.jpg', questionImageFullscreen: true, ...extra },
          ],
        }));
        await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
        await advanceToGame(user);
        await waitFor(() => expect(screen.getByText('Example Q')).toBeInTheDocument());
        const pressArrowLeft = () => act(() => {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        });
        const cardShowsAnswer = (file: string) => document.querySelector(`.quiz-image[src*="${file}"]`);

        // Forward to the second question's image.
        pressArrowRight(); // example answer
        pressArrowRight(); // Q1 image
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/q1.jpg'));
        pressArrowRight(); // A1 image
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/a1.jpg'));
        pressArrowRight(); // overlay closed
        await waitFor(() => expect(lightboxImg()).toBeNull());
        pressArrowRight(); // Q2 image
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/q2.jpg'));

        // Zurück: Q1's answer on the card, no overlay.
        pressArrowLeft();
        await waitFor(() => expect(cardShowsAnswer('a1.jpg')).toBeInTheDocument());
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        expect(lightboxImg()).toBeNull();

        // Zurück: Q1's answer image in the overlay.
        pressArrowLeft();
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/a1.jpg'));
        expect(cardShowsAnswer('a1.jpg')).toBeInTheDocument();

        // Zurück: Q1's question image in the overlay, the answer is hidden again.
        pressArrowLeft();
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/q1.jpg'));
        expect(cardShowsAnswer('a1.jpg')).not.toBeInTheDocument();

        // Zurück: the answer of the question before.
        pressArrowLeft();
        await waitFor(() => expect(screen.getByText('Example A')).toBeInTheDocument());
        expect(lightboxImg()).toBeNull();

        // And forward again opens Q1's image.
        pressArrowRight();
        await waitFor(() => expect(lightboxImg()?.src).toContain('/images/q1.jpg'));
      });

      it('Zurück does not open the overlay again once the host closed it', async () => {
        const user = userEvent.setup();
        renderQuiz(makeConfig({ questions }));
        await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
        await advanceToGame(user);
        await waitFor(() => expect(lightboxImg()).not.toBeNull());

        act(() => {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        });
        await waitFor(() => expect(lightboxImg()).toBeNull());
        await clickNav(user); // reveal on the card
        await waitFor(() => expect(document.querySelector('.quiz-image[src*="answer.jpg"]')).toBeInTheDocument());

        // Zurück goes straight back to the question on the card.
        act(() => {
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        });
        await waitFor(() => expect(document.querySelector('.quiz-image[src*="question.jpg"]')).toBeInTheDocument());
        await act(async () => { await new Promise(r => setTimeout(r, 50)); });
        expect(lightboxImg()).toBeNull();
      });
    });

    it('stays closed for the question once the host closes it', async () => {
      const user = userEvent.setup();
      renderQuiz(makeConfig({
        questions: [
          { question: 'Q', answer: 'A', questionImage: '/images/question.jpg', questionImageFullscreen: true },
          { question: 'Q2', answer: 'A2' },
        ],
      }));
      await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
      await advanceToGame(user);
      await waitFor(() => expect(lightboxImg()).not.toBeNull());

      act(() => {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      await waitFor(() => expect(lightboxImg()).toBeNull());
      // Give any stray effect a chance to re-open it.
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
      expect(lightboxImg()).toBeNull();
    });

    it('re-opens on the next question that has the flag', async () => {
      const user = userEvent.setup();
      renderQuiz(makeConfig({
        questions: [
          { question: 'Q', answer: 'A', questionImage: '/images/same.jpg', questionImageFullscreen: true },
          { question: 'Q2', answer: 'A2', questionImage: '/images/same.jpg', questionImageFullscreen: true },
          { question: 'Q3', answer: 'A3' },
        ],
      }));
      await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
      await advanceToGame(user);
      await waitFor(() => expect(lightboxImg()).not.toBeNull());

      await clickNav(user); // close overlay
      await clickNav(user); // reveal
      await waitFor(() => expect(document.querySelector('.quiz-answer')).toBeInTheDocument());
      await clickNav(user); // next question (same image)
      await waitFor(() => expect(screen.getByText('Q2')).toBeInTheDocument());
      await waitFor(() => expect(lightboxImg()?.src).toContain('/images/same.jpg'));
    });
  });

  it('renders info subtitle above the question when provided', async () => {
    const user = userEvent.setup();
    const config = makeConfig({
      questions: [
        { question: 'Sort these', answer: 'A', info: 'Reihenfolge' },
        { question: 'Q2', answer: 'A2' },
      ],
    });
    renderQuiz(config);
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      const info = document.querySelector('.quiz-question-info');
      expect(info).toBeInTheDocument();
      expect(info).toHaveTextContent('Reihenfolge');
    });

    const info = document.querySelector('.quiz-question-info') as HTMLElement;
    const question = document.querySelector('.quiz-question') as HTMLElement;
    expect(info.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('does not render info subtitle when info is absent', async () => {
    const user = userEvent.setup();
    renderQuiz();
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);

    await waitFor(() => {
      expect(screen.getByText('Example Q')).toBeInTheDocument();
    });
    expect(document.querySelector('.quiz-question-info')).not.toBeInTheDocument();
  });

  it('resumes at the last question with the answer shown when resumeAtEnd is set', async () => {
    render(
      <MemoryRouter>
        <GameProvider>
          <MusicProvider>
            <SimpleQuiz {...defaultProps} resumeAtEnd config={makeConfig()} />
          </MusicProvider>
        </GameProvider>
      </MemoryRouter>
    );

    // Opens directly in the game phase at the LAST question with its answer
    // revealed — no landing/rules screen, no advancing needed.
    await waitFor(() => {
      expect(screen.getByText('Question 2')).toBeInTheDocument();
      expect(screen.getByText('Answer 2')).toBeInTheDocument();
    });
    expect(screen.getByText('Frage 2 von 2')).toBeInTheDocument();
    expect(screen.queryByText('Test Quiz')).not.toBeInTheDocument(); // not the landing title
  });
});

describe('SimpleQuiz — gmInfo', () => {
  beforeEach(() => {
    gmPayloads.length = 0;
  });

  it('hands gmInfo to the gamemaster payload and never renders it on the show', async () => {
    const user = userEvent.setup();
    renderQuiz(makeConfig({
      questions: [
        { question: 'Example Q', answer: 'Example A', gmInfo: 'Nur für den Host' },
        { question: 'Question 1', answer: 'Answer 1', gmInfo: 'Nur für den Host' },
      ],
    }));
    await waitFor(() => expect(screen.getByText('Test Quiz')).toBeInTheDocument());
    await advanceToGame(user);
    await waitFor(() => expect(screen.getByText('Beispiel Frage')).toBeInTheDocument());

    expect(gmPayloads.some(p => p?.gmInfo === 'Nur für den Host')).toBe(true);

    const div = document.createElement('div');
    document.body.appendChild(div);
    await user.click(div);
    document.body.removeChild(div);
    await waitFor(() => expect(screen.getByText('Example A')).toBeInTheDocument());

    expect(document.body.textContent).not.toContain('Nur für den Host');
  });
});
