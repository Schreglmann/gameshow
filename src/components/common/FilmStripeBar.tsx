/**
 * The colour stripe of the `film-stripe` game type ("Filmstreifen"): one vertical
 * line per sampled moment of a film, left to right in film order.
 *
 * A pure function of its props, so the show, the gamemaster, the admin preview and the
 * theme showcase draw the same picture. Lives under `common/` so the admin form can
 * import it without pulling BaseGameWrapper into the admin bundle.
 *
 * Drawn as SVG rects on a viewBox one unit per colour, stretched to the box with
 * `preserveAspectRatio="none"` — sharp at any size, and no canvas to redraw on
 * resize. See src/styles/game.css and specs/games/film-stripe.md.
 *
 * Hover: with `renderPreview` and/or `onHoverChange` the stripe follows the pointer —
 * a thin marker on the hovered colour, a popover with whatever `renderPreview` renders
 * for it, and every change reported to `onHoverChange`. A mouse shows it on hover and on
 * a click; touch shows it while a finger holds or slides on the stripe, and a tap keeps
 * it open until the next tap elsewhere (see the hover rules in the spec).
 *
 * The popover is portaled to `document.body` with fixed positioning: inside the admin
 * question card (its own stacking context) the next card was painted over it.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MouseEvent, PointerEvent, ReactNode } from 'react';

export interface FilmStripeBarProps {
  /** One CSS colour per moment, in film order. */
  colors: readonly string[];
  /** A position marker as an index into `colors` (the large preview's frame); omitted = no marker. */
  markerIndex?: number;
  /** Merged onto the stripe element, so a caller can override the default sizing. */
  className?: string;
  /** Turns on the hover popover: rendered next to the stripe for the hovered colour. */
  renderPreview?: (index: number) => ReactNode;
  /** Turns on hover tracking and reports the hovered colour (null = none) on every change. */
  onHoverChange?: (index: number | null) => void;
  /** Hover marker driven from outside (the show: its own pointer or the gamemaster's).
   *  Overrides the stripe's own pointer for the marker; `undefined` = use the pointer. */
  hoverIndex?: number | null;
  /** Width of the popover in px (the thumbnail width), capped at the stripe's width. Default 480. */
  previewWidth?: number;
  /** Width / height of the preview image, so the popover can shrink to the room it has. Default 16:9. */
  previewAspect?: number;
  /** Viewport y below which the popover must stay — the bottom of a sticky header that
   *  would cover it. Read on every pointer move. Default 0 (the viewport's top). */
  previewTopInset?: () => number;
}

/** Height of the popover besides its image: padding plus the caption (timecode, note). */
const PREVIEW_CHROME_PX = 60;
/** Gap between popover and stripe, and kept free at the viewport edge. */
const PREVIEW_GAP_PX = 6;
/** A finger held this long on the stripe shows the preview without moving. */
export const TOUCH_HOLD_MS = 250;
/** A finger that slides further than this shows the preview at once (a scrub, not a tap). */
const TOUCH_SLOP_PX = 8;

/**
 * Where the hover popover goes and how wide it may be. It opens on the side of the
 * stripe with more room in the viewport (above unless that is the smaller side), and
 * its image shrinks until the popover fits there.
 */
export function previewPlacement(
  rect: { top: number; bottom: number },
  viewportHeight: number,
  aspect: number,
  topInset = 0,
): { side: 'above' | 'below'; maxWidth: number } {
  const above = rect.top - Math.max(0, topInset) - 2 * PREVIEW_GAP_PX;
  const below = viewportHeight - rect.bottom - 2 * PREVIEW_GAP_PX;
  const side = above >= below ? 'above' : 'below';
  const room = Math.max(above, below) - PREVIEW_CHROME_PX;
  return { side, maxWidth: Math.max(120, Math.floor(room * aspect)) };
}

/** Index of the colour under `clientX` on a stripe of `count` colours. */
export function stripeIndexAt(clientX: number, rect: { left: number; width: number }, count: number): number {
  if (rect.width <= 0 || count <= 0) return 0;
  const i = Math.floor(((clientX - rect.left) / rect.width) * count);
  return Math.max(0, Math.min(count - 1, i));
}

/** Where the fixed popover sits in the viewport, in px. */
interface PopoverBox {
  side: 'above' | 'below';
  left: number;
  width: number;
  /** `top` when below the stripe, `bottom` (from the viewport's bottom edge) when above. */
  offset: number;
}

interface HoverState {
  index: number;
  box: PopoverBox;
}

/** The popover's box for colour `index` of `count` on a stripe at `rect`: left-aligned
 *  at the stripe's left end, right-aligned at its right end, sliding in between. */
export function popoverBox(
  rect: { left: number; top: number; bottom: number; width: number },
  index: number,
  count: number,
  viewport: { width: number; height: number },
  previewWidth: number,
  aspect: number,
  topInset = 0,
): PopoverBox {
  const { side, maxWidth } = previewPlacement(rect, viewport.height, aspect, topInset);
  const width = Math.max(0, Math.min(previewWidth, rect.width, maxWidth));
  const center = (index + 0.5) / count;
  const left = rect.left + center * (rect.width - width);
  const maxLeft = Math.max(PREVIEW_GAP_PX, viewport.width - width - PREVIEW_GAP_PX);
  return {
    side,
    width,
    left: Math.max(PREVIEW_GAP_PX, Math.min(maxLeft, left)),
    offset: side === 'above' ? viewport.height - rect.top + PREVIEW_GAP_PX : rect.bottom + PREVIEW_GAP_PX,
  };
}

/** The finger currently on the stripe. */
interface TouchState {
  pointerId: number;
  startX: number;
  lastX: number;
  timer: ReturnType<typeof setTimeout> | null;
  shown: boolean;
}

export default function FilmStripeBar({
  colors, markerIndex, className, renderPreview, onHoverChange, hoverIndex,
  previewWidth = 480, previewAspect = 16 / 9, previewTopInset,
}: FilmStripeBarProps) {
  const [hover, setHover] = useState<HoverState | null>(null);
  /** A tap opened the preview: it stays after the finger lifts, until a tap elsewhere. */
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const touchRef = useRef<TouchState | null>(null);
  /** A touch that showed a preview ends in a click the show must not see. */
  const swallowClickRef = useRef(false);
  const reportedRef = useRef<number | null>(null);
  const onHoverChangeRef = useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;

  // Leaving the screen while hovering (next film, game change) un-hovers, so a
  // listener — the gamemaster's preview on the show — does not keep a stale frame.
  useEffect(() => () => {
    if (touchRef.current?.timer) clearTimeout(touchRef.current.timer);
    if (reportedRef.current !== null) onHoverChangeRef.current?.(null);
  }, []);

  // A tapped preview closes with the next press outside the stripe.
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: Event): void => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setPinned(false);
      setHover(null);
      if (reportedRef.current !== null) {
        reportedRef.current = null;
        onHoverChangeRef.current?.(null);
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [pinned]);

  // The popover is fixed in the viewport: follow the stripe when the page (or a
  // scrolling pane around it) scrolls or the window resizes while it is open.
  const hoverIndexOwn = hover?.index ?? null;
  const layoutRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (hoverIndexOwn === null) return;
    const relayout = (): void => layoutRef.current();
    window.addEventListener('scroll', relayout, { capture: true, passive: true });
    window.addEventListener('resize', relayout);
    return () => {
      window.removeEventListener('scroll', relayout, { capture: true });
      window.removeEventListener('resize', relayout);
    };
  }, [hoverIndexOwn]);

  const count = colors.length;
  if (count === 0) return null;
  const interactive = Boolean(renderPreview || onHoverChange);
  const hasMarker = markerIndex !== undefined && markerIndex >= 0 && markerIndex < count;
  const ownIndex = hover && hover.index < count ? hover.index : null;
  const shownHover = hoverIndex !== undefined ? hoverIndex : ownIndex;
  const columnCenter = (i: number): number => ((i + 0.5) / count) * 100;

  const report = (index: number | null): void => {
    if (reportedRef.current === index) return;
    reportedRef.current = index;
    onHoverChangeRef.current?.(index);
  };

  const boxFor = (rect: DOMRect, index: number): PopoverBox => popoverBox(
    rect, index, count, { width: window.innerWidth, height: window.innerHeight },
    previewWidth, previewAspect, previewTopInset?.(),
  );

  const showAt = (clientX: number): void => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const index = stripeIndexAt(clientX, rect, count);
    setHover({ index, box: boxFor(rect, index) });
    report(index);
  };

  layoutRef.current = () => {
    const el = rootRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setHover(h => (h ? { index: h.index, box: boxFor(rect, h.index) } : h));
  };

  const hide = (): void => {
    setHover(null);
    setPinned(false);
    report(null);
  };

  /** The finger lifted (`tap`) or the browser took the touch over for scrolling. */
  const endTouch = (tap: boolean): void => {
    const t = touchRef.current;
    if (!t) return;
    if (t.timer) clearTimeout(t.timer);
    touchRef.current = null;
    if (tap && !t.shown) {
      // A tap: show that colour and keep it open after the finger is gone.
      showAt(t.startX);
      setPinned(true);
      swallowClickRef.current = true;
      return;
    }
    if (t.shown) swallowClickRef.current = true;
    hide();
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType !== 'touch') {
      showAt(e.clientX);
      return;
    }
    const t = touchRef.current;
    if (!t || t.pointerId !== e.pointerId) return;
    t.lastX = e.clientX;
    if (!t.shown && Math.abs(e.clientX - t.startX) < TOUCH_SLOP_PX) return;
    if (t.timer) { clearTimeout(t.timer); t.timer = null; }
    t.shown = true;
    showAt(e.clientX);
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType !== 'touch') {
      // A click shows the colour under the pointer, like a hover.
      showAt(e.clientX);
      return;
    }
    setPinned(false);
    if (touchRef.current?.timer) clearTimeout(touchRef.current.timer);
    swallowClickRef.current = false;
    const t: TouchState = { pointerId: e.pointerId, startX: e.clientX, lastX: e.clientX, timer: null, shown: false };
    t.timer = setTimeout(() => {
      if (touchRef.current !== t) return;
      t.timer = null;
      t.shown = true;
      showAt(t.lastX);
    }, TOUCH_HOLD_MS);
    touchRef.current = t;
  };

  const onPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'touch') endTouch(true);
  };

  const onPointerCancel = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.pointerType === 'touch') endTouch(false);
  };

  const onPointerLeave = (e: PointerEvent<HTMLDivElement>): void => {
    // A touch pointer "leaves" right after it lifts; that is not leaving the stripe.
    if (e.pointerType === 'touch') endTouch(false);
    else hide();
  };

  const onClickCapture = (e: MouseEvent<HTMLDivElement>): void => {
    if (!swallowClickRef.current) return;
    swallowClickRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  const bar = (
    <div
      className={`film-stripe-bar${className ? ` ${className}` : ''}`}
      role="img"
      aria-label={`Farbstreifen eines Films aus ${count} Farben`}
    >
      <svg
        className="film-stripe-bar__colors"
        viewBox={`0 0 ${count} 1`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {colors.map((color, i) => (
          // A hair wider than one unit: neighbouring rects otherwise leave a
          // sub-pixel seam where the page shows through.
          <rect key={i} x={i} y={0} width={i === count - 1 ? 1 : 1.05} height={1} fill={color} />
        ))}
      </svg>
      {hasMarker && (
        <div
          className="film-stripe-bar__marker"
          style={{ left: `${columnCenter(markerIndex)}%` }}
        />
      )}
      {shownHover !== null && shownHover >= 0 && shownHover < count && (
        <div className="film-stripe-bar__marker film-stripe-bar__marker--hover" style={{ left: `${columnCenter(shownHover)}%` }} />
      )}
    </div>
  );

  if (!interactive) return bar;

  const box = hover?.box;
  return (
    <div
      ref={rootRef}
      className="film-stripe-hover"
      onPointerMove={onPointerMove}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onClickCapture={onClickCapture}
      onContextMenu={e => e.preventDefault()}
    >
      {bar}
      {renderPreview && ownIndex !== null && box && createPortal(
        <div
          className={`film-stripe-hover__popover film-stripe-hover__popover--${box.side}`}
          style={{
            left: `${box.left}px`,
            width: `${box.width}px`,
            ...(box.side === 'above' ? { bottom: `${box.offset}px` } : { top: `${box.offset}px` }),
          }}
        >
          {renderPreview(ownIndex)}
        </div>,
        document.body,
      )}
    </div>
  );
}
