import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import FilmStripeBar, { TOUCH_HOLD_MS, popoverBox } from '@/components/common/FilmStripeBar';

// Hover rules of the film stripe — a mouse hover or click shows the preview; touch
// shows it while a finger holds or slides, a tap pins it. See specs/games/film-stripe.md.

const COLORS = ['#100000', '#200000', '#300000', '#400000'];

function setup() {
  const onHoverChange = vi.fn();
  const utils = render(
    <FilmStripeBar colors={COLORS} onHoverChange={onHoverChange} renderPreview={i => <span data-testid="preview">Bild {i}</span>} />,
  );
  const hover = utils.container.querySelector<HTMLElement>('.film-stripe-hover')!;
  // jsdom has no layout: a stripe 400 px wide, 100 px per colour.
  hover.getBoundingClientRect = () => ({ left: 0, width: 400, top: 300, height: 40, right: 400, bottom: 340, x: 0, y: 300, toJSON: () => ({}) });
  return { ...utils, hover, onHoverChange };
}

const touch = { pointerType: 'touch', pointerId: 7 };

describe('FilmStripeBar hover', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('shows the preview while a mouse hovers and reports each new colour once', () => {
    const { hover, onHoverChange } = setup();
    fireEvent.pointerMove(hover, { clientX: 150, pointerType: 'mouse' });
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 1');
    fireEvent.pointerMove(hover, { clientX: 160, pointerType: 'mouse' });
    fireEvent.pointerMove(hover, { clientX: 350, pointerType: 'mouse' });
    expect(onHoverChange.mock.calls.map(c => c[0])).toEqual([1, 3]);
    fireEvent.pointerLeave(hover, { pointerType: 'mouse' });
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
    expect(onHoverChange).toHaveBeenLastCalledWith(null);
  });

  it('shows the colour under a mouse click', () => {
    const { hover, onHoverChange } = setup();
    fireEvent.pointerDown(hover, { clientX: 250, pointerType: 'mouse' });
    fireEvent.pointerUp(hover, { clientX: 250, pointerType: 'mouse' });
    fireEvent.click(hover);
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 2');
    expect(onHoverChange).toHaveBeenLastCalledWith(2);
  });

  it('keeps a tapped colour open until the next press outside the stripe', () => {
    const onDocClick = vi.fn();
    document.addEventListener('click', onDocClick);
    const { hover, onHoverChange } = setup();
    fireEvent.pointerDown(hover, { clientX: 150, ...touch });
    fireEvent.pointerUp(hover, { clientX: 150, ...touch });
    fireEvent.pointerLeave(hover, touch); // a lifted touch pointer "leaves"
    fireEvent.click(hover);
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 1');
    expect(onDocClick).not.toHaveBeenCalled();

    // A tap on another colour switches to it.
    fireEvent.pointerDown(hover, { clientX: 350, ...touch });
    fireEvent.pointerUp(hover, { clientX: 350, ...touch });
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 3');

    fireEvent.pointerDown(document.body, touch);
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
    expect(onHoverChange.mock.calls.map(c => c[0])).toEqual([1, 3, null]);
    document.removeEventListener('click', onDocClick);
  });

  it('shows the preview when a finger is held, and hides it when lifted', () => {
    vi.useFakeTimers();
    const { hover } = setup();
    fireEvent.pointerDown(hover, { clientX: 250, ...touch });
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(TOUCH_HOLD_MS); });
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 2');
    fireEvent.pointerUp(hover, { clientX: 250, ...touch });
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
  });

  it('scrubs with a sliding finger and swallows the click at the end', () => {
    const onDocClick = vi.fn();
    document.addEventListener('click', onDocClick);
    const { hover, onHoverChange } = setup();
    fireEvent.pointerDown(hover, { clientX: 20, ...touch });
    fireEvent.pointerMove(hover, { clientX: 24, ...touch }); // inside the slop: still a tap
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
    fireEvent.pointerMove(hover, { clientX: 120, ...touch });
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 1');
    fireEvent.pointerMove(hover, { clientX: 330, ...touch });
    expect(screen.getByTestId('preview')).toHaveTextContent('Bild 3');
    fireEvent.pointerUp(hover, { clientX: 330, ...touch });
    fireEvent.click(hover);
    expect(onDocClick).not.toHaveBeenCalled();
    expect(onHoverChange.mock.calls.map(c => c[0])).toEqual([1, 3, null]);
    document.removeEventListener('click', onDocClick);
  });

  it('closes the preview when the browser takes the touch over for scrolling', () => {
    const { hover } = setup();
    fireEvent.pointerDown(hover, { clientX: 20, ...touch });
    fireEvent.pointerMove(hover, { clientX: 120, ...touch });
    fireEvent.pointerCancel(hover, touch);
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
  });

  it('reports "no hover" when it unmounts mid-hover', () => {
    const { hover, onHoverChange, unmount } = setup();
    fireEvent.pointerMove(hover, { clientX: 150, pointerType: 'mouse' });
    unmount();
    expect(onHoverChange).toHaveBeenLastCalledWith(null);
  });

  it("portals the popover to <body>, out of any card's stacking context", () => {
    const { hover, container } = setup();
    fireEvent.pointerMove(hover, { clientX: 150, pointerType: 'mouse' });
    const popover = document.querySelector<HTMLElement>('.film-stripe-hover__popover')!;
    expect(popover.parentElement).toBe(document.body);
    expect(container.contains(popover)).toBe(false);
    expect(popover.style.left).toMatch(/px$/);
  });

  it('places the popover in the viewport: sliding along the stripe, on the roomier side', () => {
    const viewport = { width: 1000, height: 800 };
    const rect = { left: 100, width: 800, top: 600, bottom: 640 };
    const first = popoverBox(rect, 0, 4, viewport, 400, 16 / 9);
    const last = popoverBox(rect, 3, 4, viewport, 400, 16 / 9);
    expect(first).toMatchObject({ side: 'above', width: 400, offset: 800 - 600 + 6 });
    expect(first.left).toBeCloseTo(100 + 0.125 * 400);
    expect(last.left).toBeCloseTo(100 + 0.875 * 400);
    // Near the top of the viewport it opens below, capped at the stripe's width.
    const below = popoverBox({ left: 0, width: 300, top: 50, bottom: 90 }, 1, 4, viewport, 400, 16 / 9);
    expect(below).toMatchObject({ side: 'below', width: 300, offset: 96 });
  });

  it('draws a hover marker driven from outside', () => {
    const { container } = render(<FilmStripeBar colors={COLORS} hoverIndex={2} onHoverChange={() => {}} />);
    const marker = container.querySelector<HTMLElement>('.film-stripe-bar__marker--hover')!;
    expect(marker.style.left).toBe('62.5%');
  });
});
