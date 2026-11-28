/**
 * Hover preview of a film stripe (`film-stripe` game): rendered by FilmStripeBar's
 * `renderPreview` in the show and in the admin question form. Lives under `common/` so
 * both bundles share it. See specs/games/film-stripe.md.
 */
import { useState } from 'react';
import { filmStripeStillUrl, filmStripeThumbUrl, formatTimecode, nearestStill, stripeColumnTime } from '@/utils/filmStripePreview';

/** What the preview needs of a stripe — the show's `FilmStripeData` and the admin's
 *  stripe status both have it. */
export interface FilmFramePreviewStripe {
  colors: readonly string[];
  framePositions: readonly number[];
  start: number;
  end: number;
  thumbs?: { width: number; height: number } | null;
  createdAt: string | null;
}

export interface FilmFramePreviewProps {
  /** Video path relative to the videos root (no leading `/videos/`). */
  path: string;
  stripe: FilmFramePreviewStripe;
  /** The hovered colour. */
  index: number;
  /** Extra class on the root (the show's large overlay sizes its caption with it). */
  className?: string;
}

/**
 * The frame colour `index` of a stripe was taken from, next to the colour itself, with
 * its timecode — the hover popover of a film stripe, in the show and in the admin. The
 * frame is a 720p WebP thumbnail, one per colour; on a stripe computed before those existed (or when one
 * cannot be loaded), the nearest still. Never the bare colour in the frame's
 * place: that read as "the preview shows the colour, not the frame".
 */
export default function FilmFramePreview({ path, stripe, index, className }: FilmFramePreviewProps) {
  const count = stripe.colors.length;
  const color = stripe.colors[index] ?? '#000000';
  const time = formatTimecode(stripeColumnTime(index, count, stripe.start, stripe.end));
  const thumbs = stripe.thumbs;
  const [failed, setFailed] = useState(false);
  const still = !thumbs || failed ? nearestStill(index, stripe.framePositions) : -1;
  const src = thumbs && !failed
    ? filmStripeThumbUrl(path, index, stripe.createdAt)
    : still >= 0 ? filmStripeStillUrl(path, still) : null;
  const aspect = thumbs ? `${thumbs.width} / ${thumbs.height}` : '16 / 9';

  return (
    <div className={`film-stripe-frame-preview${className ? ` ${className}` : ''}`} data-testid="film-stripe-frame-preview">
      {src ? (
        <PreviewFrame src={src} alt={thumbs && !failed ? `Bild bei ${time}` : `Nächstes Standbild bei ${time}`} aspect={aspect} onError={thumbs && !failed ? () => setFailed(true) : undefined} />
      ) : (
        <div className="film-stripe-frame-preview__image film-stripe-frame-preview__image--empty" style={{ aspectRatio: aspect }}>
          Kein Bild gespeichert
        </div>
      )}
      <div className="film-stripe-frame-preview__caption">
        <div className="film-stripe-frame-preview__meta">
          <span style={{ fontVariantNumeric: 'tabular-nums' }}>{time}</span>
          <span className="film-stripe-frame-preview__color" title="Die Farbe, die aus diesem Bild berechnet wurde">
            <span className="film-stripe-frame-preview__swatch" style={{ background: color }} />
            {color}
          </span>
        </div>
        {!thumbs && <span className="film-stripe-frame-preview__hint">nächstes Standbild – für das genaue Bild neu berechnen</span>}
        {thumbs && failed && <span className="film-stripe-frame-preview__hint">Vorschaubild nicht ladbar – nächstes Standbild</span>}
      </div>
    </div>
  );
}

/**
 * An image that keeps showing the previous frame until the next one has loaded, so
 * moving along the strip never flashes an empty box. "Bild wird geladen…" only before
 * the first frame has arrived.
 */
function PreviewFrame({ src, alt, aspect, onError }: { src: string; alt: string; aspect: string; onError?: () => void }) {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <div className="film-stripe-frame-preview__image film-stripe-frame-preview__image--empty" style={{ aspectRatio: aspect, position: 'relative', overflow: 'hidden' }}>
      {shown === null && 'Bild wird geladen…'}
      {shown !== null && <img className="film-stripe-frame-preview__frame" src={shown} alt={shown === src ? alt : ''} />}
      {shown !== src && (
        <img
          className="film-stripe-frame-preview__frame film-stripe-frame-preview__frame--next"
          src={src}
          alt={alt}
          onLoad={() => setShown(src)}
          onError={onError}
        />
      )}
    </div>
  );
}
