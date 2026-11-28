/**
 * The show's hover preview of a film stripe, large enough for the audience: a centred
 * overlay below the header with the frame a colour came from (the 720p thumbnail,
 * scaled to fit the screen), a thin copy of the stripe with a marker, the timecode
 * and the colour. Opened by a hover on the show's stripe or by the gamemaster hovering
 * the stripe on the GM card (`film-stripe-preview`). Ignores the pointer, so moving
 * along the stripe beneath it keeps working. See specs/games/film-stripe.md.
 */
import { createPortal } from 'react-dom';
import type { CSSProperties } from 'react';
import FilmFramePreview, { type FilmFramePreviewStripe } from './FilmFramePreview';
import FilmStripeBar from './FilmStripeBar';

export interface FilmStripeStagePreviewProps {
  /** Video path relative to the videos root (no leading `/videos/`). */
  path: string;
  stripe: FilmFramePreviewStripe;
  index: number;
  /** Viewport y the overlay starts below (the bottom of the sticky header). */
  top?: number;
  /** Render in place instead of as a fixed overlay on `document.body` (theme showcase). */
  inline?: boolean;
}

export default function FilmStripeStagePreview({ path, stripe, index, top = 0, inline = false }: FilmStripeStagePreviewProps) {
  const aspect = stripe.thumbs ? stripe.thumbs.width / stripe.thumbs.height : 16 / 9;
  const style = { '--film-preview-top': `${Math.max(0, Math.round(top))}px`, '--film-preview-aspect': aspect } as CSSProperties;
  const overlay = (
    <div
      className={`film-stripe-stage-preview${inline ? ' film-stripe-stage-preview--inline' : ''}`}
      style={style}
      data-testid="film-stripe-stage-preview"
    >
      <div className="film-stripe-stage-preview__card">
        <FilmFramePreview path={path} stripe={stripe} index={index} className="film-stripe-frame-preview--stage" />
        <FilmStripeBar colors={stripe.colors} markerIndex={index} className="film-stripe-bar--mini" />
      </div>
    </div>
  );
  return inline ? overlay : createPortal(overlay, document.body);
}
