import type { MouseEvent } from 'react';

/**
 * Click target limited to the pixels an `<img>` actually paints.
 *
 * An `object-fit: contain` image can be wider or taller than its picture —
 * SVG quiz images are stretched to `width: 100%` so they scale up, and the
 * picture is then letterboxed inside that box. A plain `onClick` makes the
 * empty bars beside the picture open fullscreen too.
 */

/** The rectangle (viewport coordinates) the picture occupies inside `img`. */
export function paintedImageRect(img: HTMLImageElement): { left: number; top: number; width: number; height: number } {
  const box = img.getBoundingClientRect();
  const fit = getComputedStyle(img).objectFit;
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  // Unknown ratio (not loaded yet, or an SVG without one) or a fit that fills
  // the box: the whole box is the picture.
  if (!nw || !nh || !box.width || !box.height || (fit !== 'contain' && fit !== 'scale-down')) {
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }
  let scale = Math.min(box.width / nw, box.height / nh);
  // `scale-down` never enlarges. getBoundingClientRect includes the hover
  // transform, so compare against the layout size, not the visual one.
  if (fit === 'scale-down' && img.offsetWidth) scale = Math.min(scale, (box.width / img.offsetWidth));
  const width = nw * scale;
  const height = nh * scale;
  // object-position defaults to centered, which every quiz image uses.
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

export function isOnPaintedImage(img: HTMLImageElement, clientX: number, clientY: number): boolean {
  const r = paintedImageRect(img);
  return clientX >= r.left && clientX <= r.left + r.width && clientY >= r.top && clientY <= r.top + r.height;
}

/**
 * `onClick` + `onMouseMove` for an image that opens something on click: the
 * handler runs, and the pointer cursor shows, only over the painted picture.
 * Clicks on the empty bars fall through like a click on the card.
 */
export function paintedImageClickProps(onOpen: () => void) {
  return {
    onClick: (e: MouseEvent<HTMLImageElement>) => {
      if (isOnPaintedImage(e.currentTarget, e.clientX, e.clientY)) onOpen();
    },
    onMouseMove: (e: MouseEvent<HTMLImageElement>) => {
      e.currentTarget.style.cursor = isOnPaintedImage(e.currentTarget, e.clientX, e.clientY) ? 'pointer' : 'default';
    },
  };
}
