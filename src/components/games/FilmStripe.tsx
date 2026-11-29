import { useState, useEffect, useCallback } from 'react';
import type { GameComponentProps } from './types';
import type { FilmStripeConfig, FilmStripeQuestion } from '@/types/config';
import type { GamemasterAnswerData, GamemasterCommand } from '@/types/game';
import { useQuestionOrder, type QuestionOrderHandle } from '@/hooks/useQuestionOrder';
import { useLiveQuestionIndex } from '@/hooks/useLiveQuestionIndex';
import { useQuizAutoScroll } from '@/hooks/useQuizAutoScroll';
import { useArrowRightLongPress } from '@/hooks/useArrowRightLongPress';
import { scrollToCardBottom } from '@/utils/scrollToCardAnchor';
import { useFullscreen, useRegisterFullscreenMedia } from '@/context/FullscreenContext';
import RetryImage from '@/components/common/RetryImage';
import FilmStripeBar from '@/components/common/FilmStripeBar';
import FilmStripeStagePreview from '@/components/common/FilmStripeStagePreview';
import { useGmConnected } from '@/hooks/useGmConnected';
import { toMediaSrc } from '@/utils/assetUrl';
import BaseGameWrapper from './BaseGameWrapper';
import { paintedImageClickProps } from '@/utils/paintedImageClick';

const DEFAULT_PROMPT = 'Welcher Film ist das?';
/** Bottom edge of the show's sticky header — the large hover preview opens below it. */
function stickyHeaderBottom(): number {
  return document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
}

export default function FilmStripe(props: GameComponentProps) {
  const config = props.config as FilmStripeConfig;
  const { questions, order } = useQuestionOrder(
    config.questions,
    config.randomizeQuestions,
    config.questionLimit,
    props.gameId,
  );

  const totalQuestions = questions.length > 0 ? questions.length - 1 : 0;

  return (
    <BaseGameWrapper
      title={config.title}
      rules={config.rules || ['Errate den Film anhand seines Farbstreifens.']}
      totalQuestions={totalQuestions}
      pointSystemEnabled={props.pointSystemEnabled}
      currentIndex={props.currentIndex}
      onAwardPoints={props.onAwardPoints}
      onNextGame={props.onNextGame}
      onPrevGame={props.onPrevGame}
      resumeAtEnd={props.resumeAtEnd}
      order={order}
    >
      {({ onGameComplete, resumeAtEnd, setNavHandler, setBackNavHandler, setGamemasterData, setCommandHandler, setAnswerRevealed }) => (
        <FilmStripeInner
          questions={questions}
          order={order}
          resumeAtEnd={resumeAtEnd}
          gameTitle={config.title}
          onGameComplete={onGameComplete}
          setNavHandler={setNavHandler}
          setBackNavHandler={setBackNavHandler}
          setGamemasterData={setGamemasterData}
          setCommandHandler={setCommandHandler}
          setAnswerRevealed={setAnswerRevealed}
        />
      )}
    </BaseGameWrapper>
  );
}

interface InnerProps {
  questions: FilmStripeQuestion[];
  order: QuestionOrderHandle;
  resumeAtEnd: boolean;
  gameTitle: string;
  onGameComplete: () => void;
  setNavHandler: (fn: (() => void) | null) => void;
  setBackNavHandler: (fn: (() => boolean) | null) => void;
  setGamemasterData: (data: GamemasterAnswerData | null) => void;
  setCommandHandler: (fn: ((cmd: GamemasterCommand) => void) | null) => void;
  setAnswerRevealed: (revealed: boolean) => void;
}

function FilmStripeInner({
  questions,
  order,
  resumeAtEnd,
  gameTitle,
  onGameComplete,
  setNavHandler,
  setBackNavHandler,
  setGamemasterData,
  setCommandHandler,
  setAnswerRevealed,
}: InnerProps) {
  const [qIdx, setQIdx, qKey] = useLiveQuestionIndex(order, resumeAtEnd);
  const [showAnswer, setShowAnswer] = useState(resumeAtEnd);
  const { open: openLightbox } = useFullscreen();
  /** Colour hovered on the show's own stripe, and the one the gamemaster hovers on the
   *  GM card (`film-stripe-preview`). Either opens the large preview once the answer is
   *  revealed — before, a frame would give the film away; the own hover wins. */
  const [ownHover, setOwnHover] = useState<number | null>(null);
  const [gmHover, setGmHover] = useState<number | null>(null);
  const gmConnected = useGmConnected();

  const q = questions[qIdx];
  const stripe = q?.stripe;
  const previewEnabled = showAnswer && Boolean(stripe);

  // Keyed on qKey, not qIdx: with a live edit the same position can become a
  // different film, and a preview left open would show the previous one's frame.
  // See specs/live-question-order.md. Hiding the answer again closes it too.
  useEffect(() => {
    setOwnHover(null);
    setGmHover(null);
  }, [qKey, showAnswer]);

  // A gamemaster that drops off while hovering never sends its "pointer left".
  useEffect(() => {
    if (!gmConnected) setGmHover(null);
  }, [gmConnected]);

  const isExample = qIdx === 0;
  const questionLabel = isExample ? 'Beispiel' : `Film ${qIdx} von ${questions.length - 1}`;
  const prompt = q?.question || DEFAULT_PROMPT;

  useRegisterFullscreenMedia(showAnswer && q?.answerImage ? { type: 'image', src: q.answerImage } : null);

  useEffect(() => {
    if (!q) return;
    const nextQ = questions[qIdx + 1];
    setGamemasterData({
      gameTitle,
      questionNumber: qIdx,
      totalQuestions: questions.length - 1,
      gmInfo: q.gmInfo,
      question: prompt,
      answer: q.answer,
      answerImage: q.answerImage,
      // The GM card draws the stripe too; after the reveal, hovering it previews
      // frames on the show.
      filmStripe: q.stripe ? { ...q.stripe, video: q.video.replace(/^\/?videos\//, '') } : undefined,
      nextAnswer: nextQ
        ? { question: nextQ.question || DEFAULT_PROMPT, answer: nextQ.answer, image: nextQ.answerImage }
        : undefined,
    });
  }, [qIdx, gameTitle, questions, setGamemasterData, q, prompt]);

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
  }, [handleNext, handleBack, setNavHandler, setBackNavHandler]);

  const reveal = useCallback(() => setShowAnswer(true), []);

  // A tap reveals the answer; holding ArrowRight (≥500 ms) reveals it too, once —
  // key repeat must not run on into the next film. Disabled once the answer is shown,
  // so the key falls through to the normal "next film" navigation.
  useArrowRightLongPress({
    enabled: !showAnswer,
    onShortPress: handleNext,
    onLongPress: reveal,
  });

  const commandHandlerFn = useCallback((cmd: GamemasterCommand) => {
    // No own reveal button: the GM's "Weiter" already reveals first (handleNext).
    if (cmd.controlId === 'nav-forward-long' && !showAnswer) {
      reveal();
    } else if (cmd.controlId === 'film-stripe-preview') {
      // Ignored until the answer is revealed: a frame would give the film away.
      const index = typeof cmd.value === 'string' && cmd.value !== '' ? Number(cmd.value) : NaN;
      const valid = previewEnabled && Number.isInteger(index) && index >= 0 && index < (stripe?.colors.length ?? 0);
      setGmHover(valid ? index : null);
    }
  }, [reveal, showAnswer, previewEnabled, stripe]);

  useEffect(() => {
    setCommandHandler(commandHandlerFn);
  }, [commandHandlerFn, setCommandHandler]);

  useQuizAutoScroll(qKey, 'top', 'instant', !showAnswer);

  useEffect(() => {
    if (showAnswer) scrollToCardBottom();
  }, [showAnswer]);

  if (!q) return null;

  const previewIndex = previewEnabled ? (ownHover ?? gmHover) : null;

  return (
    <>
      <h2 className="quiz-question-number">{questionLabel}</h2>
      {q.info && <div className="quiz-question-info">{q.info}</div>}
      <div className="quiz-question">{prompt}</div>

      <div className="film-stripe-stage">
        {stripe ? (
          <FilmStripeBar
            colors={stripe.colors}
            onHoverChange={previewEnabled ? setOwnHover : undefined}
            hoverIndex={previewEnabled ? previewIndex : undefined}
          />
        ) : (
          <div className="film-stripe-missing" role="status">
            Für diesen Film wurde noch kein Farbstreifen berechnet.
          </div>
        )}
      </div>

      {stripe && previewIndex !== null && (
        <FilmStripeStagePreview
          path={q.video.replace(/^\/?videos\//, '')}
          stripe={stripe}
          index={previewIndex}
          top={stickyHeaderBottom()}
        />
      )}

      {showAnswer && (
        <div className="quiz-answer">
          <p>{q.answer}</p>
          {q.answerImage && (
            <RetryImage
              key={q.answerImage}
              src={toMediaSrc(q.answerImage) ?? q.answerImage}
              alt=""
              className="quiz-image"
              {...paintedImageClickProps(() => openLightbox({ type: 'image', src: q.answerImage! }))}
            />
          )}
        </div>
      )}
    </>
  );
}
