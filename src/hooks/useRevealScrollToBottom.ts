import { useEffect } from 'react';
import { scrollToCardBottom } from '@/utils/scrollToCardAnchor';

// While `active` (the answer is revealed), keep the bottom of the `.quiz-container`
// card in view: scroll once on the reveal and again whenever the card's height
// changes. A single scroll on the reveal is not enough for an answer with an image —
// the image has no height until it has loaded, so the card still fits at that moment
// and grows past the viewport afterwards.
//
// Pair it with `useQuizAutoScroll(qKey, 'top', 'instant', !active)`, which owns the
// scroll position before the reveal.
export function useRevealScrollToBottom(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    scrollToCardBottom();
    const card = document.querySelector('.quiz-container');
    if (!card) return;
    const observer = new ResizeObserver(scrollToCardBottom);
    observer.observe(card);
    return () => observer.disconnect();
  }, [active]);
}
