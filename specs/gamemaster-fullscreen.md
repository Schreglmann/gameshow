# Spec: Gamemaster Fullscreen Toggle

## Goal
Give the gamemaster a **"Vollbild"** toggle button that appears whenever an image or video is visible on the player-facing show, letting the host open/close a fullscreen overlay on the show remotely — without having to touch the show device.

## Acceptance criteria
- [ ] A **Vollbild** toggle appears in the gamemaster **toolbar**, positioned between the toggle cluster (after "Pause-Bildschirm") and the countdown group, **only** while the show is currently rendering an image or video (any game type, question phase or answer phase). It emits a `toggle-fullscreen` command.
- [ ] Pressing it opens a fullscreen overlay of the currently-shown media on the show; pressing it again closes it.
- [ ] The button label/highlight reflects the live state: "Vollbild" when closed, "Vollbild schließen" (active/highlighted) when open. The state tracks the show across devices (a second GM sees the same state).
- [ ] Clicking the media directly on the show still opens the same fullscreen overlay (unified — one overlay, two triggers).
- [x] Only a click on the picture itself opens it. An `object-fit: contain` image whose box is larger than the picture (SVGs are stretched to `width: 100%`) does not open fullscreen on a click on the empty bars beside it, and shows the pointer cursor only over the picture — `paintedImageClickProps()` in `src/utils/paintedImageClick.ts`. A click on those bars advances the show like a click on the card (`useKeyboardNavigation` skips only clicks on the picture itself).
- [ ] Closing the overlay on the show (click / Escape) resets the GM button back to "Vollbild".
- [ ] Fullscreen closes automatically on any navigation/proceed — revealing the answer, advancing to the next question, or going back (via GM `nav-forward`/`nav-forward-long`/`nav-back`, on-screen click, or keyboard) — so the host never advances behind the overlay. It also closes when the registered media leaves the screen.
- [ ] Videos open in the synced `VideoLightbox` (enlarged copy carries audio, source muted); images in the image `Lightbox` (cover-override applied).
- [ ] Running a show without a gamemaster connected is unaffected; the on-show click behaviour is unchanged.
- [x] **Auto-open:** media registered with `autoOpen: true` opens the overlay by itself, once per question (simple-quiz / bet-quiz `questionImageFullscreen`). If the host closes it, it stays closed for that question. The "already opened" mark lives until the question changes or no media is on screen, so going back from the answer to the question does not open it by itself (see "Zurück" below). While the open overlay is an auto-opened one, a GM `nav-forward` / `nav-forward-long` **only closes it** and does not proceed, matching the arrow keys and click on the show, which only close the overlay. An overlay opened by a click or by the GM toggle keeps the close-and-proceed behaviour above.
- [x] **Advance inside the overlay:** `autoOpen` media may also set `advanceInOverlay: true` (simple-quiz / bet-quiz: the question has an `answerImage`). Then a "Weiter" on the auto-opened overlay **proceeds and keeps the overlay open**; the game registers its next media (the answer image) and the overlay shows that. The media registered after the step has no `advanceInOverlay`, so the next "Weiter" only closes the overlay and the one after it proceeds. An overlay the host closed by hand is not auto-opened, so none of this applies: the step happens on the card and the overlay stays closed. If the game registers the same media again after the step, the next "Weiter" closes the overlay instead of proceeding behind it a second time.
- [x] **"Zurück" mirrors "Weiter":** a GM `nav-back` or ArrowLeft takes the steps of an auto-opened overlay in reverse order, so the way back passes the same screens as the way forward.
  - Overlay closed, and the registered media is `autoOpen` or `backInOverlay`: "Zurück" only opens the overlay (the reverse of the "Weiter" that only closed it).
  - Auto-opened overlay open on `backInOverlay` media (simple-quiz / bet-quiz: the answer image of a `questionImageFullscreen` question): "Zurück" goes back and keeps the overlay open; it then shows the media registered next (the question image). The same once-per-media guard as for `advanceInOverlay` applies.
  - Auto-opened overlay open on any other media: "Zurück" closes it and goes back.
  - A question reached by going back from its answer with the overlay closed stays on the card; the next "Zurück" opens the overlay.
  - An overlay the host closed by hand (Escape, GM toggle) is not opened by "Zurück" for that question.
- [x] On the show, ArrowRight and a click on the image overlay count as "Weiter", and ArrowLeft as "Zurück", while the overlay is an auto-opened one. Escape always only closes it. For an overlay opened by a click or the GM toggle, all of them only close it, as before.

## State / data changes
- New command `toggle-fullscreen` on the existing `gamemaster-command` channel (a new value of the generic `controlId` string — no payload/schema shape change). Handled centrally in `BaseGameWrapper`.
- New **FullscreenContext** (`src/context/FullscreenContext.tsx`) — a local UI-coordination context (like `ThemeContext` / `AudioCoverMetaContext`), **not** app/game state. Exposes:
  - `FullscreenMedia = { type: 'image'; src: string; autoOpen?: boolean; advanceInOverlay?: boolean; backInOverlay?: boolean } | { type: 'video'; src: string; videoRef: RefObject<HTMLVideoElement | null> }`
  - Provider value `{ registerMedia(media | null), open(), close(), toggle(), isOpen, currentMedia }`
  - `useRegisterFullscreenMedia(media | null)` — registers the currently-visible media while mounted, clears on unmount/hide.
  - `useFullscreen()` → `{ open, close, toggle, isOpen }`.
- State (`fullscreenMedia`, `fullscreenOpen`) lives in `BaseGameWrapper`, which provides the context, derives the GM control, handles the command, and renders the single overlay.
- Auto-open is decided in `BaseGameWrapper`, not in the game: child effects run before the parent's per-question reset, which closes the overlay. The auto-open effect is declared after that reset, so in the same flush the close comes first and the reopen second. `autoOpenKeyRef` (the `src` already opened, cleared on question change and when no media is registered) and `autoOpenedOverlayRef` (the open overlay was opened automatically or by a "Zurück" step) are refs, not state. So are `overlayStepFromRef` (the media object the last in-overlay step started from — the guard against stepping twice behind the same media), `overlayDismissedRef` (the host closed the auto-opened overlay by hand; reset on question change) and `skipAutoOpenRef` (the last "Zurück" went back inside the game with the overlay closed, so `autoOpen` media registered next stays on the card; reset by any "Weiter" and on question change).
- `Lightbox` takes an optional `onAdvance` (ArrowRight and a click on the overlay) and `onBack` (ArrowLeft); both default to `onClose`. `BaseGameWrapper` passes handlers that step an auto-opened overlay and close any other, and an `onClose` that marks an auto-opened overlay as closed by hand.
- No new HTTP endpoints. No `AppState` change.

## UI behaviour
- Screen affected: `/show` (overlay render) and `/gamemaster` (toggle button). The button is a **toolbar-local** control (`.gm-fullscreen-toggle`, like the deadline/scroll buttons — NOT part of `GamemasterControl[]`), rendered between the toggle cluster and the countdown group. The show reports availability + open state via `fullscreenAvailable` / `fullscreenOpen` on the `gamemaster-controls` payload; the button emits `toggle-fullscreen`.
- The overlay reuses the existing `Lightbox` / `VideoLightbox` (`.lightbox-overlay`, 92vw × 92vh, object-fit contain; closes on click / Escape) — already responsive.
- Covered games (every type that renders media): simple-quiz/bet-quiz/wer-kennt-mehr (via `QuizQuestionView`), image-guess, color-guess, random-frame, video-guess, audio-guess (answer art), four-statements (answer image), bandle (answer cover), and any image in fact-or-fake / final-quiz / guessing-game / ranking.
- Registration rule when a screen shows more than one image (question + answer simultaneously): register the answer media once revealed, otherwise the question media.

## Out of scope
- Native browser Fullscreen API (`requestFullscreen`) — this uses the existing in-page lightbox overlay, consistent with the current click-to-enlarge.
- Fullscreen on the gamemaster's own device (the button only controls the show).
- Per-device fullscreen state (state is the show's; mirrored to all GMs via the controls channel).
