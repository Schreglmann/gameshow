import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { GameComponentProps } from './types';
import type { FourStatementsConfig, FourStatementsQuestion } from '@/types/config';
import type { GamemasterAnswerData, GamemasterCommand, GamemasterControl } from '@/types/game';
import { useQuestionOrder, type QuestionOrderHandle } from '@/hooks/useQuestionOrder';
import { useLiveQuestionIndex } from '@/hooks/useLiveQuestionIndex';
import { useArrowRightLongPress } from '@/hooks/useArrowRightLongPress';
import { useAudioPlaying } from '@/hooks/useAudioPlaying';
import { audioControlGroup, restartTrimmedAudio, toggleTrimmedAudio } from '@/utils/gmAudioControls';
import { toMediaSrc } from '@/utils/assetUrl';
import { safePlay } from '@/utils/safePlay';
import { watchMediaLoad, MEDIA_SLOW_LOAD_MS } from '@/utils/mediaLoadTimeout';
import { useMusicPlayer } from '@/context/MusicContext';
import { fadeAudio } from '@/utils/fadeAudio';
import { scrollToCardBottom } from '@/utils/scrollToCardAnchor';
import BaseGameWrapper from './BaseGameWrapper';
import { useFullscreen, useRegisterFullscreenMedia } from '@/context/FullscreenContext';
import { useCoverUrl } from '@/context/AudioCoverMetaContext';
import { paintedImageClickProps } from '@/utils/paintedImageClick';

export default function FourStatements(props: GameComponentProps) {
  const config = props.config as FourStatementsConfig;
  const music = useMusicPlayer();
  const answerAudioRef = useRef<HTMLAudioElement | null>(null);

  const { questions, order } = useQuestionOrder(config.questions, config.randomizeQuestions, undefined, props.gameId);

  const totalQuestions = questions.length > 0 ? questions.length - 1 : 0;
  // When any question carries answer audio, mute the ambient background music
  // for the duration of the game (same as simple-quiz) and fade it back in on
  // the way out, so the answer track never competes with the playlist.
  const hasAudio = questions.some(q => q.answerAudio);

  return (
    <BaseGameWrapper
      title={config.title}
      rules={config.rules || ['Errate die Lösung anhand von bis zu 4 Hinweisen.']}
      totalQuestions={totalQuestions}
      pointSystemEnabled={props.pointSystemEnabled}
      currentIndex={props.currentIndex}
      onRulesShow={hasAudio ? () => music.fadeOut(2000) : undefined}
      onNextShow={
        hasAudio
          ? () => {
              const audio = answerAudioRef.current;
              answerAudioRef.current = null;
              if (audio) fadeAudio(audio);
              setTimeout(() => music.fadeIn(3000), 500);
            }
          : undefined
      }
      onAwardPoints={props.onAwardPoints}
      onNextGame={props.onNextGame}
      onPrevGame={props.onPrevGame}
      resumeAtEnd={props.resumeAtEnd}
      order={order}
    >
      {({ onGameComplete, resumeAtEnd, setNavHandler, setBackNavHandler, setGamemasterData, setGamemasterControls, setCommandHandler, setAnswerRevealed }) => (
        <CluesInner
          questions={questions}
          order={order}
          resumeAtEnd={resumeAtEnd}
          gameTitle={config.title}
          answerAudioRef={answerAudioRef}
          onGameComplete={onGameComplete}
          setNavHandler={setNavHandler}
          setBackNavHandler={setBackNavHandler}
          setGamemasterData={setGamemasterData}
          setGamemasterControls={setGamemasterControls}
          setCommandHandler={setCommandHandler}
          setAnswerRevealed={setAnswerRevealed}
        />
      )}
    </BaseGameWrapper>
  );
}

interface InnerProps {
  questions: FourStatementsQuestion[];
  order: QuestionOrderHandle;
  resumeAtEnd: boolean;
  gameTitle: string;
  answerAudioRef: React.RefObject<HTMLAudioElement | null>;
  onGameComplete: () => void;
  setNavHandler: (fn: (() => void) | null) => void;
  setBackNavHandler: (fn: (() => boolean) | null) => void;
  setGamemasterData: (data: GamemasterAnswerData | null) => void;
  setGamemasterControls: (controls: GamemasterControl[]) => void;
  setCommandHandler: (fn: ((cmd: GamemasterCommand) => void) | null) => void;
  setAnswerRevealed: (revealed: boolean) => void;
}

function CluesInner({ questions, order, resumeAtEnd, gameTitle, answerAudioRef, onGameComplete, setNavHandler, setBackNavHandler, setGamemasterData, setGamemasterControls, setCommandHandler, setAnswerRevealed }: InnerProps) {
  // Resuming (back-navigation): open at the last question, all clues revealed
  // and the answer shown.
  const lastIdx = resumeAtEnd ? order.resumeIndex : 0;
  const [qIdx, setQIdx, qKey] = useLiveQuestionIndex(order, resumeAtEnd);
  // Read through a ref so the play-error callback stays referentially stable —
  // an identity change on a compensating index shift would restart answer audio.
  const qIdxRef = useRef(qIdx);
  qIdxRef.current = qIdx;
  const [revealedCount, setRevealedCount] = useState(() =>
    resumeAtEnd ? (questions[lastIdx]?.statements ?? []).filter(s => s && s.trim()).length : 0,
  );
  const [showAnswer, setShowAnswer] = useState(resumeAtEnd);

  const answerAudioCleanupRef = useRef<(() => void) | null>(null);
  // The answer-audio element mirrored into state, so the GM audio controls
  // re-render when it starts/stops. Set/cleared together with answerAudioRef.
  const [answerAudioEl, setAnswerAudioEl] = useState<HTMLAudioElement | null>(null);
  const answerAudioPlaying = useAudioPlaying(answerAudioEl);

  const q = questions[qIdx];
  const isExample = qIdx === 0;
  const questionLabel = isExample ? 'Beispiel' : `Frage ${qIdx} von ${questions.length - 1}`;

  const { open: openFullscreen } = useFullscreen();
  const coverUrl = useCoverUrl();
  // The answer image appears only on reveal — expose it to fullscreen then.
  // Pass the raw path; the overlay (Lightbox) encodes it itself.
  useRegisterFullscreenMedia(showAnswer && q?.answerImage ? { type: 'image', src: q.answerImage } : null);
  // Memoised: it is a dependency of the gamemaster-sync effect, and the show
  // re-renders every 100 ms while background music plays.
  const statements = useMemo(() => (q?.statements ?? []).filter(s => s && s.trim()), [q?.statements]);

  useEffect(() => {
    if (!q) return;
    const nextQ = questions[qIdx + 1];
    setGamemasterData({
      gameTitle,
      questionNumber: qIdx,
      totalQuestions: questions.length - 1,
      gmInfo: q.gmInfo,
      question: q.topic,
      answer: q.answer || '—',
      answerImage: q.answerImage,
      // All clues, so the host can read the next one aloud; `revealed` marks the
      // ones already on the projector.
      hintList: statements.map((text, i) => ({ rank: i + 1, text, revealed: i < revealedCount })),
      hintListClickable: true,
      nextAnswer: nextQ ? { question: nextQ.topic, answer: nextQ.answer || '—' } : undefined,
    });
  }, [qIdx, revealedCount, gameTitle, questions, setGamemasterData, q, statements]);

  // Signal answer-reveal so the GM-triggered deadline timer hides immediately.
  useEffect(() => {
    setAnswerRevealed(showAnswer);
  }, [showAnswer, setAnswerRevealed]);

  const onPlayError = useCallback((err: unknown, attempt: number) => {
    console.warn('[asset-resilience] FourStatements answer audio play failed', { qIdx: qIdxRef.current, attempt, err });
  }, []);

  // Auto-play answer audio (e.g. the song in a Songtext quiz) when the answer is
  // revealed. Unlike SimpleQuiz — which keeps the answer audio playing across
  // questions — four-statements stops it as soon as the answer is left (going
  // Back, advancing to the next question, or unmounting), so a guessed song never
  // bleeds into the next clue round.
  useEffect(() => {
    if (!showAnswer || !q?.answerAudio) return;

    answerAudioRef.current?.pause();
    answerAudioCleanupRef.current?.();
    answerAudioCleanupRef.current = null;
    const audio = new Audio(toMediaSrc(q.answerAudio));
    audio.volume = 1;
    answerAudioRef.current = audio;
    setAnswerAudioEl(audio);
    if (q.answerAudioStart !== undefined) {
      audio.currentTime = q.answerAudioStart;
    }
    const answerEndTime = q.answerAudioEnd;
    const answerLoop = q.answerAudioLoop;
    const answerStartTime = q.answerAudioStart;
    const listeners: Array<[string, (e?: Event) => void]> = [];
    if (answerEndTime !== undefined || answerLoop) {
      const onTimeUpdate = () => {
        if (answerEndTime !== undefined && audio.currentTime >= answerEndTime) {
          if (answerLoop) {
            audio.currentTime = answerStartTime ?? 0;
          } else {
            audio.pause();
            audio.currentTime = answerEndTime;
          }
        }
      };
      audio.addEventListener('timeupdate', onTimeUpdate);
      listeners.push(['timeupdate', onTimeUpdate]);
      if (answerLoop) {
        const onEnded = () => {
          audio.currentTime = answerStartTime ?? 0;
          void safePlay(audio, { onError: onPlayError });
        };
        audio.addEventListener('ended', onEnded);
        listeners.push(['ended', onEnded]);
      }
    }
    const stopSlowWatch = watchMediaLoad(audio, MEDIA_SLOW_LOAD_MS, () => {
      console.warn('[asset-resilience] FourStatements answer audio slow-load timeout', { qIdx: qIdxRef.current, src: q.answerAudio });
    });
    answerAudioCleanupRef.current = () => {
      stopSlowWatch();
      for (const [event, fn] of listeners) audio.removeEventListener(event, fn);
    };
    void safePlay(audio, { onError: onPlayError });

    return () => {
      audio.pause();
      answerAudioCleanupRef.current?.();
      answerAudioCleanupRef.current = null;
      if (answerAudioRef.current === audio) answerAudioRef.current = null;
      setAnswerAudioEl(prev => (prev === audio ? null : prev));
    };
  }, [showAnswer, q?.answerAudio, q?.answerAudioStart, q?.answerAudioEnd, q?.answerAudioLoop, qKey, onPlayError, answerAudioRef]);

  const handleNext = useCallback(() => {
    if (revealedCount < statements.length) {
      setRevealedCount(prev => prev + 1);
    } else if (!showAnswer) {
      setShowAnswer(true);
    } else {
      if (qIdx < questions.length - 1) {
        setQIdx(prev => prev + 1);
        setRevealedCount(0);
        setShowAnswer(false);
      } else {
        onGameComplete();
      }
    }
  }, [revealedCount, statements.length, showAnswer, qIdx, questions.length, onGameComplete, setQIdx]);

  const handleBack = useCallback((): boolean => {
    if (showAnswer) {
      setShowAnswer(false);
      return true;
    } else if (revealedCount > 0) {
      setRevealedCount(prev => prev - 1);
      return true;
    } else if (qIdx > 0) {
      const prev = questions[qIdx - 1];
      const prevCount = (prev?.statements ?? []).filter(s => s && s.trim()).length;
      setQIdx(qIdx - 1);
      setRevealedCount(prevCount);
      setShowAnswer(true);
      return true;
    }
    return false;
  }, [showAnswer, revealedCount, qIdx, questions, setQIdx]);

  useEffect(() => {
    setNavHandler(handleNext);
    setBackNavHandler(handleBack);
  }, [handleNext, handleBack, setNavHandler, setBackNavHandler]);

  // Reveal every clue and the answer at once — the jump-to-solution shortcut.
  const revealAll = useCallback(() => {
    setRevealedCount(statements.length);
    setShowAnswer(true);
  }, [statements.length]);

  // Short ArrowRight tap advances one step; holding it (≥500 ms) jumps straight
  // to the full solution (all clues + answer), like Bandle. Disabled once the
  // answer is shown so the key falls through to the normal "next question" nav.
  useArrowRightLongPress({
    enabled: !showAnswer,
    onShortPress: handleNext,
    onLongPress: revealAll,
  });

  const answerAudioActive = showAnswer && answerAudioEl !== null;

  const handleAnswerAudioPlayPause = useCallback(() => {
    const audio = answerAudioRef.current;
    if (!audio) return;
    toggleTrimmedAudio(audio, { start: q?.answerAudioStart, end: q?.answerAudioEnd, onError: onPlayError });
  }, [answerAudioRef, q?.answerAudioStart, q?.answerAudioEnd, onPlayError]);

  const handleAnswerAudioRestart = useCallback(() => {
    const audio = answerAudioRef.current;
    if (!audio) return;
    restartTrimmedAudio(audio, { start: q?.answerAudioStart, onError: onPlayError });
  }, [answerAudioRef, q?.answerAudioStart, onPlayError]);

  // Gamemaster remote: a single "Auflösung" button jumps straight to the full
  // solution (all clues + answer), mirroring Bandle's reveal button. Marked
  // active once the answer is shown. Once the answer audio plays, its
  // play/pause + restart buttons follow.
  useEffect(() => {
    const controls: GamemasterControl[] = [
      {
        type: 'button-group',
        id: 'actions',
        buttons: [
          {
            id: 'four-statements-reveal',
            label: 'Auflösung',
            variant: 'primary',
            active: showAnswer,
          },
        ],
      },
    ];
    if (answerAudioActive) controls.push(audioControlGroup(answerAudioPlaying));
    setGamemasterControls(controls);
  }, [showAnswer, answerAudioActive, answerAudioPlaying, setGamemasterControls]);

  // A long-press ArrowRight on the gamemaster arrives as `nav-forward-long`; the
  // "Auflösung" button arrives as `four-statements-reveal`. Both reveal all.
  // Clicking hint N in the GM card arrives as `hint-<N>`: show exactly hints
  // 1…N and hide the answer again (like ranking's `rank-<N>`).
  const commandHandlerFn = useCallback((cmd: GamemasterCommand) => {
    if (cmd.controlId === 'four-statements-reveal') {
      revealAll();
    } else if (cmd.controlId === 'nav-forward-long' && !showAnswer) {
      revealAll();
    } else if (cmd.controlId === 'audio-playpause') {
      if (answerAudioActive) handleAnswerAudioPlayPause();
    } else if (cmd.controlId === 'audio-restart') {
      if (answerAudioActive) handleAnswerAudioRestart();
    } else {
      const m = cmd.controlId.match(/^hint-(\d+)$/);
      if (!m) return;
      const target = parseInt(m[1]!, 10);
      if (Number.isNaN(target)) return;
      setRevealedCount(Math.max(0, Math.min(statements.length, target)));
      setShowAnswer(false);
    }
  }, [revealAll, showAnswer, statements.length, answerAudioActive, handleAnswerAudioPlayPause, handleAnswerAudioRestart]);

  useEffect(() => {
    setCommandHandler(commandHandlerFn);
  }, [commandHandlerFn, setCommandHandler]);

  useEffect(() => {
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [qKey]);

  // When a new clue is revealed, long clues can push the freshly-shown one below
  // the fold. Scroll to the bottom so the latest clue is always visible. Guarded
  // on `revealedCount > 0` (and !showAnswer) so it never fights the scroll-to-top
  // on question change or the answer-reveal scroll below.
  useEffect(() => {
    if (revealedCount <= 0 || showAnswer) return;
    const timers: number[] = [];
    [0, 80, 200].forEach(delay => {
      timers.push(window.setTimeout(scrollToCardBottom, delay));
    });
    return () => { timers.forEach(clearTimeout); };
  }, [revealedCount, showAnswer]);

  useEffect(() => {
    if (!showAnswer) return;
    // The image inside the answer may not have laid out yet when this effect
    // fires, so the card height would be too small. Retry a handful of times
    // to cover the case where the image's intrinsic size arrives asynchronously.
    const timers: number[] = [];
    [0, 80, 200, 500].forEach(delay => {
      timers.push(window.setTimeout(scrollToCardBottom, delay));
    });
    return () => { timers.forEach(clearTimeout); };
  }, [showAnswer, qKey]);

  if (!q) return null;

  return (
    <>
      <h2 className="quiz-question-number">{questionLabel}</h2>
      <div className="quiz-question">{q.topic}</div>

      <div className="statements-container">
        {statements.slice(0, revealedCount).map((stmt, i) => (
          <div key={`${stmt}-${i}`} className="statement" style={{ cursor: 'default' }}>
            {stmt}
          </div>
        ))}
      </div>

      {showAnswer && (
        <div className="statements-container" style={{ textAlign: 'center', marginTop: 'clamp(6px, 1.2vw, 10px)' }}>
          <div style={{ fontSize: '0.85em', color: 'rgba(74, 222, 128, 0.7)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 'clamp(5px, 1vw, 8px)' }}>
            Lösung
          </div>
          {q.answer && (
            <div
              className="statement"
              style={{
                background: 'rgba(74, 222, 128, 0.2)',
                borderColor: 'rgba(74, 222, 128, 0.7)',
                borderWidth: '2px',
                color: '#4ade80',
                cursor: 'default',
                fontSize: '2em',
                fontWeight: 700,
                textAlign: 'center',
                letterSpacing: '0.02em',
              }}
            >
              {q.answer}
            </div>
          )}
          {q.answerImage && (
            <img
              src={coverUrl(q.answerImage) ?? toMediaSrc(q.answerImage)}
              alt=""
              className="quiz-image"
              style={{ marginTop: 'clamp(10px, 2vw, 16px)', cursor: 'pointer' }}
              {...paintedImageClickProps(() => openFullscreen({ type: 'image', src: q.answerImage! }))}
              onLoad={scrollToCardBottom}
            />
          )}
        </div>
      )}
    </>
  );
}
