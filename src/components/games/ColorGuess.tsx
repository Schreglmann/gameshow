import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GameComponentProps } from './types';
import type { ColorGuessConfig, ColorGuessQuestion, ColorSlice } from '@/types/config';
import type { GamemasterAnswerData } from '@/types/game';
import { toMediaSrc } from '@/utils/assetUrl';
import { useQuestionOrder, type QuestionOrderHandle } from '@/hooks/useQuestionOrder';
import { useLiveQuestionIndex } from '@/hooks/useLiveQuestionIndex';
import { useQuizAutoScroll } from '@/hooks/useQuizAutoScroll';
import { scrollToCardBottom } from '@/utils/scrollToCardAnchor';
import BaseGameWrapper from './BaseGameWrapper';
import { useFullscreen, useRegisterFullscreenMedia } from '@/context/FullscreenContext';
import { paintedImageClickProps } from '@/utils/paintedImageClick';

// ── Pie geometry ──

const PIE_CX = 50;
const PIE_CY = 50;
const PIE_R = 46;
const LABEL_R = 30;
const MIN_LABEL_ANGLE_DEG = 18; // hide label for slices smaller than ~5%

interface Wedge {
  slice: ColorSlice;
  startDeg: number;
  endDeg: number;
  sweepDeg: number;
  pathD: string;
  labelX: number;
  labelY: number;
  labelColor: string;
}

function polar(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function relativeLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 0xff) / 255;
  const g = ((n >> 8) & 0xff) / 255;
  const b = (n & 0xff) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function buildWedges(colors: ColorSlice[]): Wedge[] {
  if (colors.length === 0) return [];

  // A single slice at 100% needs a full circle — SVG arc can't draw 360° in one path,
  // so render it as two half-arcs.
  if (colors.length === 1) {
    const slice = colors[0]!;
    const midTop = polar(PIE_CX, PIE_CY, PIE_R, 0);
    const midBottom = polar(PIE_CX, PIE_CY, PIE_R, 180);
    const d = [
      `M ${midTop.x} ${midTop.y}`,
      `A ${PIE_R} ${PIE_R} 0 1 1 ${midBottom.x} ${midBottom.y}`,
      `A ${PIE_R} ${PIE_R} 0 1 1 ${midTop.x} ${midTop.y}`,
      'Z',
    ].join(' ');
    return [{
      slice,
      startDeg: 0,
      endDeg: 360,
      sweepDeg: 360,
      pathD: d,
      labelX: PIE_CX,
      labelY: PIE_CY,
      labelColor: relativeLuminance(slice.hex) > 0.55 ? '#111' : '#fff',
    }];
  }

  const wedges: Wedge[] = [];
  let cursor = 0;
  for (const slice of colors) {
    const sweep = (slice.percent / 100) * 360;
    const start = cursor;
    const end = cursor + sweep;
    cursor = end;

    const p1 = polar(PIE_CX, PIE_CY, PIE_R, start);
    const p2 = polar(PIE_CX, PIE_CY, PIE_R, end);
    const largeArc = sweep > 180 ? 1 : 0;
    const d = [
      `M ${PIE_CX} ${PIE_CY}`,
      `L ${p1.x} ${p1.y}`,
      `A ${PIE_R} ${PIE_R} 0 ${largeArc} 1 ${p2.x} ${p2.y}`,
      'Z',
    ].join(' ');
    const mid = polar(PIE_CX, PIE_CY, LABEL_R, start + sweep / 2);
    wedges.push({
      slice,
      startDeg: start,
      endDeg: end,
      sweepDeg: sweep,
      pathD: d,
      labelX: mid.x,
      labelY: mid.y,
      labelColor: relativeLuminance(slice.hex) > 0.55 ? '#111' : '#fff',
    });
  }
  return wedges;
}

// ── ColorPie subcomponent ──

interface ColorPieProps {
  colors: ColorSlice[];
  highlightIdx: number | null;
  onHighlight: (idx: number | null) => void;
  /** Extra className merged onto the root SVG — callers use this to override the
   *  default `clamp()` sizing (e.g. small admin preview or modal with a
   *  constrained width). */
  className?: string;
}

export function ColorPie({ colors, highlightIdx, onHighlight, className }: ColorPieProps) {
  const wedges = useMemo(() => buildWedges(colors), [colors]);

  if (wedges.length === 0) {
    return <div className={`color-pie color-pie--empty${className ? ` ${className}` : ''}`}>Keine Farben verfügbar</div>;
  }

  return (
    <svg
      className={`color-pie${className ? ` ${className}` : ''}`}
      viewBox="0 0 100 100"
      role="img"
      aria-label="Farbverteilung"
      onMouseLeave={() => onHighlight(null)}
    >
      {/* Off-white parchment backdrop drawn larger than the pie so dark
          slices stay distinguishable on dark themes (retro, modern-music)
          where the page background would otherwise swallow a black wedge.
          The visible ring also adds clear separation between the chart and
          any backdrop the active theme places behind it. */}
      <circle cx={PIE_CX} cy={PIE_CY} r={PIE_R + 3} fill="#f5f1e8" />
      {wedges.map((w, i) => {
        const isActive = highlightIdx === i;
        return (
          <path
            key={`${w.slice.hex}-${i}`}
            d={w.pathD}
            fill={w.slice.hex}
            stroke="#0008"
            strokeWidth={0.35}
            className={`color-pie__wedge${isActive ? ' color-pie__wedge--active' : ''}`}
            onMouseEnter={() => onHighlight(i)}
            onFocus={() => onHighlight(i)}
            onClick={() => onHighlight(isActive ? null : i)}
            tabIndex={0}
          />
        );
      })}
      {wedges.map((w, i) =>
        w.sweepDeg >= MIN_LABEL_ANGLE_DEG ? (
          <text
            key={`label-${i}`}
            x={w.labelX}
            y={w.labelY}
            textAnchor="middle"
            dominantBaseline="central"
            className="color-pie__label"
            fill={w.labelColor}
          >
            {Math.round(w.slice.percent)}%
          </text>
        ) : null
      )}
    </svg>
  );
}

// ── Main component ──

export default function ColorGuess(props: GameComponentProps) {
  const config = props.config as ColorGuessConfig;
  // Never randomized, but still routed through useQuestionOrder so a live
  // question add/remove keeps the host on the same question.
  // See specs/live-question-order.md.
  const { questions, order } = useQuestionOrder(config.questions || [], false, undefined, props.gameId);
  const totalQuestions = questions.length > 0 ? questions.length - 1 : 0;

  return (
    <BaseGameWrapper
      title={config.title}
      rules={config.rules || ['Ihr seht nur die Farbverteilung eines Bildes — erratet, was zu sehen ist!']}
      totalQuestions={totalQuestions}
      pointSystemEnabled={props.pointSystemEnabled}
      currentIndex={props.currentIndex}
      onAwardPoints={props.onAwardPoints}
      onNextGame={props.onNextGame}
      onPrevGame={props.onPrevGame}
      resumeAtEnd={props.resumeAtEnd}
      order={order}
    >
      {({ onGameComplete, resumeAtEnd, setNavHandler, setBackNavHandler, setGamemasterData, setAnswerRevealed }) => (
        <ColorGuessInner
          questions={questions}
          order={order}
          resumeAtEnd={resumeAtEnd}
          gameTitle={config.title}
          onGameComplete={onGameComplete}
          setNavHandler={setNavHandler}
          setBackNavHandler={setBackNavHandler}
          setGamemasterData={setGamemasterData}
          setAnswerRevealed={setAnswerRevealed}
        />
      )}
    </BaseGameWrapper>
  );
}

interface InnerProps {
  questions: ColorGuessQuestion[];
  order: QuestionOrderHandle;
  resumeAtEnd: boolean;
  gameTitle: string;
  onGameComplete: () => void;
  setNavHandler: (fn: (() => void) | null) => void;
  setBackNavHandler: (fn: (() => boolean) | null) => void;
  setGamemasterData: (data: GamemasterAnswerData | null) => void;
  setAnswerRevealed: (revealed: boolean) => void;
}

function ColorGuessInner({
  questions,
  order,
  resumeAtEnd,
  gameTitle,
  onGameComplete,
  setNavHandler,
  setBackNavHandler,
  setGamemasterData,
  setAnswerRevealed,
}: InnerProps) {
  // Resuming (back-navigation): open at the last question, answer revealed.
  const [qIdx, setQIdx, qKey] = useLiveQuestionIndex(order, resumeAtEnd);
  const [showAnswer, setShowAnswer] = useState(resumeAtEnd);
  const [highlightIdx, setHighlightIdx] = useState<number | null>(null);
  const { open: openLightbox } = useFullscreen();

  const q = questions[qIdx];

  // The image is the answer reveal — only expose it to fullscreen once shown.
  useRegisterFullscreenMedia(showAnswer && q?.image ? { type: 'image', src: q.image } : null);
  const isExample = qIdx === 0;
  const questionLabel = isExample ? 'Beispiel' : `Bild ${qIdx} von ${questions.length - 1}`;
  const colors = q?.colors ?? [];
  const highlightedSlice = highlightIdx !== null ? colors[highlightIdx] : null;

  useEffect(() => {
    if (!q) return;
    const nextQ = questions[qIdx + 1];
    setGamemasterData({
      gameTitle,
      questionNumber: qIdx,
      totalQuestions: questions.length - 1,
      gmInfo: q.gmInfo,
      answer: q.answer,
      nextAnswer: nextQ ? { answer: nextQ.answer } : undefined,
    });
  }, [qIdx, gameTitle, questions, setGamemasterData, q]);

  useEffect(() => {
    setHighlightIdx(null);
  }, [qKey, showAnswer]);

  // Signal answer-reveal so the GM-triggered deadline timer hides immediately.
  useEffect(() => {
    setAnswerRevealed(showAnswer);
  }, [showAnswer, setAnswerRevealed]);

  const handleNext = useCallback(() => {
    if (!showAnswer) {
      setShowAnswer(true);
    } else if (qIdx < questions.length - 1) {
      setQIdx(prev => prev + 1);
      setShowAnswer(false);
    } else {
      onGameComplete();
    }
  }, [showAnswer, qIdx, questions.length, onGameComplete, setQIdx]);

  const handleBack = useCallback((): boolean => {
    if (showAnswer) {
      setShowAnswer(false);
      return true;
    }
    if (qIdx > 0) {
      setQIdx(prev => prev - 1);
      setShowAnswer(true);
      return true;
    }
    return false;
  }, [showAnswer, qIdx, setQIdx]);

  useEffect(() => {
    setNavHandler(handleNext);
    setBackNavHandler(handleBack);
  }, [handleNext, setNavHandler, handleBack, setBackNavHandler]);

  // Scroll the card just below the sticky header when it's taller than the
  // viewport — same behaviour as SimpleQuiz. Disabled on reveal so the
  // scroll-to-bottom below can bring the answer + image into view instead.
  useQuizAutoScroll(qKey, 'top', 'instant', !showAnswer);

  useEffect(() => {
    if (!showAnswer) return;
    const id = setTimeout(scrollToCardBottom, 100);
    return () => clearTimeout(id);
  }, [showAnswer]);

  if (!q) return null;

  return (
    <>
      <h2 className="quiz-question-number">{questionLabel}</h2>

      <div className="color-guess-stage">
        <div className="color-guess-pie-wrap">
          <ColorPie colors={colors} highlightIdx={highlightIdx} onHighlight={setHighlightIdx} />
          <div className="color-guess-tooltip" aria-live="polite">
            {highlightedSlice
              ? `${highlightedSlice.hex} · ${Math.round(highlightedSlice.percent)} %`
              : ' '}
          </div>
        </div>

      </div>

      {showAnswer && (
        <div className="quiz-answer">
          <p>{q.answer}</p>
          <img
            src={toMediaSrc(q.image)}
            alt={q.answer}
            className="quiz-image"
            {...paintedImageClickProps(() => openLightbox({ type: 'image', src: q.image }))}
            onLoad={scrollToCardBottom}
          />
        </div>
      )}
    </>
  );
}
