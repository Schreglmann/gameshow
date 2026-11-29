# Spec: Simple Quiz

## Goal
A standard question-and-answer game where the host reads a question aloud, then reveals the answer — optionally accompanied by images, audio, a list of answers, or a countdown timer.

## Acceptance criteria
- [x] Displays one question at a time; the host manually advances through questions
- [x] Question text is shown first; answer is hidden until the host reveals it
- [x] Optional `info`: small-font subtitle rendered above the question text (e.g. "Reihenfolge")
- [x] Optional `questionImage`: shown alongside the question before reveal
- [x] Optional `answerImage`: shown after reveal (replaces `questionImage` if `replaceImage` is true). The swap is **flash-free**: the current question's `answerImage` is preloaded (cache-warmed via `usePreloadAsset`) during the question phase, and the shared image element is keyed by `questionImage` (not by the currently-shown URL) so the `replaceImage` reveal only changes the `<img>` `src` — the browser holds the old frame until the new image decodes instead of remounting to a blank `<img>`
- [x] Optional `questionAudio`: plays when question is shown and **keeps playing** while the answer is shown; if the question also has `answerAudio` that refers to a different file, question audio is stopped immediately (not faded) when the answer is revealed
- [x] Optional `answerAudio`: plays automatically when the answer is revealed; if it refers to a different file than `questionAudio`, the question audio is stopped immediately to hand over
- [x] When `questionAudio` and `answerAudio` reference the **same file**, playback continues on reveal instead of restarting — the existing audio element keeps playing from its current position, and answer-side `answerAudioEnd` / `answerAudioLoop` settings take over. `answerAudioStart` is ignored in this case (the point is to continue, not jump)
- [x] Gamemaster audio controls (`audio-playpause` / `audio-restart`) drive the question audio until the reveal; once an `answerAudio` plays, they drive that clip instead (restart = `answerAudioStart`). Without `answerAudio` the question audio keeps its controls through the reveal
- [x] Optional `answerList`: displays a list of accepted answers instead of a single answer string
- [x] When advancing to the next question, both question and answer audio are **cut immediately** (no fade)
- [x] When navigating **backwards** (ArrowLeft):
  - From an answer view, when the question audio kept playing through the reveal (no `answerAudio`, or `answerAudio === questionAudio` on the same file): keep the question audio playing without restarting — only swap the active end/loop/start limits back to the question-side values
  - From an answer view, when a different `answerAudio` file took over at reveal: stop the answer audio and restart the question audio from the beginning (or `questionAudioStart`)
  - From a question view to the previous answer view: stop the current question audio and start only the previous question's answer audio — no overlap between the previous question's question and answer tracks
- [x] After the last question, audio keeps playing through the award-points phase; it fades out (~2 s) when the landing/title screen of the next game is shown, at which point background music fades back in (~3 s)
- [x] If the game contains no audio questions at all, background music is never touched — it plays uninterrupted
- [x] Optional `questionColors`: displays one or more colored boxes (defined by hex codes) below the question text
- [x] Optional `questionImageFullscreen`: the `questionImage` opens in the fullscreen overlay as soon as the question appears (ignored without a `questionImage`). What "Weiter" (GM, ArrowRight or a click on the show) does while that overlay is open depends on the `answerImage`:
  - **Without `answerImage`:** the first "Weiter" only closes the overlay; the next one reveals the answer.
  - **With `answerImage`** (also with `replaceImage`): the first "Weiter" reveals the answer and the overlay stays open, now showing the answer image. The next "Weiter" only closes the overlay; the one after that goes to the next question.
  - **"Zurück"** (GM or ArrowLeft) takes the same steps in reverse order. With `answerImage`, from the answer on the card: answer image in the overlay → question image in the overlay → answer of the previous question (on the card). Without `answerImage`: question on the card → question image in the overlay → answer of the previous question.
  - Once the host closes the overlay by hand (Escape or the GM "Vollbild schließen"), it stays closed for that question in both directions: the reveal happens on the card, the answer image is not opened in fullscreen, and "Zurück" does not open the overlay either.
  - Reloading mid-question opens it again. Applies to `bet-quiz` too (same question shape) — see [gamemaster-fullscreen.md](../gamemaster-fullscreen.md)
- [x] Optional `timer`: shows a countdown timer (seconds); timer starts when question is displayed
- [x] When the timer reaches 0 and the question has a `questionAudio`, the question audio is paused (playback stops at its current position)
- [x] Questions can be randomised if `randomizeQuestions: true` in the game config
- [x] When `randomizeQuestions` is true, the first question is kept as-is (serves as an example)
- [x] Optional `questionLimit`: limits the number of questions shown (excluding the example). When `randomizeQuestions` is true, a random subset of `questionLimit` questions is shown. When false, the first `questionLimit` questions are shown. The example question is always included on top.
- [x] After the last question, calls `onGameComplete()`

## State / data changes
- No `AppState` changes — question progression is local component state
- Config type: `SimpleQuizConfig` in `src/types/config.ts` (inherits `questionLimit?: number` from `BaseGameConfig`)
- Question type: `SimpleQuizQuestion`
  - `question: string`
  - `answer: string`
  - `info?: string`
  - `questionImage?: string`
  - `answerImage?: string`
  - `questionAudio?: string`
  - `answerAudio?: string`
  - `answerList?: string[]`
  - `questionColors?: string[]`
  - `questionImageFullscreen?: boolean`
  - `timer?: number`
  - `replaceImage?: boolean`

Every question also accepts the optional `gmInfo` (host-only note, shown in the GM card only) — see [gamemaster-info.md](../gamemaster-info.md).

## UI behaviour
- Component: `src/components/games/SimpleQuiz.tsx`
- Question card with reveal button; clicking/pressing Space reveals answer
- Image displayed below question text (lightbox-zoomable)
- `questionColors` renders as a row of colored boxes (`.color-swatch`) below the question text; each box fills with the given hex color
- Timer counts down visually; no automatic action when it hits 0 (host decides)
- `questionAudio` shows a play/pause and restart button with a timestamp; audio plays automatically on question load
- Background music fades out at the rules screen (if any question has audio); audio plays uninterrupted through the game; audio cuts between questions; after the last question audio lingers through award points then fades at the next game's landing screen

## Admin behaviour (SimpleQuizForm)
- The optional "Zusatzinfo" field is edited in the expanded options panel (not in the collapsed row)
- Colors are edited in the optional section under "Farben (Hex-Code)"
- Next to the colors, the toggle **"Frage-Bild im Vollbild zeigen"** sets `questionImageFullscreen` (removed from the JSON when off). It is disabled while the question has no `Frage-Bild`; the row wraps below the colors on narrow screens
- Each color entry shows a clickable swatch (opens the native color picker) and a text input
- Text input validates on blur: valid `#rrggbb` values are committed; invalid values show an error toast and revert to the last valid value
- Compact badge view shows small colored squares when a question has colors set

## Out of scope
- Automatic answer checking or scoring
- Team buzzers
- Rich text / markdown in questions
