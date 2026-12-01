import { useMemo, useEffect } from 'react';
import type { SimpleQuizQuestion } from '@/types/config';
import { useCoverUrl } from '@/context/AudioCoverMetaContext';
import RetryImage from '@/components/common/RetryImage';
import { useFullscreen, useRegisterFullscreenMedia } from '@/context/FullscreenContext';
import { scrollToCardBottom } from '@/utils/scrollToCardAnchor';
import { paintedImageClickProps } from '@/utils/paintedImageClick';

interface Props {
  question: SimpleQuizQuestion;
  questionLabel: string;
  showAnswer: boolean;
  audioCurrentTime: number;
  audioDuration: number;
  audioPlaying: boolean;
  onAudioPlayPause: () => void;
  onAudioRestart: () => void;
  /** Fired when an answer/question image gives up after all retries. */
  onAssetFailure?: () => void;
}

function formatTime(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, '0')}`;
}

export default function QuizQuestionView({
  question: q,
  questionLabel,
  showAnswer,
  audioCurrentTime,
  audioDuration,
  audioPlaying,
  onAudioPlayPause,
  onAudioRestart,
  onAssetFailure,
}: Props) {
  const { open: openLightbox } = useFullscreen();
  const coverUrl = useCoverUrl();

  // The image that is currently the focus on screen: the answer image once
  // revealed (unless it replaces the question image in place), otherwise the
  // question-area image (which itself swaps to the answer on a `replaceImage`
  // reveal). Drives both the on-show click and the gamemaster Vollbild toggle.
  const shownQuestionImage = showAnswer && q.replaceImage && q.answerImage ? q.answerImage : q.questionImage;
  const fullscreenSrc = showAnswer && q.answerImage && !q.replaceImage
    ? q.answerImage
    : q.questionImage
      ? shownQuestionImage
      : undefined;
  // `questionImageFullscreen` asks for the question image to open in the overlay
  // as soon as the question appears — question phase only. The answer image
  // never opens the overlay by itself: with one, the reveal keeps an overlay
  // that is still open (`advanceInOverlay`) and it then shows the answer image;
  // `backInOverlay` on the answer image is the same step for "Zurück".
  const overlayFlow = !!q.questionImageFullscreen && !!q.questionImage;
  const autoOpen = overlayFlow && !showAnswer;
  const advanceInOverlay = autoOpen && !!q.answerImage;
  const backInOverlay = overlayFlow && showAnswer && !!q.answerImage;
  useRegisterFullscreenMedia(fullscreenSrc ? { type: 'image', src: fullscreenSrc, autoOpen, advanceInOverlay, backInOverlay } : null);

  const isEmojiOnly = useMemo(() => {
    const stripped = q.question.replace(/[\s\uFE0F]/g, '');
    const emojiRegex = /^[\p{Emoji_Presentation}\p{Extended_Pictographic}\p{Emoji_Modifier}0-9*#\u20E3\u200D]+$/u;
    return emojiRegex.test(stripped);
  }, [q.question]);

  useEffect(() => {
    if (!showAnswer) return;
    const id = setTimeout(scrollToCardBottom, 100);
    return () => clearTimeout(id);
  }, [showAnswer]);

  return (
    <>
      <h2 className="quiz-question-number">{questionLabel}</h2>

      {q.info && <div className="quiz-question-info">{q.info}</div>}

      {q.question && (
        <div
          className="quiz-question"
          style={isEmojiOnly ? { fontSize: '6em', lineHeight: 1.2 } : undefined}
        >
          {q.question}
        </div>
      )}

      {q.questionAudio && audioDuration > 0 && (
        <div className="audio-controls">
          <span className="audio-timestamp">
            {formatTime(Math.max(0, audioCurrentTime - (q.questionAudioStart ?? 0)))} / {formatTime(Math.max(0, (q.questionAudioEnd ?? audioDuration) - (q.questionAudioStart ?? 0)))}
          </span>
          <span className="audio-ctrl-divider" />
          <button
            className="audio-ctrl-btn"
            onClick={onAudioPlayPause}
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
            onClick={onAudioRestart}
            title="Von vorne"
            aria-label="Von vorne abspielen"
          >
            <svg width="10" height="10" viewBox="0 0 14 14" fill="currentColor">
              <rect x="0" y="0" width="2.5" height="14" rx="1" />
              <polygon points="14,0 3,7 14,14" />
            </svg>
          </button>
        </div>
      )}

      {q.questionColors && q.questionColors.length > 0 && (
        <div className="color-swatches">
          {q.questionColors.map((color, idx) => (
            <div
              key={idx}
              className="color-swatch"
              style={{ background: color }}
              title={color}
            />
          ))}
        </div>
      )}

      {q.questionImage && (() => {
        const shown = showAnswer && q.replaceImage && q.answerImage ? q.answerImage : q.questionImage;
        return (
          <RetryImage
            // Key by the question image (stable across the question→answer
            // `replaceImage` swap) so only `src` changes — the browser keeps the
            // old frame painted until the new image decodes, swapping with no
            // blank flash. Keying by `shown` would force a remount to an empty
            // <img> on reveal, which is what caused the flash.
            key={q.questionImage}
            src={coverUrl(shown) ?? shown!}
            alt=""
            className="quiz-image"
            {...paintedImageClickProps(() => openLightbox({ type: 'image', src: shown! }))}
            onFinalFailure={onAssetFailure}
          />
        );
      })()}

      {showAnswer && !(q.replaceImage && !q.answer && !q.answerList) && (
        <div className="quiz-answer">
          {!q.answerList && q.answer && <p>{q.answer}</p>}
          {q.answerList && (
            <div className={q.answerImage && !q.replaceImage ? 'answer-list-with-image' : undefined}>
              <ul className="answer-list">
                {q.answerList.map((item, i) => {
                  const itemWithoutNumber = item.replace(/^\d+\.\s*/, '');
                  const isCorrect = item === q.answer || itemWithoutNumber === q.answer || item.includes(q.answer);
                  return (
                    <li key={`${item}-${i}`} className={isCorrect ? 'correct' : ''}>
                      {item}
                    </li>
                  );
                })}
              </ul>
              {q.answerImage && !q.replaceImage && (
                <RetryImage
                  key={q.answerImage}
                  src={coverUrl(q.answerImage) ?? q.answerImage}
                  alt=""
                  className="quiz-image"
                  {...paintedImageClickProps(() => openLightbox({ type: 'image', src: q.answerImage! }))}
                  onLoad={scrollToCardBottom}
                  onFinalFailure={onAssetFailure}
                />
              )}
            </div>
          )}
          {!q.answerList && q.answerImage && !q.replaceImage && (
            <RetryImage
              key={q.answerImage}
              src={coverUrl(q.answerImage) ?? q.answerImage}
              alt=""
              className="quiz-image"
              {...paintedImageClickProps(() => openLightbox({ type: 'image', src: q.answerImage! }))}
              onLoad={scrollToCardBottom}
              onFinalFailure={onAssetFailure}
            />
          )}
        </div>
      )}
    </>
  );
}
