import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ResumeOffer } from '@/utils/gamePlaythroughStore';
import '@/styles/resume-offer.css';

/** How long the hint stays on the show. The gamemaster button has no limit. */
export const RESUME_HINT_MS = 10_000;

/**
 * Button text for a resume offer: the question it returns to, the award screen,
 * or just the game for a game without a question order (Quizjagd).
 */
export function resumeOfferLabel(offer: Pick<ResumeOffer, 'phase' | 'cursor'>): string {
  if (offer.phase === 'points') return 'Zurück zur Punktevergabe';
  if (offer.cursor === null) return 'Zurück zum Spiel';
  if (offer.cursor === 0) return 'Zurück zum Beispiel';
  return `Zurück zu Frage ${offer.cursor}`;
}

interface ResumeOfferHintProps {
  offer: Pick<ResumeOffer, 'phase' | 'cursor'>;
  onResume: () => void;
  /** ThemeShowcase: render in place, without the timeout. */
  inline?: boolean;
}

/**
 * Bottom-left card after a reload restarted the current game: "Seite neu
 * geladen" with a button back to where the show was. Hides itself after
 * `RESUME_HINT_MS`; the parent unmounts it once the title screen is left.
 * See specs/crash-recovery.md.
 */
export default function ResumeOfferHint({ offer, onResume, inline = false }: ResumeOfferHintProps) {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (inline) return;
    const id = window.setTimeout(() => setExpired(true), RESUME_HINT_MS);
    return () => window.clearTimeout(id);
  }, [inline]);

  if (expired) return null;

  const card = (
    <div
      className={`resume-offer-hint${inline ? ' resume-offer-hint--inline' : ''}`}
      role="status"
      data-testid="resume-offer-hint"
    >
      <span className="resume-offer-hint__caption">Seite neu geladen</span>
      <button type="button" className="resume-offer-hint__btn" onClick={onResume}>
        {resumeOfferLabel(offer)}
      </button>
      {!inline && (
        <span
          className="resume-offer-hint__bar"
          style={{ animationDuration: `${RESUME_HINT_MS}ms` }}
          aria-hidden="true"
        />
      )}
    </div>
  );
  // Portalled: a transformed game container would otherwise become the
  // containing block of the fixed card.
  return inline ? card : createPortal(card, document.body);
}
