import { useState, useEffect, useCallback, useRef } from 'react';
import type { GameComponentProps } from './types';
import type { BandleConfig, BandleQuestion } from '@/types/config';
import type { GamemasterAnswerData, GamemasterControl, GamemasterCommand } from '@/types/game';
import { useMusicPlayer } from '@/context/MusicContext';
import { useCoverUrl } from '@/context/AudioCoverMetaContext';
import { useQuestionOrder, type QuestionOrderHandle } from '@/hooks/useQuestionOrder';
import { useLiveQuestionIndex } from '@/hooks/useLiveQuestionIndex';
import { toMediaSrc } from '@/utils/assetUrl';
import { safePlay } from '@/utils/safePlay';
import { watchMediaLoad, MEDIA_SLOW_LOAD_MS } from '@/utils/mediaLoadTimeout';
import { usePreloadAsset } from '@/hooks/usePreloadAsset';
import { useGmConnected } from '@/hooks/useGmConnected';
import { useArrowRightLongPress } from '@/hooks/useArrowRightLongPress';
import { useQuizAutoScroll } from '@/hooks/useQuizAutoScroll';
import RetryImage from '@/components/common/RetryImage';
import AssetReloadButton from '@/components/common/AssetReloadButton';
import BaseGameWrapper from './BaseGameWrapper';
import { useFullscreen, useRegisterFullscreenMedia } from '@/context/FullscreenContext';
import { paintedImageClickProps } from '@/utils/paintedImageClick';

export default function Bandle(props: GameComponentProps) {
  const config = props.config as BandleConfig;
  const { questions, order } = useQuestionOrder(config.questions || [], config.randomizeQuestions, config.questionLimit, props.gameId);
  const totalQuestions = questions.length > 0 ? questions.length - 1 : 0;
  const music = useMusicPlayer();
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const handleNextShow = () => {
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      const startVolume = audio.volume;
      const steps = 40;
      const interval = 2000 / steps;
      let step = 0;
      const timer = setInterval(() => {
        step++;
        audio.volume = Math.max(0, startVolume * (1 - step / steps));
        if (step >= steps) {
          clearInterval(timer);
          audio.pause();
        }
      }, interval);
    }
    setTimeout(() => music.fadeIn(3000), 500);
  };

  return (
    <BaseGameWrapper
      title={config.title}
      rules={config.rules || [
        'Ihr hört einen Song Schicht für Schicht.',
        'Zuerst nur ein Instrument, dann kommen nach und nach weitere dazu.',
        'Wer den Song mit weniger Hinweisen erkennt, gewinnt.',
      ]}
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
      {({ onGameComplete, resumeAtEnd, setNavHandler, setBackNavHandler, setGamemasterData, setGamemasterControls, setCommandHandler, setAnswerRevealed }) => (
        <BandleInner
          questions={questions}
          order={order}
          resumeAtEnd={resumeAtEnd}
          gameTitle={config.title}
          audioRef={audioRef}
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
  questions: BandleQuestion[];
  order: QuestionOrderHandle;
  resumeAtEnd: boolean;
  gameTitle: string;
  audioRef: React.RefObject<HTMLAudioElement | null>;
  onGameComplete: () => void;
  setNavHandler: (fn: (() => void) | null) => void;
  setBackNavHandler: (fn: (() => boolean) | null) => void;
  setGamemasterData: (data: GamemasterAnswerData | null) => void;
  setGamemasterControls: (controls: GamemasterControl[]) => void;
  setCommandHandler: (fn: ((cmd: GamemasterCommand) => void) | null) => void;
  setAnswerRevealed: (revealed: boolean) => void;
}

function BandleInner({ questions, order, resumeAtEnd, gameTitle, audioRef, onGameComplete, setNavHandler, setBackNavHandler, setGamemasterData, setGamemasterControls, setCommandHandler, setAnswerRevealed }: InnerProps) {
  const coverUrl = useCoverUrl();
  const gmConnected = useGmConnected();
  // Resuming (back-navigation): open at the last question with the answer shown
  // and all tracks revealed (mirrors the back-into-previous-question end state).
  const initialIdx = resumeAtEnd ? order.resumeIndex : 0;
  const [qIdx, setQIdx, qKey] = useLiveQuestionIndex(order, resumeAtEnd);
  const [revealedCount, setRevealedCount] = useState(() =>
    resumeAtEnd ? (questions[initialIdx]?.tracks?.length ?? 1) : 1,
  );
  const [showHint, setShowHint] = useState(false);
  const [showAnswer, setShowAnswer] = useState(resumeAtEnd);
  // Set when stepping BACK into an already-answered question, so the load effect
  // resumes on the final track instead of restarting the reveal at track 0.
  const playLastTrackOnLoadRef = useRef(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [activeTrackIndex, setActiveTrackIndex] = useState(resumeAtEnd ? -2 : 0);
  const [assetFailed, setAssetFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const loadedTrackIndexRef = useRef<number>(-1);

  const { open: openFullscreen } = useFullscreen();

  const q = questions[qIdx];

  // Cover art is the answer reveal — expose it to fullscreen only once shown.
  useRegisterFullscreenMedia(showAnswer && q?.answerImage ? { type: 'image', src: q.answerImage } : null);

  const isExample = q?.isExample || qIdx === 0;
  const questionLabel = isExample ? 'Beispiel' : `Song ${qIdx} von ${questions.length - 1}`;
  const tracks = q?.tracks ?? [];
  const totalTracks = tracks.length;
  const hasHint = !!q?.hint && !!q?.hintEnabled;

  // Preload the next track to be revealed + next question's answer image.
  const nextQ = questions[qIdx + 1];
  usePreloadAsset({
    image: nextQ?.answerImage,
    audio: tracks[revealedCount]?.audio ?? nextQ?.tracks?.[0]?.audio,
  });

  // Clear failure flag when moving to a new question.
  useEffect(() => {
    setAssetFailed(false);
  }, [qKey]);

  // The index is read through a ref so these callbacks stay referentially
  // stable — they feed the audio effects, and a callback whose identity changed
  // on every index shift would restart playback for a question that never moved.
  const qIdxRef = useRef(qIdx);
  qIdxRef.current = qIdx;

  const onPlayError = useCallback((err: unknown, attempt: number) => {
    console.warn('[asset-resilience] Bandle play failed', { qIdx: qIdxRef.current, attempt, err });
    if (attempt >= 1) setAssetFailed(true);
  }, []);

  const onImageFailure = useCallback(() => {
    console.warn('[asset-resilience] Bandle image final failure', { qIdx: qIdxRef.current, src: q?.answerImage });
    setAssetFailed(true);
  }, [q?.answerImage]);

  const handleAssetReload = useCallback(() => {
    setAssetFailed(false);
    setReloadKey(k => k + 1);
  }, []);

  useEffect(() => {
    if (!q) return;
    const nextQ = questions[qIdx + 1];
    setGamemasterData({
      gameTitle,
      questionNumber: qIdx,
      totalQuestions: questions.length - 1,
      gmInfo: q.gmInfo,
      answer: q.answer,
      answerImage: q.answerImage,
      nextAnswer: nextQ ? { answer: nextQ.answer } : undefined,
    });
  }, [qIdx, gameTitle, questions, q, setGamemasterData]);

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  // Audio event listeners for timeline
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTimeUpdate = () => setAudioCurrentTime(audio.currentTime);
    const onDuration = () => setAudioDuration(audio.duration || 0);
    const onPlay = () => setAudioPlaying(true);
    const onPause = () => setAudioPlaying(false);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onDuration);
    audio.addEventListener('durationchange', onDuration);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onDuration);
      audio.removeEventListener('durationchange', onDuration);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
    };
  }, [audioRef]);

  // Slow-load watcher for the current track. Replaced on every playTrack().
  const slowLoadCleanupRef = useRef<(() => void) | null>(null);

  // Play audio for a specific track
  const playTrack = useCallback((trackIndex: number) => {
    const audio = audioRef.current;
    if (!audio || !tracks[trackIndex]) return;
    audio.pause();
    audio.src = toMediaSrc(tracks[trackIndex].audio) ?? tracks[trackIndex].audio;
    audio.load();
    slowLoadCleanupRef.current?.();
    slowLoadCleanupRef.current = watchMediaLoad(audio, MEDIA_SLOW_LOAD_MS, () => {
      console.warn('[asset-resilience] Bandle track slow-load timeout', { qIdx, trackIndex, src: tracks[trackIndex]!.audio });
      setAssetFailed(true);
    });
    void safePlay(audio, { onError: onPlayError });
    loadedTrackIndexRef.current = trackIndex;
    setAudioCurrentTime(0);
    setAudioDuration(0);
  }, [audioRef, tracks, onPlayError, qIdx]);

  // Play/pause toggle
  const handlePlayPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void safePlay(audio, { onError: onPlayError });
    } else {
      audio.pause();
    }
  }, [audioRef, onPlayError]);

  // Restart current track
  const handleRestart = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    void safePlay(audio, { onError: onPlayError });
  }, [audioRef, onPlayError]);

  // Click on a track pill
  const handleTrackClick = useCallback((index: number) => {
    if ((showAnswer || showHint) && index >= revealedCount) return;
    if (index < revealedCount) {
      // Revealed track: replay it
      playTrack(index);
      setActiveTrackIndex(index);
    } else {
      // Unrevealed track: reveal up to and including it
      setRevealedCount(index + 1);
      setActiveTrackIndex(index);
      playTrack(index);
    }
  }, [showAnswer, showHint, revealedCount, playTrack]);

  // Seek on progress bar click — must not bubble to track pills
  const handleProgressClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const audio = audioRef.current;
    if (!audio || !audioDuration || audioDuration !== audioDuration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audioDuration;
  }, [audioRef, audioDuration]);

  // When question changes (or reloadKey bumped): reset state and autoplay first track
  useEffect(() => {
    if (!q) return;
    // Back-navigation into an already-answered question lands on the revealed
    // answer with every track unlocked. Unconditionally restarting at track 0
    // here overrode that a tick later — the first snippet blared over the
    // revealed answer and `activeTrackIndex` jumped back to 0. Mirrors
    // AudioGuess's playLongOnLoadRef.
    if (playLastTrackOnLoadRef.current) {
      playLastTrackOnLoadRef.current = false;
      const last = Math.max(0, (q.tracks?.length ?? 1) - 1);
      playTrack(last);
    } else {
      setActiveTrackIndex(0);
      playTrack(0);
    }
    return () => {
      audioRef.current?.pause();
      slowLoadCleanupRef.current?.();
      slowLoadCleanupRef.current = null;
      // Intentionally NOT setting src='' here — see AudioGuess for rationale
      // (Firefox coalesces preload + main fetch; aborting one aborts both).
    };
  }, [qKey, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live edit: if any of the CURRENT question's track URLs change while staying
  // on the same question (a config edit pushed via content-changed, not a
  // navigation), reload the media by reusing the existing reload path. A question
  // CHANGE is a navigation — the load effect above already handles it — so
  // re-baseline without bumping. Keyed on `qKey`, so a live add/remove that only
  // shifts the index still detects a URL edit instead of reading as navigation.
  // See specs/live-config-reload.md and specs/live-question-order.md.
  const currentTrackUrls = tracks.map(t => t.audio).join('|');
  const mediaBaselineRef = useRef<{ qKey: number; urls: string }>({ qKey: -1, urls: '' });
  useEffect(() => {
    const prev = mediaBaselineRef.current;
    if (prev.qKey === qKey && prev.urls !== '' && prev.urls !== currentTrackUrls) {
      setReloadKey(k => k + 1);
    }
    mediaBaselineRef.current = { qKey, urls: currentTrackUrls };
  }, [qKey, currentTrackUrls]);

  // Ensure last track audio is playing (for hint/answer transitions).
  // If a different track is currently loaded, switch to the last track.
  // If the last track is already loaded but paused, resume it.
  // If the last track is already playing, leave it alone so reveal on the
  // last question (or after the hint stage) doesn't restart playback from 0.
  const ensureLastTrackPlaying = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || totalTracks === 0) return;
    const lastIndex = totalTracks - 1;
    if (loadedTrackIndexRef.current !== lastIndex) {
      playTrack(lastIndex);
    } else if (audio.paused) {
      void safePlay(audio, { onError: onPlayError });
    }
  }, [audioRef, playTrack, totalTracks, onPlayError]);

  const revealAnswer = useCallback(() => {
    setShowHint(false);
    setShowAnswer(true);
    setRevealedCount(totalTracks);
    setActiveTrackIndex(-2);
    ensureLastTrackPlaying();
  }, [totalTracks, ensureLastTrackPlaying]);

  const handleNext = useCallback(() => {
    if (!showAnswer && !showHint && revealedCount < totalTracks) {
      // Reveal next track
      const next = revealedCount;
      setRevealedCount(prev => prev + 1);
      setActiveTrackIndex(next);
      playTrack(next);
    } else if (!showAnswer && !showHint && hasHint) {
      // All tracks revealed and hint exists: show hint
      setShowHint(true);
      setActiveTrackIndex(-1);
      ensureLastTrackPlaying();
    } else if (!showAnswer) {
      // Hint shown (or no hint): show answer
      setShowHint(false);
      setShowAnswer(true);
      setActiveTrackIndex(-2);
      ensureLastTrackPlaying();
    } else {
      // Answer shown, move to next question
      if (qIdx < questions.length - 1) {
        audioRef.current?.pause();
        setQIdx(prev => prev + 1);
        setRevealedCount(1);
        setShowHint(false);
        setShowAnswer(false);
      } else {
        onGameComplete();
      }
    }
  }, [showAnswer, showHint, hasHint, revealedCount, totalTracks, qIdx, questions.length, onGameComplete, audioRef, playTrack, ensureLastTrackPlaying, setQIdx]);

  const handleBack = useCallback((): boolean => {
    if (showAnswer) {
      // Back from answer: go to hint if it exists, otherwise just hide answer
      setShowAnswer(false);
      if (hasHint) {
        setShowHint(true);
        setActiveTrackIndex(-1);
      } else {
        setActiveTrackIndex(revealedCount - 1);
      }
      return true;
    } else if (showHint) {
      // Back from hint: go back to all tracks revealed
      setShowHint(false);
      setActiveTrackIndex(revealedCount - 1);
      return true;
    } else if (revealedCount > 1) {
      const target = revealedCount - 2;
      setRevealedCount(prev => prev - 1);
      setActiveTrackIndex(target);
      playTrack(target);
      return true;
    } else if (qIdx > 0) {
      // Go back to previous question with answer shown
      audioRef.current?.pause();
      const prevQ = questions[qIdx - 1];
      playLastTrackOnLoadRef.current = true;
      setQIdx(prev => prev - 1);
      setShowAnswer(true);
      setShowHint(false);
      setRevealedCount(prevQ?.tracks?.length ?? 1);
      setActiveTrackIndex(-2);
      return true;
    }
    return false;
  }, [showAnswer, showHint, hasHint, revealedCount, qIdx, questions, audioRef, playTrack, setQIdx]);

  useEffect(() => {
    setNavHandler(handleNext);
    setBackNavHandler(handleBack);
  }, [handleNext, setNavHandler, handleBack, setBackNavHandler]);

  // Short forward-key tap advances; holding it (OS key-repeat or ≥500 ms) jumps
  // straight to the answer (presenter-only mode). Disabled once the answer is
  // shown so a press falls through to normal navigation. Uses the shared hook so
  // the hold detection stays in sync with Ranking / FourStatements.
  useArrowRightLongPress({
    enabled: !showAnswer,
    onShortPress: handleNext,
    onLongPress: revealAnswer,
  });

  // Broadcast gamemaster controls
  useEffect(() => {
    const controls: GamemasterControl[] = [];

    // Track pills — always clickable so the GM can jump back to any stage.
    const trackButtons = tracks.map((track, i) => ({
      id: `track-${i}`,
      label: `Stufe ${i + 1}${i < revealedCount || showHint || showAnswer ? ` – ${track.label}` : ''}`,
      active: !showHint && !showAnswer && i === activeTrackIndex,
    }));
    if (trackButtons.length > 0) {
      controls.push({ type: 'button-group', id: 'tracks', label: 'Stufen', buttons: trackButtons });
    }

    // Hint + Reveal buttons — always clickable, marked active for the current stage.
    const actionButtons = [];
    if (hasHint) {
      actionButtons.push({
        id: 'bandle-hint',
        label: 'Hinweis',
        active: showHint,
      });
    }
    actionButtons.push({
      id: 'bandle-reveal',
      label: 'Auflösung',
      variant: 'primary' as const,
      active: showAnswer,
    });
    controls.push({ type: 'button-group', id: 'actions', buttons: actionButtons });

    // Audio controls
    controls.push({
      type: 'button-group',
      id: 'audio',
      buttons: [
        { id: 'audio-playpause', label: audioPlaying ? 'Pause' : 'Abspielen' },
        { id: 'audio-restart', label: 'Von vorne' },
      ],
    });

    if (assetFailed) {
      controls.push({ type: 'button', id: 'asset-reload', label: 'Asset neu laden' });
    }

    setGamemasterControls(controls);
  }, [tracks, revealedCount, showAnswer, showHint, hasHint, totalTracks, audioPlaying, assetFailed, setGamemasterControls]);

  // Handle gamemaster commands
  const commandHandlerFn = useCallback((cmd: GamemasterCommand) => {
    const trackMatch = cmd.controlId.match(/^track-(\d+)$/);
    if (trackMatch) {
      // Jump back from hint/answer into a track stage
      const idx = parseInt(trackMatch[1]!, 10);
      if (showAnswer || showHint) {
        setShowAnswer(false);
        setShowHint(false);
        if (idx >= revealedCount) setRevealedCount(idx + 1);
        setActiveTrackIndex(idx);
        playTrack(idx);
      } else {
        handleTrackClick(idx);
      }
    } else if (cmd.controlId === 'nav-forward-long') {
      // Long-press ArrowRight on gamemaster → reveal answer (same as local long-press)
      if (!showAnswer) revealAnswer();
    } else if (cmd.controlId === 'bandle-hint') {
      if (hasHint) {
        setRevealedCount(totalTracks);
        setShowAnswer(false);
        setShowHint(true);
        setActiveTrackIndex(-1);
        ensureLastTrackPlaying();
      }
    } else if (cmd.controlId === 'bandle-reveal') {
      revealAnswer();
    } else if (cmd.controlId === 'audio-playpause') {
      handlePlayPause();
    } else if (cmd.controlId === 'audio-restart') {
      handleRestart();
    } else if (cmd.controlId === 'asset-reload') {
      handleAssetReload();
    }
  }, [handleTrackClick, showAnswer, showHint, revealedCount, totalTracks, hasHint, ensureLastTrackPlaying, revealAnswer, handlePlayPause, handleRestart, playTrack, handleAssetReload]);

  useEffect(() => {
    setCommandHandler(commandHandlerFn);
  }, [commandHandlerFn, setCommandHandler]);

  // Signal answer-reveal so the GM-triggered deadline timer hides immediately.
  useEffect(() => {
    setAnswerRevealed(showAnswer);
  }, [showAnswer, setAnswerRevealed]);

  // Scroll the card just below the sticky header when it overflows (tracks +
  // hint + answer image stack up) — same behaviour as SimpleQuiz. Re-fires on
  // every stage change so each reveal is positioned correctly.
  useQuizAutoScroll(`${qKey}:${revealedCount}:${showHint}:${showAnswer}`);

  if (!q) return null;

  return (
    <>
      <h2 className="quiz-question-number">{questionLabel}</h2>

      {(q.releaseYear || q.clicks || q.difficulty != null) && (
        <div className="bandle-meta">
          {q.releaseYear && <span className="bandle-meta-item"><span className="bandle-meta-label">Erschienen:</span> {q.releaseYear}</span>}
          {q.clicks && <span className="bandle-meta-item"><span className="bandle-meta-label">Klicks:</span> {q.clicks >= 1000 ? `${(q.clicks / 1000).toFixed(1)} Mrd.` : `${q.clicks} Mio.`}</span>}
          {q.difficulty != null && (
            <span className="bandle-meta-item">
              <span className="bandle-meta-label">Schwierigkeit:</span> <span className="bandle-stars">{'★'.repeat(q.difficulty)}{'☆'.repeat(5 - q.difficulty)}</span>
            </span>
          )}
        </div>
      )}

      <audio ref={audioRef} />

      {/* Track progress indicators — clickable */}
      <div className="bandle-tracks">
        {tracks.map((track, i) => {
          const isRevealed = i < revealedCount;
          const isCurrent = i === activeTrackIndex;
          return (
            <div
              key={`${track.audio}-${i}`}
              className={`bandle-track${isRevealed ? ' revealed' : ' hidden'}${isCurrent ? ' active' : ''}${!showAnswer && !showHint ? ' clickable' : ''}`}
              onClick={() => handleTrackClick(i)}
              role="button"
              tabIndex={showAnswer || showHint ? -1 : 0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleTrackClick(i); }}
            >
              <span className="bandle-track-number">Stufe {i + 1}</span>
              <span className="bandle-track-label">{isRevealed ? track.label : '?'}</span>
            </div>
          );
        })}
        {hasHint && (
          <div
            className={`bandle-track bandle-track-hint${showHint || showAnswer ? ` revealed${activeTrackIndex === -1 ? ' active' : ''}` : ' hidden'}`}
            onClick={() => { if (showHint || showAnswer) setActiveTrackIndex(-1); }}
            role="button"
            style={{ cursor: showHint || showAnswer ? 'pointer' : undefined }}
          >
            <span className="bandle-track-number">Stufe {totalTracks + 1}</span>
            <span className="bandle-track-label">Hinweis</span>
            {(showHint || showAnswer) && q?.hint && (
              <div className="bandle-hint-text">{q.hint}</div>
            )}
          </div>
        )}
        <div
          className={`bandle-track bandle-track-answer${showAnswer ? ` revealed${activeTrackIndex === -2 ? ' active' : ''}` : ' hidden'}`}
          onClick={() => revealAnswer()}
          role="button"
          style={{ cursor: 'pointer' }}
          aria-label="Auflösen"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') revealAnswer(); }}
        >
          Auflösung
        </div>
      </div>

      {/* Audio timeline + controls */}
      <div className="bandle-player">
          <div className="bandle-progress" onClick={handleProgressClick}>
            <div
              className="bandle-progress-fill"
              style={{ width: audioDuration > 0 ? `${(audioCurrentTime / audioDuration) * 100}%` : '0%' }}
            />
          </div>
          <div className="audio-controls">
            <button
              className="audio-ctrl-btn"
              onClick={handlePlayPause}
              title={audioPlaying ? 'Pause' : 'Abspielen'}
              aria-label={audioPlaying ? 'Pause' : 'Abspielen'}
            >
              {audioPlaying ? (
                <svg width="8" height="10" viewBox="0 0 12 14" fill="currentColor">
                  <rect x="0" y="0" width="4" height="14" rx="1" />
                  <rect x="8" y="0" width="4" height="14" rx="1" />
                </svg>
              ) : (
                <svg width="8" height="10" viewBox="0 0 12 14" fill="currentColor">
                  <polygon points="0,0 12,7 0,14" />
                </svg>
              )}
            </button>
            <button
              className="audio-ctrl-btn"
              onClick={handleRestart}
              title="Von vorne"
              aria-label="Von vorne abspielen"
            >
              <svg width="10" height="10" viewBox="0 0 14 14" fill="currentColor">
                <rect x="0" y="0" width="2.5" height="14" rx="1" />
                <polygon points="14,0 3,7 14,14" />
              </svg>
            </button>
            <span className="audio-ctrl-divider" />
            <span className="audio-timestamp">
              {formatTime(audioCurrentTime)} / {formatTime(audioDuration)}
            </span>
          </div>
        </div>

      {showAnswer && (
        <div className="quiz-answer">
          <p>{q.answer}</p>
          {q.answerImage && (
            <RetryImage
              key={`${q.answerImage}-${reloadKey}`}
              src={coverUrl(q.answerImage) ?? q.answerImage}
              alt=""
              className="quiz-image"
              {...paintedImageClickProps(() => openFullscreen({ type: 'image', src: q.answerImage! }))}
              style={{ cursor: 'pointer' }}
              onFinalFailure={onImageFailure}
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
