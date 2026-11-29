import { describe, it, expect, vi } from 'vitest';
import type { MouseEvent } from 'react';
import { isOnPaintedImage, paintedImageClickProps, paintedImageRect } from '@/utils/paintedImageClick';

/** A 1000×400 box holding a 4:3 picture (natural 800×600) with object-fit: contain. */
function makeImg(objectFit = 'contain', natural = { w: 800, h: 600 }): HTMLImageElement {
  const img = document.createElement('img');
  img.style.objectFit = objectFit;
  Object.defineProperty(img, 'naturalWidth', { value: natural.w });
  Object.defineProperty(img, 'naturalHeight', { value: natural.h });
  Object.defineProperty(img, 'offsetWidth', { value: 1000 });
  img.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 400, right: 1000, bottom: 400, x: 0, y: 0, toJSON: () => ({}) });
  document.body.appendChild(img);
  return img;
}

function click(img: HTMLImageElement, x: number, y: number) {
  return { currentTarget: img, clientX: x, clientY: y } as unknown as MouseEvent<HTMLImageElement>;
}

describe('paintedImageRect', () => {
  it('centers a contained picture inside a wider box', () => {
    // scale = min(1000/800, 400/600) = 2/3 → 533.33 × 400, centered horizontally
    const r = paintedImageRect(makeImg());
    expect(r.width).toBeCloseTo(533.33, 1);
    expect(r.height).toBeCloseTo(400);
    expect(r.left).toBeCloseTo(233.33, 1);
    expect(r.top).toBeCloseTo(0);
  });

  it('uses the whole box when the natural size is unknown', () => {
    const r = paintedImageRect(makeImg('contain', { w: 0, h: 0 }));
    expect(r).toEqual({ left: 0, top: 0, width: 1000, height: 400 });
  });

  it('uses the whole box for a fit that fills it', () => {
    const r = paintedImageRect(makeImg('fill'));
    expect(r).toEqual({ left: 0, top: 0, width: 1000, height: 400 });
  });
});

describe('paintedImageClickProps', () => {
  it('opens only for clicks on the picture, not the letterbox bars', () => {
    const img = makeImg();
    const onOpen = vi.fn();
    const props = paintedImageClickProps(onOpen);

    props.onClick(click(img, 100, 200)); // left bar
    props.onClick(click(img, 900, 200)); // right bar
    expect(onOpen).not.toHaveBeenCalled();

    props.onClick(click(img, 500, 200)); // picture
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('shows the pointer cursor only over the picture', () => {
    const img = makeImg();
    const props = paintedImageClickProps(() => {});
    props.onMouseMove(click(img, 100, 200));
    expect(img.style.cursor).toBe('default');
    props.onMouseMove(click(img, 500, 200));
    expect(img.style.cursor).toBe('pointer');
  });

  it('isOnPaintedImage includes the picture edges', () => {
    const img = makeImg();
    expect(isOnPaintedImage(img, 234, 0)).toBe(true);
    expect(isOnPaintedImage(img, 232, 0)).toBe(false);
  });
});
