import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import type { GameComponentProps } from './types';
import type { VideoGuessConfig, VideoGuessQuestion } from '@/types/config';
import type { GamemasterAnswerData } from '@/types/game';
import { useQuestionOrder, type QuestionOrderHandle } from '@/hooks/useQuestionOrder';
import { useLiveQuestionIndex } from '@/hooks/useLiveQuestionIndex';
import { useMusicPlayer } from '@/context/MusicContext';
import { notifyStreamStart, notifyStreamEnd } from '@/services/networkPriority';
import { checkVideoHdr } from '@/services/api';
import { useEnsureSegmentCache } from '@/services/useEnsureSegmentCache';
import { safePlay as safePlayShared } from '@/utils/safePlay';
import { encodeAssetPath, toMediaSrc } from '@/utils/assetUrl';
import { useGmConnected } from '@/hooks/useGmConnected';
import { useQuizAutoScroll } from '@/hooks/useQuizAutoScroll';
import { scrollToCardBottom } from '@/utils/scrollToCardAnchor';
import RetryImage from '@/components/common/RetryImage';
import AssetReloadButton from '@/components/common/AssetReloadButton';
import BaseGameWrapper from './BaseGameWrapper';
import { useFullscreen, useRegisterFullscreenMedia } from '@/context/FullscreenContext';
import { paintedImageClickProps } from '@/utils/paintedImageClick';

export default function VideoGuess(props: GameComponentProps) {
  const config = props.config as VideoGuessConfig;
  const { questions, order } = useQuestionOrder(config.questions || [], config.randomizeQuestions, config.questionLimit, props.gameId);
  const totalQuestions = questions.length > 0 ? questions.length - 1 : 0;
  const music = useMusicPlayer();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Stop video when navigating away
  useEffect(() => {
    return () => {
      videoRef.current?.pause();
    };
  }, []);

  const handleNextShow = () => {
    const video = videoRef.current;
    if (video && !video.paused) {
      video.pause();
    }
    setTimeout(() => music.fadeIn(3000), 500);
  };

  return (
    <BaseGameWrapper
      title={config.title}
      rules={config.rules || ['Erkennt den Film anhand eines kurzen Ausschnittes.']}
      totalQuestions={totalQuestions}
      pointSystemEnabled={props.pointSystemEnabled}
      currentIndex={props.currentIndex}
      onRulesShow={() => music.fadeOut(2000)}
      onNextShow={handleNextShow}
      onAwardPoints={props.onAwardPoints}
      onNextGame={props.onNextGame}
      onPrevGame={props.onPrevGame}
      resumeAtEnd={props.resumeAtEnd}
      order={order}
    >
      {({ onGameComplete, resumeAtEnd, setNavHandler, setBackNavHandler, setGamemasterData, setAnswerRevealed }) => (
        <VideoInner
          questions={questions}
          order={order}
          resumeAtEnd={resumeAtEnd}
          gameTitle={config.title}
          videoRef={videoRef}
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
  questions: VideoGuessQuestion[];
  order: QuestionOrderHandle;
  resumeAtEnd: boolean;
  gameTitle: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  onGameComplete: () => void;
  setNavHandler: (fn: (() => void) | null) => void;
  setBackNavHandler: (fn: (() => boolean) | null) => void;
  setGamemasterData: (data: GamemasterAnswerData | null) => void;
  setAnswerRevealed: (revealed: boolean) => void;
}

/** Compute effective video src and time offsets for a question.
 *  Uses pre-cached endpoints for reliable gameshow playback:
 *  - HDR videos: /videos-sdr/ (tone-mapped segment)
 *  - SDR with time ranges: /videos-compressed/ (re-encoded segment)
 *  - SDR without time ranges: original file (browser picks the default audio track). */
function useEffectiveVideo(q: VideoGuessQuestion | undefined, isHdr: boolean, hdrProbeComplete: boolean) {
  return useMemo(() => {
    if (!q || !hdrProbeComplete) return { src: '', start: 0, questionEnd: undefined as number | undefined, answerEnd: undefined as number | undefined };

    const segStart = q.videoStart ?? 0;
    // Cache ends exactly at the last marker — no trailing buffer. Any content past the
    // marker would be visible when playback overshoots (timeupdate lag, Firefox without
    // rVFC, direct seeks) and that's the content the operator *doesn't* want shown.
    // Every `segEnd` site in the codebase must match this formula, otherwise the cache
    // URL won't match and the server re-encodes against a stale key.
    const segEnd = Math.max(q.videoQuestionEnd ?? segStart, q.videoAnswerEnd ?? 0);
    // Encode each path segment so filenames with `#`, `?`, `&`, etc. don't break
    // the segment-cache URL (a raw `#` truncates the path → 404). See @/utils/assetUrl.
    const videoPath = encodeAssetPath(q.video.replace(/^\/videos\//, ''));
    const trackQuery = q.audioTrack !== undefined ? `track=${q.audioTrack}&` : '';

    if (isHdr) {
      // strict=1: in-game player never triggers live ffmpeg; cache miss → 404 + X-Cache-Status.
      const src = `/videos-sdr/${segStart}/${segEnd}/${videoPath}?${trackQuery}strict=1`;
      return {
        src,
        start: 0,
        questionEnd: q.videoQuestionEnd !== undefined ? q.videoQuestionEnd - segStart : undefined,
        answerEnd: q.videoAnswerEnd !== undefined ? q.videoAnswerEnd - segStart : undefined,
      };
    }

    const hasTimeRange = q.videoQuestionEnd !== undefined || q.videoAnswerEnd !== undefined;
    if (hasTimeRange) {
      const src = `/videos-compressed/${segStart}/${segEnd}/${videoPath}?${trackQuery}strict=1`;
      return {
        src,
        start: 0,
        questionEnd: q.videoQuestionEnd !== undefined ? q.videoQuestionEnd - segStart : undefined,
        answerEnd: q.videoAnswerEnd !== undefined ? q.videoAnswerEnd - segStart : undefined,
      };
    }

    // No time ranges: serve the original file. The browser plays its default audio track;
    // `q.audioTrack` is honoured by the segment encoder when time markers are present but
    // ignored here since whole-film playback with a non-default track isn't supported.
    return { src: `/videos/${videoPath}`, start: q.videoStart ?? 0, questionEnd: q.videoQuestionEnd, answerEnd: q.videoAnswerEnd };
  }, [q, isHdr, hdrProbeComplete]);
}

function VideoInner({ questions, order, resumeAtEnd, gameTitle, videoRef, onGameComplete, setNavHandler, setBackNavHandler, setGamemasterData, setAnswerRevealed }: InnerProps) {
  const gmConnected = useGmConnected();
  // Resuming (back-navigation): open at the last question, answer revealed.
  const [qIdx, setQIdx, qKey] = useLiveQuestionIndex(order, resumeAtEnd);
  // Read through a ref by the play callbacks below so they stay referentially
  // stable — an identity change on a compensating index shift would restart the
  // clip for a question that never moved.
  const qIdxRef = useRef(qIdx);
  qIdxRef.current = qIdx;
  const [showAnswer, setShowAnswer] = useState(resumeAtEnd);
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const { open: openFullscreen } = useFullscreen();
  const [assetFailed, setAssetFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // When navigating back to an already-answered question, play answer segment
  const playAnswerOnLoadRef = useRef(false);
  // HDR detection: set of video paths that are HDR
  const [hdrVideos, setHdrVideos] = useState<Set<string>>(new Set());
  const [hdrProbeComplete, setHdrProbeComplete] = useState(false);
  // Warmup state (0–100 percent during generation, null when cache is ready or no cache
  // needed) is owned by `useEnsureSegmentCache` — see the hook call below. Values flow here
  // and into the progress overlay in the JSX.

  // Probe each unique video path for HDR on mount
  useEffect(() => {
    const paths = [...new Set(questions.map(q => q.video))];
    let active = true;
    Promise.all(paths.map(async p => {
      const isHdr = await checkVideoHdr(p);
      return { path: p, isHdr };
    })).then(results => {
      if (!active) return;
      const hdr = new Set<string>();
      for (const r of results) if (r.isHdr) hdr.add(r.path);
      if (hdr.size > 0) setHdrVideos(hdr);
      setHdrProbeComplete(true);
    }).catch(() => {
      if (active) setHdrProbeComplete(true);
    });
    return () => { active = false; };
  }, [questions]);

  /** Try to play the video with retry + muted-autoplay fallback. */
  const safePlay = useCallback((video: HTMLVideoElement) => {
    void safePlayShared(video, {
      // Streaming segments aren't readable until buffered — wait for canplay.
      waitForReady: true,
      onError: (err, attempt) =>
        console.warn('[asset-resilience] video play failed', { qIdx: qIdxRef.current, attempt, err }),
    });
  }, []);

  const q = questions[qIdx];
  const isExample = qIdx === 0;
  const questionLabel = isExample ? 'Beispiel' : `Clip ${qIdx} von ${questions.length - 1}`;

  useEffect(() => {
    if (!q) return;
    const nextQ = questions[qIdx + 1];
    setGamemasterData({
      gameTitle,
      questionNumber: qIdx,
      totalQuestions: questions.length - 1,
      gmInfo: q.gmInfo,
      question: q.question,
      answer: q.answer,
      answerImage: q.answerImage,
      nextAnswer: nextQ ? { answer: nextQ.answer } : undefined,
    });
  }, [qIdx, gameTitle, questions, q, setGamemasterData]);

  // Reset asset-failure flag on every new question.
  useEffect(() => {
    setAssetFailed(false);
  }, [qKey]);

  // Signal answer-reveal so the GM-triggered deadline timer hides immediately.
  useEffect(() => {
    setAnswerRevealed(showAnswer);
  }, [showAnswer, setAnswerRevealed]);

  const handleAssetReload = useCallback(() => {
    setAssetFailed(false);
    setReloadKey(k => k + 1);
  }, []);

  const isHdr = q ? hdrVideos.has(q.video) : false;
  const ev = useEffectiveVideo(q, isHdr, hdrProbeComplete);

  // The clip is the media throughout; the fullscreen video stays synced to the
  // on-screen player via videoRef. Drives the GM Vollbild toggle.
  useRegisterFullscreenMedia(ev.src ? { type: 'video', src: ev.src, videoRef } : null);

  // Segment-cache readiness for the current question. If the cache is missing we show a
  // progress overlay while `useEnsureSegmentCache` fires the warmup SSE. Only enabled when
  // the effective src is a strict cache URL — clips without markers play the raw file
  // directly (no cache needed).
  const cacheEnabled = !!(q && ev.src.includes('strict=1'));
  const segStart = q?.videoStart ?? 0;
  const segEnd = q ? Math.max(q.videoQuestionEnd ?? segStart, q.videoAnswerEnd ?? 0) : 0;
  const { ready: cacheReady, warmupProgress, warmupError } = useEnsureSegmentCache({
    video: q?.video,
    start: segStart,
    end: segEnd,
    track: q?.audioTrack,
    isHdr,
    enabled: cacheEnabled,
  });

  // Play the question clip
  const playQuestionClip = useCallback(() => {
    const video = videoRef.current;
    if (!video || !q) return;
    video.currentTime = ev.start;
    safePlay(video);
  }, [q, videoRef, ev.start, safePlay]);

  // Pause at the question marker so the host can reveal the answer. Only needed before
  // the reveal — after reveal, the cache ends at the answer marker so playback naturally
  // stops on the marker frame (browser holds the last decoded frame on `ended`). That
  // also means we no longer need `requestVideoFrameCallback` precision, snap-back, or a
  // Firefox fallback: the cache literally cannot contain post-marker content, so a late
  // `timeupdate` pause still lands on a frame from the correct segment.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !q || showAnswer || ev.questionEnd === undefined || ev.answerEnd === undefined) return;
    const threshold = ev.questionEnd;
    const onTimeUpdate = () => {
      if (!video.paused && video.currentTime >= threshold) video.pause();
    };
    video.addEventListener('timeupdate', onTimeUpdate);
    return () => video.removeEventListener('timeupdate', onTimeUpdate);
  }, [q, qIdx, showAnswer, videoRef, ev.questionEnd, ev.answerEnd]);

  // Track loading/buffering state + network priority
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let notified = false;
    const onWaiting = () => setVideoLoading(true);
    const onReady = () => { setVideoLoading(false); setVideoError(null); };
    const onPlay = () => { if (!notified) { notifyStreamStart(); notified = true; } };
    const onPause = () => { if (notified) { notifyStreamEnd(); notified = false; } };
    const onError = () => {
      setVideoLoading(false);
      const e = video.error;
      const code = e?.code ?? 0;
      const detail = e?.message ? ` (${e.message})` : '';
      const msgs: Record<number, string> = {
        1: 'Wiedergabe abgebrochen',
        2: 'Netzwerkfehler beim Laden des Videos',
        3: 'Video konnte nicht dekodiert werden — möglicherweise wird das Format nicht unterstützt',
        4: 'Videoformat wird nicht unterstützt',
      };
      setVideoError((msgs[code] ?? 'Unbekannter Wiedergabefehler') + detail);
    };
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('canplay', onReady);
    video.addEventListener('playing', onReady);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onPause);
    video.addEventListener('error', onError);
    return () => {
      if (notified) notifyStreamEnd();
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('playing', onReady);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onPause);
      video.removeEventListener('error', onError);
    };
  }, [videoRef]);

  // Surface warmup errors as the player's video-error state so the operator sees one
  // consistent message box instead of a silent overlay.
  useEffect(() => {
    if (warmupError) setVideoError(`Cache konnte nicht erzeugt werden: ${warmupError}`);
  }, [warmupError]);

  // When question changes (or warmup finishes): reload the `<source>` and seek to the right
  // timestamp. We intentionally wait until `warmupProgress === null` so the first load is
  // against a populated cache — if we `video.load()` during warmup, the browser would fetch
  // the strict URL and get 404, triggering a `<video>` error.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !q || !ev.src) return;
    // Wait for a POSITIVE readiness signal, not merely "no warmup running".
    // `warmupProgress` is null before the HEAD probe has even answered, so the
    // old check let the very first load fire against the strict URL, take a 404
    // and paint a codec error over what should have been the warmup progress
    // bar. `ready` is only true once the probe found the cache (or the warmup
    // finished, or the probe itself failed and we fall back to trying).
    if (cacheEnabled && !cacheReady) {
      // Clear any stale 404-shaped error so it cannot mask the warmup overlay.
      setVideoError(null);
      return;
    }

    video.pause();
    setVideoError(null);

    const seekAndPlay = () => {
      if (playAnswerOnLoadRef.current) {
        playAnswerOnLoadRef.current = false;
        if (ev.answerEnd) {
          video.currentTime = ev.questionEnd ?? 0;
          safePlay(video);
        }
      } else {
        video.currentTime = ev.start;
        safePlay(video);
      }
    };

    // Register listener BEFORE load() to avoid race with cached metadata.
    video.addEventListener('loadedmetadata', seekAndPlay, { once: true });
    video.load();
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
      video.removeEventListener('loadedmetadata', seekAndPlay);
      seekAndPlay();
    }

    return () => {
      video.removeEventListener('loadedmetadata', seekAndPlay);
      video.pause();
    };
  }, [qKey, ev.src, cacheEnabled, cacheReady]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleNext = useCallback(() => {
    if (!showAnswer) {
      setShowAnswer(true);
      const video = videoRef.current;
      if (video) {
        video.pause();
        // Auto-play answer segment if videoAnswerEnd is set
        if (ev.answerEnd) {
          const qEnd = ev.questionEnd ?? 0;
          // Skip redundant seek when auto-paused at questionEnd — a no-op seek still
          // fires `seeking`/`waiting` and flashes the loading spinner.
          if (Math.abs(video.currentTime - qEnd) > 0.3) {
            video.currentTime = qEnd;
          }
          safePlay(video);
        }
      }
    } else {
      if (qIdx < questions.length - 1) {
        videoRef.current?.pause();
        setQIdx(prev => prev + 1);
        setShowAnswer(false);
      } else {
        videoRef.current?.pause();
        onGameComplete();
      }
    }
  }, [showAnswer, qIdx, questions.length, onGameComplete, ev, videoRef, safePlay, setQIdx]);

  const handleBack = useCallback((): boolean => {
    videoRef.current?.pause();
    if (showAnswer) {
      setShowAnswer(false);
      // Replay question clip when un-revealing
      playQuestionClip();
      return true;
    } else if (qIdx > 0) {
      // Going back to previous question with answer shown — play answer segment
      playAnswerOnLoadRef.current = true;
      setQIdx(prev => prev - 1);
      setShowAnswer(true);
      return true;
    }
    return false;
  }, [showAnswer, qIdx, playQuestionClip, videoRef, setQIdx]);

  useEffect(() => {
    setNavHandler(handleNext);
    setBackNavHandler(handleBack);
  }, [handleNext, setNavHandler, handleBack, setBackNavHandler]);

  // Scroll the card just below the sticky header when it's taller than the
  // viewport (video at 70vh + question text) — same behaviour as SimpleQuiz.
  // Disabled on reveal so the scroll-to-bottom effect below owns the answer view.
  useQuizAutoScroll(qKey, 'top', 'instant', !showAnswer);

  // Scroll to bottom when answer is revealed so the answer text is visible
  useEffect(() => {
    if (!showAnswer) return;
    const id = setTimeout(scrollToCardBottom, 100);
    return () => clearTimeout(id);
  }, [showAnswer]);

  if (!q) return null;

  return (
    <>
      <h2 className="quiz-question-number">{questionLabel}</h2>

      {q.question && <div className="quiz-question">{q.question}</div>}

      <div
        style={{ position: 'relative', width: '100%', maxHeight: '70vh', cursor: 'pointer', borderRadius: '12px', overflow: 'hidden' }}
        onClick={e => { e.stopPropagation(); openFullscreen(); }}
      >
        <video ref={videoRef} disablePictureInPicture preload="auto" style={{ width: '100%', maxHeight: '70vh', display: 'block', pointerEvents: 'none' }}>
          {ev.src && <source src={ev.src} />}
        </video>
        {warmupProgress !== null && !videoError && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.75)', padding: '2rem', gap: '1rem' }}>
            {/* Hardcoded white: this sits on the fixed rgba(0,0,0,0.75) overlay,
                not a themed surface — theme ink would vanish on light themes. */}
            <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: '1.1rem', textAlign: 'center', margin: 0 }}>
              Video-Cache wird erzeugt…
            </p>
            <div style={{ width: 'min(60%, 400px)', height: 'clamp(6px, 0.8vw, 8px)', background: 'rgba(255,255,255,0.12)', borderRadius: 4, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${warmupProgress}%`, background: `linear-gradient(90deg, var(--admin-accent), var(--admin-accent-light))`, borderRadius: 4, transition: 'width 0.3s' }} />
            </div>
            <p style={{ color: 'rgba(255,255,255,0.75)', fontSize: '0.9rem', fontFamily: 'monospace', margin: 0 }}>
              {warmupProgress}%
            </p>
          </div>
        )}
        {videoLoading && warmupProgress === null && !videoError && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
            <div className="video-loading-spinner" />
          </div>
        )}
        {videoError && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.75)', padding: '2rem' }}>
            <p style={{ color: 'var(--error-light)', fontSize: '1.2rem', textAlign: 'center', margin: 0 }}>⚠️ {videoError}</p>
          </div>
        )}
      </div>

      {showAnswer && (
        <div className="quiz-answer">
          <p>{q.answer}</p>
          {q.answerImage && (
            <RetryImage
              key={`${q.answerImage}-${reloadKey}`}
              src={toMediaSrc(q.answerImage)!}
              alt=""
              className="quiz-image"
              {...paintedImageClickProps(() => openFullscreen({ type: 'image', src: q.answerImage! }))}
              style={{ cursor: 'pointer' }}
              onFinalFailure={() => {
                console.warn('[asset-resilience] VideoGuess image final failure', { qIdx, src: q.answerImage });
                setAssetFailed(true);
              }}
            />
          )}
        </div>
      )}

      {assetFailed && !gmConnected && (
        <div className="asset-reload-button-wrap">
          <AssetReloadButton onClick={handleAssetReload} />
        </div>
      )}

    </>
  );
}
