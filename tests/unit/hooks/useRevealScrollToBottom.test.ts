import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useRevealScrollToBottom } from '@/hooks/useRevealScrollToBottom';

const VIEWPORT_H = 1080;
const CARD_TOP = 200;

function setCardHeight(height: number) {
  const card = document.querySelector('.quiz-container') as HTMLElement;
  Object.defineProperty(card, 'offsetHeight', { value: height, configurable: true });
}

describe('useRevealScrollToBottom', () => {
  const originalScrollTo = window.scrollTo;
  const originalResizeObserver = globalThis.ResizeObserver;
  let scrollCalls: number[];
  let observers: Array<{ callback: () => void; observed: Element[]; disconnected: boolean }>;

  beforeEach(() => {
    document.body.innerHTML = '<div class="quiz-container"></div>';
    const card = document.querySelector('.quiz-container') as HTMLElement;
    Object.defineProperty(card, 'offsetTop', { value: CARD_TOP, configurable: true });
    Object.defineProperty(card, 'offsetParent', { value: null, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: VIEWPORT_H, configurable: true });

    scrollCalls = [];
    window.scrollTo = ((arg: ScrollToOptions) => {
      scrollCalls.push(arg.top ?? 0);
    }) as typeof window.scrollTo;

    observers = [];
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      private readonly record: (typeof observers)[number];
      constructor(callback: () => void) {
        this.record = { callback, observed: [], disconnected: false };
        observers.push(this.record);
      }
      observe(el: Element) { this.record.observed.push(el); }
      disconnect() { this.record.disconnected = true; }
    };
  });

  afterEach(() => {
    window.scrollTo = originalScrollTo;
    globalThis.ResizeObserver = originalResizeObserver;
    document.body.innerHTML = '';
  });

  it('does nothing while the answer is hidden', () => {
    setCardHeight(1300);
    renderHook(() => useRevealScrollToBottom(false));
    expect(scrollCalls).toEqual([]);
    expect(observers).toEqual([]);
  });

  it('scrolls the card bottom into view on the reveal', () => {
    setCardHeight(1300);
    renderHook(() => useRevealScrollToBottom(true));
    // cardTop + cardH - viewport + 16 = 200 + 1300 - 1080 + 16
    expect(scrollCalls).toEqual([436]);
  });

  it('follows the card when the answer image loads after the reveal', () => {
    // On the reveal the poster has no height yet: the card still fits.
    setCardHeight(700);
    renderHook(() => useRevealScrollToBottom(true));
    expect(scrollCalls).toEqual([0]);

    setCardHeight(1300);
    observers[0].callback();
    expect(scrollCalls).toEqual([0, 436]);
    expect(observers[0].observed).toEqual([document.querySelector('.quiz-container')]);
  });

  it('stops following when the answer is hidden again', () => {
    setCardHeight(1300);
    const { rerender } = renderHook(({ active }) => useRevealScrollToBottom(active), {
      initialProps: { active: true },
    });
    expect(observers[0].disconnected).toBe(false);
    rerender({ active: false });
    expect(observers[0].disconnected).toBe(true);
    expect(scrollCalls).toEqual([436]);
  });
});
