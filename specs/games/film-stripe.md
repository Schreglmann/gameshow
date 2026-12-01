# Spec: Film stripe (Filmstreifen)

## Goal
A whole film is shown as one stripe of colours — one line per moment, left to right in film order — and the teams name the film. An optional `info` subtitle above the prompt can give a hint such as the genre; after the reveal, the frames behind the colours can be previewed.

## Acceptance criteria

### Stripe computation (server)
- [x] A stripe is computed per **video**, not per question: nothing about it is random, so two questions on the same film share one
- [x] The film is sampled at 240 evenly spaced moments inside 3 %–93 % of its runtime (skips studio logos and most of the credits). Each sampled frame is reduced to one colour (below)
- [x] Every sampled frame is decoded at most 1280 px wide (720p). Every 5th is also kept as a JPEG as it comes: 48 stills, the preview's fallback when a thumbnail is missing (they were the time-lapse hint, which is gone)
- [x] Every sampled frame is also kept as a 720p thumbnail for the hover preview: `thumb-NNN.webp`, 1280 px wide, WebP quality 60 (some 30–70 KB each), so a hover loads in milliseconds. 720p is about the size the show displays it at on a 1080p projector (480p looked soft scaled up). The height follows the first readable frame's aspect ratio; an unreadable frame takes the thumbnail before it. The manifest records the size (`thumbs: { width, height }`). Backs the admin hover preview
- [x] The first version-3 builds stored the thumbnails as one ~1 MB sprite sheet (`thumbs.jpg`, manifest `thumbs.columns`). The first thumbnail request for such a stripe splits the sheet into `thumb-NNN.webp` files and deletes it — no recompute
- [x] The result is cached locally in `local-assets/videos/.cache/film-stripe/<slug>/`: `stripe.json` (colours, still count, the position of each still on the stripe, size + mtime of the source file, sampled window, sprite geometry) and `frame-NN.jpg` + `thumb-NNN.webp`
- [x] A build writes into a temporary directory and swaps it in, so a failed build leaves the previous stripe in place
- [x] A frame that cannot be decoded takes the colour of the frame before it; a build fails only when more than 30 % of the frames are missing
- [x] A finished build sends `content-changed` with `filmStripes: true`; the show re-fetches the current game, so a stripe computed while the show is open appears without a reload (a film on screen that read "noch kein Farbstreifen" switches to its stripe in place)
- [x] **The show never computes.** `GET /api/game/:index` attaches the cached stripe to each question as `stripe: { colors, frames, framePositions, start, end, thumbs?, createdAt }` and `GET /api/film-stripe/frame` serves stills from the cache; neither touches the source file. A film without a cached stripe comes without the field
- [x] Each sample is a keyframe seek (`-noaccurate_seek`): the keyframe at or before the timestamp is taken instead of decoding forward to the exact frame. On a 4K HEVC film the frames in between were most of the work (5:12 → 3:17 for one film)
- [x] ffmpeg runs through `spawnBackgroundFfmpeg` (low priority), three seeks at a time. Every spawn has an `'error'` listener and is killed after 45 s — a read from a stale NAS mount does not return on its own
- [x] An HDR source is tone-mapped (`buildTonemapVf`) before the colour is taken; without it every colour comes out grey. The tone map runs after the downscale to 1280 px — on the full 4K frame it costs seconds per frame
- [x] The source is resolved with `resolveVideoPathWithNas` and stat'ed through the bounded NAS helper; no synchronous NAS I/O
- [ ] A frame's colour is its **saturation-weighted** average: every pixel counts with weight `chroma² + 0.01` (chroma = (max − min) / 255 of its RGB), summed in linear light, then the colour's OKLab chroma is raised by 1.4 (less when that leaves the sRGB gamut). A plain average turned most frames grey-brown because a frame's few strong colours were mixed with its large grey and dark areas; weighting lets the colour that is there win, and the `0.01` floor keeps the grey of a frame that has no colour. Chosen by a side-by-side comparison of five methods on six films (plain average, linear light + saturation, Moviebarcode-style rows, rows + saturation, saturation-weighted). A second comparison (2026-11-28: plus a softer weighting and two dominant-colour clustering variants, seven films) kept this method
- [ ] **A frame with almost no colour stays grey.** The weighting gives a coloured pixel up to ~65× the weight of a grey one, so in a black-and-white scene the TV channel's logo (0.2 % of the frame) turned the whole line brown. The colour share is measured as the share of the frame's lit pixels (brightest channel ≥ 24) with chroma ≥ 0.1. With a colour share up to 1 %, the frame's colour is its plain average in linear light (no weighting, no chroma boost). From 3 % on, it is the saturation-weighted colour; between 1 % and 3 % the two are blended linearly, so neighbouring lines do not jump. A small but real coloured area (a plant on 5 % of the frame) still sets the colour
- [ ] The frame is scaled to 200 px wide before the colour is taken (the still keeps 1280 px)
- [x] A stripe counts as outdated when the source file's size or mtime differs from the recorded one. A source that cannot be read (NAS unmounted) never makes a stripe outdated
- [ ] A stripe computed with an older method (`version` below `FILM_STRIPE_VERSION`, currently 6 — 3 added the hover-preview thumbnails, 4 made them 480p, 5 made them 720p, 6 keeps a frame with almost no colour grey) is still read and shown, but counts as outdated, so "Streifen berechnen" recomputes it without forcing. A version above the current one (a newer server's cache) reads as absent
- [x] Replacing or deleting a video removes its stripe (`deleteCacheFilesForVideo`)
- [x] Two prepare requests for the same film share one build

### Admin
- [x] The question form has a "Streifen berechnen" bar: one button for all films of the instance, a progress bar that moves during a single film, the film being worked on, and an "x/y Filme vorbereitet" count
- [x] Films with a current stripe are skipped; when every stripe is current the button reads "Streifen neu berechnen" and recomputes all of them
- [x] Only the films that need work are sent (missing or outdated stripe; all of them on "neu berechnen"), so the run's count and its time estimate cover real work only
- [x] While a run is going the bar shows the batch progress (the current film's progress blended in), `Film x/y`, the film's title with its own percent, the elapsed time and, from 2 % of the batch on, `noch ca. …`. The estimate extrapolates the time spent per film; a film that failed counts as no work
- [x] A stripe appears in its question's preview as soon as its film is done, not at the end of the batch; the "x/y Filme vorbereitet" count follows it
- [x] Each question shows its film's part in the run: `wird berechnet · 42 %` with a small bar, `in Warteschlange`, and — until the next run — the error of a film that failed
- [x] The bar's `⚠ n fehlgeschlagen` count — during a run and after it, until the next one — is a toggle that expands a list of the failed films, each with its error. Clicking a film scrolls to the first question using that video and highlights it; a film whose question was removed since is listed without a link
- [x] A `prepare` stream that ends without its `done` event (server restart, lost connection) is reported as aborted, not as finished; starting again skips the films that are done
- [x] The form follows a run through the `system-status` WebSocket (the task's `meta.filmStripe`): opened while a run is going (after a tab switch, in a second browser tab) it shows the same progress, disables the button and refreshes each stripe as its film finishes. The `prepare` stream's first event names the task (`{ taskId }`), so the form that started a run ignores that task's WebSocket copy
- [x] Hovering the preview strip shows the frame a colour was taken from, above the strip at the pointer, with its timecode in the film (`1:23:45`); a thin marker shows the hovered column. The popover slides from left-aligned at the strip's left end to right-aligned at its right end, so it never leaves the strip's width. Next to the timecode the popover shows the colour that was computed from the frame (swatch + hex), so frame and colour can be compared. Only the hovered frame's thumbnail is loaded; the browser caches it for good (its URL carries the stripe's `createdAt`). Moving along the strip keeps the last frame on screen until the next one has arrived; before the first one the popover reads "Bild wird geladen…" (never the bare colour in the frame's place). A stripe without thumbnails (computed before version 3), or whose thumbnail fails to load, shows the nearest still instead, with a note saying so. The popover is as wide as the thumbnail (1280 px at 720p), capped at the strip's width. It opens on the side of the strip with more room in the viewport (above unless below has more) and its image shrinks until it fits there (`previewPlacement`); on the show the room above is counted from the bottom of the sticky header. The popover is portaled to `document.body` with fixed positioning, computed from the strip's on-screen box (and recomputed on scroll and resize), so a parent's stacking context — the admin question card, the GM sidebar — cannot paint the next card or field over it. Works with the NAS unmounted: the thumbnail and still routes read only the local cache, and the status request touches the NAS only through the bounded check. The same preview runs on the show's stripe (see Show)
- [x] Each question shows its stripe as a preview strip under the video field, "kein Streifen berechnet" when there is none (with "Video nicht erreichbar" when that is the reason), and a warning when the stripe is outdated (the video file changed, or the stripe was computed with an older method)
- [x] Picking a video fills an empty answer from the file name
- [x] Each question has a "Zusatzinfo (optional, über der Frage)" field for `info`, like city-compass
- [x] The job appears in the System tab as a background task. Its detail leads with the batch percent (`47 % · Film 2/3 · Dune.m4v 42 %`), so the row's bar and its ETA cover the whole batch, not the current film
- [x] The `system-status` broadcast is debounced with a trailing send, so the last change of a burst (a film finishing, the task ending) always reaches the admin

### Show
- [x] Questions are defined in the game JSON with `video`, `answer`, and optional `question`, `info`, `answerImage`, `gmInfo`, `disabled`
- [x] `info` is shown as the small subtitle above the prompt (`quiz-question-info`, as in simple-quiz and city-compass), from the start of the film. It is a hint, e.g. the genre, and must not name the film
- [x] A film opens with the stripe alone, drawn at once (no wipe-in animation)
- [x] After the reveal, hovering the stripe shows the frame a colour came from, **large enough for the audience**: a centred overlay below the header (`FilmStripeStagePreview`), as big as the screen allows (up to 94 vw wide; the 720p thumbnail, scaled to fit), with a thin copy of the stripe and a marker under the frame, the timecode and the colour. The overlay ignores the pointer, so moving along the stripe beneath it keeps working. The show gets the thumbnail size, the sampled window and `createdAt` with the stripe
- [x] The gamemaster card shows the stripe of the current film. After the reveal, hovering it (or scrubbing it by touch) shows the frame in a popover on the GM **and** the same large overlay on the show: the GM sends `film-stripe-preview` with the hovered colour index as `value` on every change, and `''` when the pointer leaves (or the stripe unmounts). The show drops a GM preview on a film change and when the GM disconnects (`gm-presence`). A click on the GM stripe does not advance the show (`data-gm-no-nav`)
- [x] **No time-lapse.** The host's advance reveals the answer and the optional `answerImage` (the poster); the stripe stays. No stills are loaded during the show
- [x] On the reveal the page scrolls so the bottom of the card — answer and poster — is in view, and keeps following while the card grows: the poster has no height until it has loaded, so a single scroll on the reveal comes too early (`useRevealScrollToBottom`). Before the reveal `useQuizAutoScroll` holds the card top below the header
- [x] Back navigation mirrors the forward steps: answer → stripe → previous film with its answer shown
- [x] Holding ArrowRight/Space (≥500 ms) or a long press on the gamemaster "Weiter" reveals the answer once — key repeat does not run on into the next film
- [x] **The preview works only once the answer is revealed** — before, a frame would give the film away. Until then the show's stripe has no hover, a `film-stripe-preview` from the GM is ignored, and the GM card draws its stripe without a preview ("Bildvorschau nach der Auflösung"). Hiding the answer again closes an open preview
- [x] A film without a computed stripe shows "Für diesen Film wurde noch kein Farbstreifen berechnet." and the first advance reveals the answer
- [x] Play index 0 is the `Beispiel` question; the counter reads `Film N von M` for the rest
- [x] Honors `randomizeQuestions` + `questionLimit` via `useQuestionOrder` and tracks the position with `useLiveQuestionIndex`; per-question state is keyed on `qKey`
- [x] After the last answer, calls `onGameComplete()`; points via `AwardPoints`, scorable at 0–4 teams, feeds the correct-answer tally
- [x] Gamemaster card: prompt, answer, poster, the stripe, next-film preview. No own controls: the GM's "Weiter" reveals the answer first, then moves to the next film
- [x] The stripe's height is a share of the viewport height (`26vh`, 96–300 px), so the answer stays on screen on a wide projector
- [x] Validator: `video` is a path starting with `/videos/`, `answer` is non-empty

### Hover rules (every stripe with a preview: show, gamemaster, admin)
- [x] **Hover and click.** A mouse or pen shows the preview while it moves over the stripe, and a click shows the colour under it too; leaving the stripe closes it
- [x] **Touch:** pressing and holding (250 ms) or sliding the finger along the stripe shows the preview and scrubs it; lifting the finger hides it. A quick **tap** shows that colour's frame and keeps it open after the finger lifts, until the next press outside the stripe (a tap on another colour switches to it). The click the browser sends at the end of a touch that showed a preview is swallowed. The long-press menu is suppressed; vertical swipes still scroll the page (`touch-action: pan-y`), and the preview closes when they do

## State / data changes
- No `AppState` changes, no new WebSocket channel; `content-changed` gains the flag `filmStripes`
- New types in `src/types/config.ts`: `FilmStripeData`, `FilmStripeQuestion`, `FilmStripeConfig`; `'film-stripe'` joins the `GameType` union and `FilmStripeConfig` the `GameConfig` union
- New routes (documented in `specs/api/openapi.yaml`):
  - `GET /api/film-stripe/frame?path=<rel>&i=<n>` — show zone, one still from the cache (the preview's fallback), 404 when not computed
  - `GET /api/backend/assets/videos/film-stripe/status?paths=a|b` — admin zone; per video also `framePositions`, `start`/`end` (sampled window in seconds), `thumbs` (thumbnail size or `null`) and `createdAt` (cache-buster for the thumbnail URLs)
  - `GET /api/film-stripe/thumb?path=<rel>&i=<n>` — show zone (the admin uses it too), the 720p thumbnail of colour `n` (`image/webp`) from the cache, 404 when there is none
  - `POST /api/backend/assets/videos/film-stripe/prepare` — admin zone, body `{ paths, force? }`, SSE progress
- New background-task type `film-stripe`; its `meta.filmStripe` is `{ paths, done, failed: [{ path, error }], current?, currentPercent? }`. Films run in `paths` order, so the first `done` of them are finished
- `server/film-stripe.ts` holds sampling, colour maths, the cache layout and the frame extractor; it does no NAS I/O of its own

## UI behaviour
- Show component: `src/components/games/FilmStripe.tsx`, wrapped in `BaseGameWrapper`
- Stripe: `src/components/common/FilmStripeBar.tsx` — SVG rects on a viewBox one unit per colour, stretched with `preserveAspectRatio="none"`. In `common/` so the admin preview and the theme showcase reuse it. An optional `renderPreview(index)` turns on the hover preview (pointer tracking, hover marker, popover placement, `previewWidth`); the caller decides what the popover shows
- Hover popover: `src/components/common/FilmFramePreview.tsx`, shared by the show and the admin form
- Admin form: `src/components/backend/questions/FilmStripeForm.tsx`
- Default prompt: "Welcher Film ist das?"
- Rules: Archetype B with the task line in `specs/rules-standard.md`
- Measured on a local SSD: 10 s for a 20-second clip, 3:17 for a 15 GB 4K HEVC HDR film of 2.5 hours. A 1080p film falls in between; a film read from the NAS takes longer. Stripes have to be computed before the show; the example game's stripe is computed by `npm run fixtures`

## Out of scope
- Computing a stripe during a show
- Mirroring the stripe cache to the NAS
- Cropping letterbox bars before averaging (hard-coded black bars darken every colour a little)
- A per-question sampling window
- Cancelling a running build
- Filling `answerImage` with the poster automatically
