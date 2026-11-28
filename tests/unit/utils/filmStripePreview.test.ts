import { describe, it, expect } from 'vitest';
import { formatTimecode, nearestStill, stripeColumnTime } from '@/utils/filmStripePreview';
import { previewPlacement, stripeIndexAt } from '@/components/common/FilmStripeBar';

describe('filmStripePreview', () => {
  it('places each colour at the midpoint of its slice of the sampled window', () => {
    expect(stripeColumnTime(0, 4, 100, 500)).toBe(150);
    expect(stripeColumnTime(3, 4, 100, 500)).toBe(450);
  });

  it('formats a timecode with hours only when there are any', () => {
    expect(formatTimecode(0)).toBe('0:00');
    expect(formatTimecode(59.9)).toBe('0:59');
    expect(formatTimecode(754)).toBe('12:34');
    expect(formatTimecode(5025)).toBe('1:23:45');
    expect(formatTimecode(Number.NaN)).toBe('0:00');
  });

  it('picks the closest still, the earlier one on a tie', () => {
    expect(nearestStill(7, [0, 5, 10])).toBe(1);
    expect(nearestStill(8, [0, 5, 10])).toBe(2);
    expect(nearestStill(239, [0, 5, 235])).toBe(2);
    expect(nearestStill(3, [])).toBe(-1);
  });

  it('maps a pointer position to the colour under it, clamped to the stripe', () => {
    const rect = { left: 100, width: 200 };
    expect(stripeIndexAt(100, rect, 4)).toBe(0);
    expect(stripeIndexAt(199, rect, 4)).toBe(1);
    expect(stripeIndexAt(300, rect, 4)).toBe(3);
    expect(stripeIndexAt(50, rect, 4)).toBe(0);
    expect(stripeIndexAt(150, { left: 0, width: 0 }, 4)).toBe(0);
  });
});

describe('previewPlacement', () => {
  it('opens above when there is more room above, and fits the image into it', () => {
    // 412 px above a stripe on a 1080 px screen: 400 px of room, minus the caption.
    expect(previewPlacement({ top: 412, bottom: 693 }, 1080, 16 / 9)).toEqual({ side: 'above', maxWidth: Math.floor((400 - 60) * 16 / 9) });
  });

  it('opens below when that side has more room', () => {
    expect(previewPlacement({ top: 100, bottom: 140 }, 900, 2)).toEqual({ side: 'below', maxWidth: Math.floor((900 - 140 - 12 - 60) * 2) });
  });

  it('never shrinks below a usable width', () => {
    expect(previewPlacement({ top: 20, bottom: 780 }, 800, 16 / 9).maxWidth).toBe(120);
  });
});

describe('previewPlacement under a sticky header', () => {
  it('counts the room above from the bottom of the header', () => {
    // Stripe at 412 px, header down to 113 px: 287 px left above, the 387 px below win.
    expect(previewPlacement({ top: 412, bottom: 693 }, 1080, 16 / 9, 113).side).toBe('below');
    expect(previewPlacement({ top: 412, bottom: 693 }, 1200, 16 / 9, 113)).toEqual({ side: 'below', maxWidth: Math.floor((1200 - 693 - 12 - 60) * 16 / 9) });
  });
});
