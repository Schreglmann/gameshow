import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SimpleQuizForm from '@/components/backend/questions/SimpleQuizForm';
import type { SimpleQuizQuestion } from '@/types/config';

vi.mock('@/services/backendApi', () => ({
  fetchAssets: vi.fn().mockResolvedValue({ files: ['Kim Possible.png'], subfolders: [] }),
}));

vi.mock('@/components/backend/ReplaceImageModal', () => ({
  default: ({ target }: { target: string }) => <div data-testid="replace-modal">{target}</div>,
}));

const q1: SimpleQuizQuestion = { question: 'What is 2+2?', answer: '4' };
const q2: SimpleQuizQuestion = { question: 'Capital of France?', answer: 'Paris' };

describe('SimpleQuizForm', () => {
  it('renders empty state with only ghost row when no questions', () => {
    render(<SimpleQuizForm questions={[]} onChange={vi.fn()} />);
    expect(screen.getByText('Neu')).toBeInTheDocument();
    expect(screen.queryByText('#1')).not.toBeInTheDocument();
    expect(screen.queryByText('Beispiel')).not.toBeInTheDocument();
  });

  it('renders question and answer inputs for each question', () => {
    render(<SimpleQuizForm questions={[q1, q2]} onChange={vi.fn()} />);
    expect(screen.getByDisplayValue('What is 2+2?')).toBeInTheDocument();
    expect(screen.getByDisplayValue('4')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Capital of France?')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Paris')).toBeInTheDocument();
  });

  it('renders question numbers', () => {
    render(<SimpleQuizForm questions={[q1, q2]} onChange={vi.fn()} />);
    expect(screen.getByText('Beispiel')).toBeInTheDocument();
    expect(screen.getByText('#1')).toBeInTheDocument();
  });

  it('calls onChange with new question when typing into the ghost row', () => {
    const onChange = vi.fn();
    render(<SimpleQuizForm questions={[q1]} onChange={onChange} />);
    const ghostQuestionInput = screen.getByPlaceholderText(/Neue Frage – einfach hier tippen/);
    fireEvent.change(ghostQuestionInput, { target: { value: 'Brand new' } });
    expect(onChange).toHaveBeenCalledWith([q1, { question: 'Brand new', answer: '' }]);
  });

  it('calls onChange with updated question when question input changes', () => {
    const onChange = vi.fn();
    render(<SimpleQuizForm questions={[{ question: 'Old', answer: 'Ans' }]} onChange={onChange} />);
    const questionInput = screen.getByDisplayValue('Old');
    fireEvent.change(questionInput, { target: { value: 'New' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'New', answer: 'Ans' }]);
  });

  it('calls onChange with updated answer when answer input changes', () => {
    const onChange = vi.fn();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'Old' }]} onChange={onChange} />);
    const answerInput = screen.getByDisplayValue('Old');
    fireEvent.change(answerInput, { target: { value: 'New' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'New' }]);
  });

  it('calls onChange without deleted question when delete is confirmed', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1, q2]} onChange={onChange} />);
    const deleteButtons = screen.getAllByTitle('Löschen');
    await user.click(deleteButtons[0]);
    expect(onChange).toHaveBeenCalledWith([q2]);
  });

  it('does NOT delete when confirm is cancelled', async () => {
    window.confirm = vi.fn(() => false);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={onChange} />);
    await user.click(screen.getByTitle('Löschen'));
    expect(onChange).not.toHaveBeenCalled();
    window.confirm = () => true;
  });

  it('shows optional fields toggle button for each question', () => {
    render(<SimpleQuizForm questions={[q1, q2]} onChange={vi.fn()} />);
    const optButtons = screen.getAllByTitle('Optionen');
    expect(optButtons).toHaveLength(2);
  });

  it('shows optional fields section when toggle is clicked', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
    await user.click(screen.getByTitle('Optionen'));
    expect(screen.getByText('Timer (Sekunden)')).toBeInTheDocument();
    expect(screen.getByText('Bild ersetzen bei Auflösung')).toBeInTheDocument();
    expect(screen.getByText('Mehrzeilige Antwort (eine Zeile pro Abschnitt)')).toBeInTheDocument();
  });

  it('collapses optional fields when toggle is clicked again', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
    const optBtn = screen.getByTitle('Optionen');
    await user.click(optBtn);
    expect(screen.getByText('Timer (Sekunden)')).toBeInTheDocument();
    await user.click(optBtn);
    expect(screen.queryByText('Timer (Sekunden)')).not.toBeInTheDocument();
  });

  it('shows timer input and allows setting timer value', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={onChange} />);
    await user.click(screen.getByTitle('Optionen'));
    const timerInput = screen.getByPlaceholderText('Kein Timer');
    fireEvent.change(timerInput, { target: { value: '30' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', timer: 30 }]);
  });

  it('shows replaceImage checkbox in optional section', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
    await user.click(screen.getByTitle('Optionen'));
    expect(screen.getByText('Bild ersetzen bei Auflösung')).toBeInTheDocument();
  });

  it('updates replaceImage when checkbox is toggled', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={onChange} />);
    await user.click(screen.getByTitle('Optionen'));
    const checkbox = screen.getByRole('checkbox', { name: 'Bild ersetzen bei Auflösung' });
    await user.click(checkbox);
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', replaceImage: true }]);
  });

  describe('questionImageFullscreen', () => {
    const toggle = () => screen.getByRole('checkbox', { name: 'Frage-Bild im Vollbild zeigen' });

    it('sits in the same row as Farben (Hex-Code)', async () => {
      const user = userEvent.setup();
      render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A', questionImage: '/images/q.jpg' }]} onChange={vi.fn()} />);
      await user.click(screen.getByTitle('Optionen'));
      const row = screen.getByText('Farben (Hex-Code)').closest('.full-width');
      expect(row).toContainElement(toggle());
    });

    it('sets the flag when switched on and removes it when switched off', async () => {
      const onChange = vi.fn();
      const user = userEvent.setup();
      const q: SimpleQuizQuestion = { question: 'Q', answer: 'A', questionImage: '/images/q.jpg' };
      const { rerender } = render(<SimpleQuizForm questions={[q]} onChange={onChange} />);
      await user.click(screen.getByTitle('Optionen'));
      await user.click(toggle());
      expect(onChange).toHaveBeenLastCalledWith([{ ...q, questionImageFullscreen: true }]);

      rerender(<SimpleQuizForm questions={[{ ...q, questionImageFullscreen: true }]} onChange={onChange} />);
      await user.click(toggle());
      expect(onChange.mock.calls.at(-1)![0][0]).not.toHaveProperty('questionImageFullscreen');
    });

    it('is disabled without a question image', async () => {
      const user = userEvent.setup();
      render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={vi.fn()} />);
      await user.click(screen.getByTitle('Optionen'));
      expect(toggle()).toBeDisabled();
    });
  });

  it('shows optional indicator when question has optional fields set', () => {
    const qWithOpts: SimpleQuizQuestion = { question: 'Q', answer: 'A', timer: 30 };
    render(<SimpleQuizForm questions={[qWithOpts]} onChange={vi.fn()} />);
    expect(screen.getByTitle('Optionen')).toBeInTheDocument();
  });

  it('renders answerList textarea in optional section', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
    await user.click(screen.getByTitle('Optionen'));
    expect(screen.getByPlaceholderText(/Jede Zeile wird als eigene Zeile/)).toBeInTheDocument();
  });

  it('updates answerList from textarea', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={onChange} />);
    await user.click(screen.getByTitle('Optionen'));
    const textarea = screen.getByPlaceholderText(/Jede Zeile wird als eigene Zeile/);
    fireEvent.change(textarea, { target: { value: 'Line 1\nLine 2' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', answerList: ['Line 1', 'Line 2'] }]);
  });

  it('renders info input only in expanded optional section', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
    expect(screen.queryByPlaceholderText(/Optionaler Hinweis/)).not.toBeInTheDocument();
    await user.click(screen.getByTitle('Optionen'));
    expect(screen.getByPlaceholderText(/Optionaler Hinweis/)).toBeInTheDocument();
  });

  it('updates info when input changes', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={onChange} />);
    await user.click(screen.getByTitle('Optionen'));
    const input = screen.getByPlaceholderText(/Optionaler Hinweis/);
    fireEvent.change(input, { target: { value: 'Reihenfolge' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', info: 'Reihenfolge' }]);
  });

  it('marks the Optionen button as having optional content when info is the only optional field set', () => {
    const qWithInfo: SimpleQuizQuestion = { question: 'Q', answer: 'A', info: 'Reihenfolge' };
    render(<SimpleQuizForm questions={[qWithInfo]} onChange={vi.fn()} />);
    const optBtn = screen.getByTitle('Optionen') as HTMLButtonElement;
    // hasOptional() returning true styles the button with the yellow highlight (234,179,8)
    expect(optBtn.style.background).toContain('234');
  });

  it('renders the GM info field only in the expanded optional section', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
    expect(screen.queryByPlaceholderText(/Nur für den Gamemaster sichtbar/)).not.toBeInTheDocument();
    await user.click(screen.getByTitle('Optionen'));
    expect(screen.getByPlaceholderText(/Nur für den Gamemaster sichtbar/)).toBeInTheDocument();
  });

  it('writes gmInfo when the GM info field changes', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={onChange} />);
    await user.click(screen.getByTitle('Optionen'));
    fireEvent.change(screen.getByPlaceholderText(/Nur für den Gamemaster sichtbar/), { target: { value: 'Auch richtig: Paris' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', gmInfo: 'Auch richtig: Paris' }]);
  });

  it('marks the Optionen button as having optional content when gmInfo is the only optional field set', () => {
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A', gmInfo: 'Notiz' }]} onChange={vi.fn()} />);
    expect((screen.getByTitle('Optionen') as HTMLButtonElement).style.background).toContain('234');
  });

  it('does not strip a trailing question that only has gmInfo', () => {
    const onChange = vi.fn();
    render(<SimpleQuizForm questions={[q1, { question: '', answer: '', gmInfo: 'nur Notiz' }]} onChange={onChange} />);
    fireEvent.change(screen.getByDisplayValue('What is 2+2?'), { target: { value: 'What is 3+3?' } });
    expect(onChange.mock.calls.at(-1)![0]).toHaveLength(2);
  });

  it('renders drag handles for each real question (ghost row has no draggable handle)', () => {
    render(<SimpleQuizForm questions={[q1, q2]} onChange={vi.fn()} />);
    const handles = screen.getAllByTitle('Ziehen zum Sortieren').filter(h => h.getAttribute('draggable') === 'true');
    expect(handles).toHaveLength(2);
  });

  describe('questionColors', () => {
    it('shows Farben section in optional fields', async () => {
      const user = userEvent.setup();
      render(<SimpleQuizForm questions={[q1]} onChange={vi.fn()} />);
      await user.click(screen.getByTitle('Optionen'));
      expect(screen.getByText('Farben (Hex-Code)')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /\+ Farbe/ })).toBeInTheDocument();
    });

    it('adds a default color when + Farbe is clicked', async () => {
      const onChange = vi.fn();
      const user = userEvent.setup();
      render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A' }]} onChange={onChange} />);
      await user.click(screen.getByTitle('Optionen'));
      await user.click(screen.getByRole('button', { name: /\+ Farbe/ }));
      expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', questionColors: ['#ff0000'] }]);
    });

    it('removes a color when ✕ is clicked', async () => {
      const onChange = vi.fn();
      const user = userEvent.setup();
      const q: SimpleQuizQuestion = { question: 'Q', answer: 'A', questionColors: ['#ff0000', '#00ff00'] };
      render(<SimpleQuizForm questions={[q]} onChange={onChange} />);
      await user.click(screen.getByTitle('Optionen'));
      const removeButtons = screen.getAllByTitle('Farbe entfernen');
      await user.click(removeButtons[0]);
      expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', questionColors: ['#00ff00'] }]);
    });

    it('removes questionColors entirely when last color is removed', async () => {
      const onChange = vi.fn();
      const user = userEvent.setup();
      const q: SimpleQuizQuestion = { question: 'Q', answer: 'A', questionColors: ['#ff0000'] };
      render(<SimpleQuizForm questions={[q]} onChange={onChange} />);
      await user.click(screen.getByTitle('Optionen'));
      await user.click(screen.getByTitle('Farbe entfernen'));
      const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0];
      expect(lastCall[0].questionColors).toBeUndefined();
    });

    it('commits valid hex on blur', () => {
      const onChange = vi.fn();
      const q: SimpleQuizQuestion = { question: 'Q', answer: 'A', questionColors: ['#ff0000'] };
      render(<SimpleQuizForm questions={[q]} onChange={onChange} />);
      fireEvent.click(screen.getByTitle('Optionen'));
      const hexInput = screen.getByPlaceholderText('#000000');
      fireEvent.change(hexInput, { target: { value: '#00ff00' } });
      fireEvent.blur(hexInput);
      expect(onChange).toHaveBeenLastCalledWith([{ question: 'Q', answer: 'A', questionColors: ['#00ff00'] }]);
    });

    it('does not save and reverts on invalid hex blur', () => {
      const onChange = vi.fn();
      const q: SimpleQuizQuestion = { question: 'Q', answer: 'A', questionColors: ['#ff0000'] };
      render(<SimpleQuizForm questions={[q]} onChange={onChange} />);
      fireEvent.click(screen.getByTitle('Optionen'));
      const hexInput = screen.getByPlaceholderText('#000000');
      fireEvent.change(hexInput, { target: { value: 'bad' } });
      fireEvent.blur(hexInput);
      // onChange should NOT have been called with invalid value
      const calls = onChange.mock.calls.filter(c => c[0][0].questionColors?.includes('bad'));
      expect(calls).toHaveLength(0);
      // Input should revert to original value
      expect((hexInput as HTMLInputElement).value).toBe('#ff0000');
    });

    it('shows color badge in compact view when colors are set', () => {
      const q: SimpleQuizQuestion = { question: 'Q', answer: 'A', questionColors: ['#ff0000', '#00ff00'] };
      render(<SimpleQuizForm questions={[q]} onChange={vi.fn()} />);
      // Badges are visible in collapsed state
      const badges = document.querySelectorAll('[title="#ff0000"], [title="#00ff00"]');
      expect(badges.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('row thumbnail lightbox: Ersetzen picks a DAM image and sets it on that row', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const questions: SimpleQuizQuestion[] = [
      { question: 'Q1', answer: 'A1' },
      { question: 'Q2', answer: 'A2', answerImage: '/images/Logos/Kim Possible.svg' },
    ];
    render(<SimpleQuizForm questions={questions} onChange={onChange} />);
    await user.click(screen.getByTitle('A-Bild: /images/Logos/Kim Possible.svg'));
    // The lightbox header shows the file name (clickable to rename it).
    expect(screen.getByRole('button', { name: 'Kim Possible.svg' })).toBeInTheDocument();
    // SVGs can't be AI-upscaled.
    expect(screen.queryByRole('button', { name: 'Hochskalieren' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ersetzen' }));
    await user.click(await screen.findByTitle('Kim Possible.png'));
    expect(onChange).toHaveBeenLastCalledWith([
      { question: 'Q1', answer: 'A1' },
      { question: 'Q2', answer: 'A2', answerImage: '/images/Kim Possible.png' },
    ]);
    // The lightbox now shows the picked image.
    expect(screen.getByRole('button', { name: 'Kim Possible.png' })).toBeInTheDocument();
  });

  it('row thumbnail lightbox offers Hochskalieren for a low-resolution raster image', async () => {
    const user = userEvent.setup();
    render(<SimpleQuizForm questions={[{ question: 'Q', answer: 'A', questionImage: '/images/foo.jpg' }]} onChange={vi.fn()} />);
    await user.click(screen.getByTitle('Q-Bild: /images/foo.jpg'));
    const img = document.querySelector('.image-lightbox-body img') as HTMLImageElement;
    Object.defineProperty(img, 'naturalWidth', { value: 640 });
    Object.defineProperty(img, 'naturalHeight', { value: 360 });
    fireEvent.load(img);
    await user.click(screen.getByRole('button', { name: 'Hochskalieren' }));
    expect(screen.getByTestId('replace-modal')).toHaveTextContent('foo.jpg');
  });
});
