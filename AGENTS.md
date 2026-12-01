# AGENTS.md — AI Development Guide

This file is for AI coding assistants (Claude Code, GitHub Copilot) working on this codebase.
Read it before making changes. Keep it updated as the project evolves.

> **For Claude Code:** this file is project context.
> **For GitHub Copilot:** keep this file open when working on state or game logic — the examples directly inform completions.

---

## 1. Project Orientation

Config-driven, modular gameshow web app with admin CMS, DAM (Digital Asset Manager), and WebSocket push architecture. Entirely AI-generated, run at live in-person events. Two teams compete across multiple game rounds. All player-facing content is in **German**.

**Tech stack:** React 19 · React Router 7 · Express · TypeScript · Vite · Vitest · Playwright

**Key commands:**
```bash
npm run dev        # dev mode (hot reload client + server)
npm run verify     # THE DEFAULT GATE — runs only the checks your change set affects (see §7)
npm run verify:full  # every gate, unscoped — before a live show
npm run typecheck  # tsc over client + server configs (runs in CI)
npm run lint       # eslint — typescript-eslint + react-hooks (runs in CI)
npm run validate   # validate config.json + all game files (run by `verify` on config/game changes)
npm run validate-assets  # check every game's asset references exist in local-assets/ (read-only, exits 0)
npm test           # full suite, unscoped — rarely needed directly; prefer `npm run verify`
npm run test:e2e   # Playwright end-to-end
npm run fixtures   # generate example games ("Beispiele") + synthesized media (see specs/example-games.md)
```

**Start reading here:**
1. `src/types/config.ts` — all TypeScript types (source of truth)
2. `src/context/GameContext.tsx` — all app state
3. `MODULAR_SYSTEM.md` — architecture and config structure
4. `GAME_TYPES.md` — all game types with config examples

---

## 2. Architecture Overview

### Data flow

```
config.json (git-crypt encrypted)
    └─ activeGameshow → gameshows[key].gameOrder
           └─ ["allgemeinwissen/v1", "quizjagd/v2", ...]
                  └─ server resolves → games/<name>.json
                         └─ GET /api/game/:index → GameDataResponse
                                └─ GameScreen → GameFactory → <GameComponent>
                                       └─ BaseGameWrapper → AwardPoints → onNextGame()
                                              └─ dispatch(AWARD_POINTS)
                                                     └─ localStorage
```

### Critical files

| File | Role |
|------|------|
| `src/types/config.ts` | All TypeScript types for configs, questions, API responses |
| `src/context/GameContext.tsx` | `AppState`, `Action` union, `reducer` — single source of truth |
| `src/types/game.ts` | `TeamState`, `GlobalSettings`, `CurrentGame` |
| `src/components/games/GameFactory.tsx` | Switch on `config.type` → game component |
| `src/components/games/BaseGameWrapper.tsx` | Shared shell: landing → rules → game → points → next |
| `src/components/common/AwardPoints.tsx` | Host UI for awarding points after a game |
| `server/index.ts` | All API routes; re-reads config on every request (intentional) |
| `scripts/supervise.cjs` + `server/crash-log.ts` | Crash recovery. `npm start` runs the supervisor, which restarts the server on any exit (immediate, then backoff to 10 s), tees output to `logs/server-*.log`, appends every crash to `logs/crash.log` and SIGKILLs a server that stops answering `GET /api/health` for 30 s. In the server, `uncaughtException` is logged and exits (the supervisor restarts), `unhandledRejection` is logged and the server keeps running. Stream files into responses only via `sendFileStream()` (`server/send-file-stream.ts`) and give every `spawn` an `'error'` listener — an unhandled `'error'` event kills the show — see [specs/crash-recovery.md](specs/crash-recovery.md) |
| `server/nas-reachability.ts` | Freeze-proof NAS access: non-blocking cached `isNasReachable()` flag + bounded async wrappers (`nasStat`/`nasPathExists`). A stale network mount makes sync `stat`/`read` block uninterruptibly in the kernel (once froze the whole event loop). **NEVER do synchronous NAS I/O** — route every NAS touch through this module or async `fs/promises` — see [specs/nas-freeze-resilience.md](specs/nas-freeze-resilience.md) |
| `server/nas-sync-conflicts.ts` | Sidecar (`local-assets/.nas-sync-conflicts.json`) recording deletions the sync safety layers refused (Layer 2 loss-ratio veto + Layer 3 bulk-cap). Reconciled each sync run (self-healing), surfaced in the admin System-tab "NAS-Sync-Konflikte" card, resolved via `/api/backend/nas-sync-conflicts*` (restore or confirm-delete) — see [specs/nas-sync-conflicts.md](specs/nas-sync-conflicts.md) |
| `server/nas-sync-moves.ts` | Move-intent ledger sidecar (`local-assets/.nas-sync-moves.json`) recording DAM folder/file moves whose NAS-side rename isn't yet confirmed. Lets the sync recognize an old→new folder divergence as an in-flight *move* (not data loss) and drive a cheap NAS rename instead of re-uploading — the move-shaped analogue of the trash-intent set. Pure `computeMovedAwayRels` excludes a `delete-nas` from the failsafe **only** when the destination file exists locally (safety invariant). Consumed by `startupSync`/`periodicRescan` + the CLI `sync` — see [specs/sync-bidirectional.md](specs/sync-bidirectional.md) "Move-intent override" |
| `server/nas-sync-prefs.ts` | Operator-configurable NAS sync settings sidecar (`nas-sync-prefs.json`): the NAS `basePath` (resolved into `NAS_BASE` at boot — path change needs a restart) + an `enabled` on/off toggle (applies live). Editable in the admin System-tab "NAS-Synchronisation" card via `/api/backend/nas-sync-config`; default keeps the original hardcoded path — see [specs/nas-sync-config.md](specs/nas-sync-config.md) |
| `server/asset-alias-map.ts` | Persistent map (`images/.asset-aliases.json`) consulted by auto-cover/poster downloaders so DAM merges aren't undone on the next fetch — see [specs/asset-merge.md](specs/asset-merge.md) |
| `server/audio-cover-meta.ts` | Sidecar recording the provenance of every audio cover (`youtube`/`itunes`/`musicbrainz`/`manual`/`auto`); backs the DAM source pill + override / iTunes-swap endpoints — see [specs/audio-cover-override.md](specs/audio-cover-override.md) |
| `server/color-profile.ts` | Sidecar cache of extracted color slices for the `colorguess` game type; warmed on upload, lazy-extracted on read — see [specs/games/colorguess.md](specs/games/colorguess.md) |
| `server/content-watch.ts` | Watches config.json / theme-settings.json / games/*.json and broadcasts the `content-changed` WS channel so the live frontend re-fetches without a reload — see [specs/live-config-reload.md](specs/live-config-reload.md) |
| `server/upscale.ts` | Local-AI image upscaler (`upscayl-ncnn` / Real-ESRGAN, one job at a time, Sharp post-pass); backs admin's "AI hochskalieren" tab. Install: `npm run upscaler:install` — see [specs/dam-image-upscale.md](specs/dam-image-upscale.md) |
| `server/spellcheck.ts` + `server/spellcheck-allowlist.ts` | German/English spell + grammar check (admin **Korrektur** tab) proxying LanguageTool: one batched `de-DE` pass, then flagged tokens re-checked in `en-US` to drop English false-positives. Persisted response cache, sliding-window rate limiter, `spellcheck-allowlist.json` sidecar (on/off flag, `skipNames`, allowed words, ignored fingerprints). Routes under `/api/backend/spellcheck/*` — full algorithm + client modules in [specs/spellcheck.md](specs/spellcheck.md) |
| `server/languagetool-docker.ts` | Admin-managed local LanguageTool Docker container (`gameshow-languagetool`, port 8010); while healthy the checker routes to it and bypasses the rate limiter — see [specs/languagetool-docker.md](specs/languagetool-docker.md) |
| `server/yt-dlp.ts` + `server/youtube-search.ts` | `yt-dlp.ts` owns the auto-downloaded `yt-dlp` binary (shared by download + search flows); `youtube-search.ts` backs `POST /api/backend/assets/youtube/search` and the DAM YouTube modal's "Suchen" tab — see [specs/youtube-search.md](specs/youtube-search.md) |
| `src/utils/cityCompass.ts` + `src/data/cities.generated.ts` + `src/components/common/CompassRose.tsx` | The `city-compass` game type's pure geometry (great-circle distance + bearing, label layout) and its "Auto" neighbor selection, the curated ~3100-city dataset those run against, and the inline-SVG rose all three of show, admin preview and ThemeShowcase render. The dataset is generated by `scripts/generate-city-dataset.ts` from the `all-the-cities` devDependency (GeoNames, CC BY 4.0) — regenerate with `npm run cities:generate`; only the admin imports it, and only dynamically. Coordinates live in the game JSON, so the show renders offline and an admin city swap reaches it live — see [specs/games/city-compass.md](specs/games/city-compass.md) |
| `scripts/generate-laendergrenzen-maps.ts` | Country-map SVG generator (two countries highlighted, shared border in red, neighbors dimmed) — reusable for any future game needing country maps; the helper primitives (projection, clipping, labels) are standalone. Run `node --import=tsx scripts/generate-laendergrenzen-maps.ts`; repurpose by editing the `pairs` array + `OUT_DIR` |
| `scripts/lib/country-map.ts` + `scripts/generate-welches-land-fehlt-maps.ts` | The map helpers as an importable library (projection, clipping, label placement, canvas fit, cached Natural Earth loader), and the generator of the "Welches Land fehlt?" maps: per item a continent with one country left out plus the same map with it highlighted. New map games import the library instead of copying the Ländergrenzen script — see [specs/games/welches-land-fehlt.md](specs/games/welches-land-fehlt.md) |
| `server/film-stripe.ts` + `src/components/common/FilmStripeBar.tsx` | The `film-stripe` game type. The server module samples a film at 240 moments, reduces each frame to its average colour, keeps every frame as a 720p hover-preview thumbnail (plus every 5th as a still, the preview's fallback) and caches the result per video under `videos/.cache/film-stripe/<slug>/`. **A stripe is never computed during a show**: the admin triggers it (`/api/backend/assets/videos/film-stripe/prepare`), `GET /api/game/:index` attaches the cached `stripe` to each question and `GET /api/film-stripe/thumb` / `GET /api/film-stripe/frame` serve thumbnails and stills from the cache. The preview (`FilmFramePreview`, `FilmStripeStagePreview`) works only after the reveal, on the show and from the GM card (`film-stripe-preview`). Its frame extractor is the model for new ffmpeg seeks: `'error'` listener, timeout + kill, low priority, HDR tone map — see [specs/games/film-stripe.md](specs/games/film-stripe.md) |
| `src/utils/vennLayout.ts` + `src/components/common/VennDiagram.tsx` | The `venn` game type's pure geometry (circle positions, label wrapping and sizing, focus point, answer pill) and the inline-SVG diagram that show, admin preview and ThemeShowcase all render — see [specs/games/venn.md](specs/games/venn.md) |
| `src/services/api.ts` | Typed fetch wrappers for all API endpoints |
| `src/services/saveQueue.ts` | Module-scope save queue behind every admin autosave (config + games). Owns the 800 ms debounce, per-file write serialization, and retry-with-backoff — all **outside React**, because the admin panes unmount on a tab switch and an effect-owned timer was silently discarding the edit. Also holds the cross-tab self-write set, since a save can land after its pane is gone. Consumed via `enqueueSave`/`flushSave`/`discardSave` + the shell's `SaveStatusIndicator` — see [specs/admin-save-queue.md](specs/admin-save-queue.md) |
| `games/*.json` | Individual game definitions (encrypted). Generated `games/beispiel-*.json` (the "Beispiele") are gitignored — never committed |
| `config.json` | Active gameshow selector + all gameshow definitions (encrypted) |
| `server/example-games.ts` | `EXAMPLE_GAMES` fixtures (one real example game per type, except video-guess) + `materializeExamples()`; backs the admin "Beispiele erstellen" button and `npm run fixtures`. Media synthesized by `server/example-media.ts` — see [specs/example-games.md](specs/example-games.md) |
| `specs/admin-backend.md` | Spec for the `/admin` backend CMS (games, assets, config, system status) |
| `specs/rules-standard.md` | Canonical phrasing library for every game's `rules` array. Read before editing or adding rules — never invent new phrasing for mechanics already covered there |
| `specs/rules-presets.md` | Shared rule presets: games may set `rulesPreset` referencing `config.json.rulesPresets`; the server merges it at runtime, admin renders preset buttons in `RulesEditor` |
| `src/utils/rulesPreset.ts` | Shared preset resolver + `PLACEHOLDER_TASK_LINE`, used by both server (`loadGameConfig`) and admin client. A preset stores up to three **team-count bands** — `rulesSolo` (0–1 teams), `rules` (2), `rulesMulti` (3–4) — because "beide Teams" is wrong at 3–4 and meaningless at 0–1, where whole lines are dropped rather than reworded. `rulesTeamBand()` / `presetRulesForTeamCount()` are the only place the band is decided |
| `src/utils/questionOrder.ts` + `src/utils/gamePlaythroughStore.ts` | Live-stable question ordering. Questions have no id, so `questionOrder.ts` establishes identity by content diff and reconciles the play order against each new source array; the store keeps that order (plus the shuffle seed, a high-water mark and the current question) per `gameId`, and the show's position (game, phase), in the tab's `sessionStorage` — so a reload restarts the current game in the same order and offers "Zurück zu Frage N" (`ResumeOfferHint` on the show, `resume-previous` GM button); the admin's "Alle LocalStorage-Daten löschen" starts a new server deck session (`server/deck-session.ts`, `show-deck-session` channel) and every game deals new orders ([specs/crash-recovery.md](specs/crash-recovery.md)). Consumed via `useQuestionOrder` + `useLiveQuestionIndex` — **every game that tracks a current question must use both**, or editing that game's questions mid-show re-deals the deck. Per-question effects key on the returned `qKey` (identity), NOT on `qIdx` (position) — see [specs/live-question-order.md](specs/live-question-order.md) |
| `src/data/jokers.ts` | Hardcoded joker catalog (`JOKER_CATALOG`) — add new entries via the `add-joker` skill |
| `src/utils/showTitle.ts` | What the show calls itself — the landing-page `<h1>`, the gamemaster's start/summary label and the browser tab title. Operator-configurable on two levels (global `AppConfig.showTitle`, per-gameshow `GameshowConfig.showTitle`) and resolved in exactly ONE place: `resolveShowTitle()`, called by `GET /api/settings`, so no client re-derives the precedence. Also owns the `show:title` localStorage cache the pre-mount `emitCachedGamemasterState()` reads — see [specs/show-title.md](specs/show-title.md) |
| `src/utils/pointMode.ts` | How a gameshow turns a game result into points: `PointMode` (`positional` / `flat` / `per-correct-answer`, per gameshow via `GameshowConfig.pointMode`), the tolerant `normalizePointMode()` and `gamePointValue()`. Resolved in exactly ONE place — `BaseGameWrapper` — so no game component passes or overrides a point value. `per-correct-answer` pays out the gamemaster's tally (`tallyTotals`) and renders the award screen read-only; the four types with `usesCorrectAnswerTally: false` keep their own inline scoring — see [specs/point-system.md](specs/point-system.md) |
| `src/utils/teams.ts` + `server/team-count.ts` | Team identity for the **0–4 team** model: `TeamKey` (`team1`…`team4`), `ALL_TEAM_KEYS`, `teamKeys(count)`, the tolerant accessors (`teamPoints`/`teamRoster`/`teamJokersUsed` — teams 3/4 are OPTIONAL on `TeamState`, never index them directly) and the standings helpers (`leadingTeams`/`trailingTeams`). The server module resolves the effective count and decides, per game, whether it can be scored. `GameTypeInfo.supportedTeamCounts` + `gameSupportsTeamCount()` in `src/data/gameTypeInfo.ts` are the compatibility matrix — see [specs/team-count.md](specs/team-count.md) |
| `src/utils/playerNames.ts` + `src/utils/playerRegistry.ts` + `src/hooks/useRosterDisplayNames.ts` + `src/components/common/SuggestInput.tsx` | Players. `config.json` holds ONE registry (`AppConfig.players: Player[]`, `{ id, firstName, lastName, nickname }`, every full name once — a player added live has ONLY a nickname until the admin completes it; `disabled: true` hides a player from every autocomplete unless a name is typed in full (`playerMatchesQuery` / `fullMatch`); players who leave the registry go to the gitignored local bin `players-bin.json` (`server/player-bin.ts`, written on every config write) and come back when added by a name typed in full; id = slug that never changes); a gameshow's `players` are ids, resolved by `GET /api/settings` (which also sends the whole `registry` for the show/GM add-field autocomplete, `SuggestInput`). A typed name is a registry player (full name, or a nickname only one player has) or a new player kept AS WRITTEN as the nickname. The active show tab writes every add/remove into the active gameshow via `POST /api/live-players` (`applyLivePlayers`); the settings reload gives the new player their id in the roster (`applyPlayerRenames`). Live rosters hold `RosterPlayer` objects (`id` only for configured players) — **never print one directly or `.join()` a roster**: show/GM labels come from `displayNames`/`useRosterDisplayNames` (nickname — first name when there is none — plus the shortest surname prefix when a nickname occurs twice in the whole draw; the admin uses `adminLabel`: `Michael „Michi“ Huber`), change keys from `rosterSignature`, identity from `samePlayer`. Every add path goes through `checkAdditions` (duplicates refused). Legacy string rosters are converted by `normalizeRoster`, never dropped. `scripts/migrate-players.ts` moves old name strings into the registry — see [specs/players.md](specs/players.md) |
| `src/utils/teamColors.ts` + `src/hooks/useTeamColorVars.ts` + `src/components/common/TeamDot.tsx` | Operator-picked colour per team, marking every team surface in all three zones with an accent edge plus a dot. The master switch is applied in exactly ONE place — `resolveTeamColors()`, called by `GET /api/settings` — so an empty map already means "mark nothing" and `teamColorsEnabled` never reaches a client. From there it travels through **CSS, not props**: `useTeamColorVars` publishes `--team1-color` … `--team4-color` on `<html>` (one effect in `GameProvider`, which all three PWAs mount) and each surface's whole contribution is a `data-team` attribute, which resolves `--team-color: var(--teamN-color, var(--teamN-house, transparent))` in `src/styles/team-accent.css`. **An accent token there holds the GEOMETRY only and each use site appends `var(--team-color)`** — a `var()` nested inside a custom property is substituted on the element that DECLARES it (`<html>`, where `--team-color` does not exist), which makes every `box-shadow` reading it compute to `none`, silently and everywhere. Three per-team states: absent = default palette, `''` = the theme's house colour, `#rrggbb` = override — see [specs/team-colors.md](specs/team-colors.md) |
| `src/components/common/RunOfShowPanel.tsx` + `GmConfirmDialog.tsx` + `src/hooks/useShowNavigationCommands.ts` | The gamemaster "Ablauf" panel: the whole running order (Startseite · Regelwerk · games · Zusammenfassung) with the show's live position, and a confirmed jump to any entry. Reads `GET /api/run-of-show` (the GM zone otherwise only ever mirrors the CURRENT game) and emits `goto:home` / `goto:rules` / `goto:game-<index>` / `goto:summary` on the existing `gamemaster-command` channel. The show side is ONE app-level listener in `AppContent` — no mounted screen owns both a router and a command listener. **A GM overlay must set `data-gm-no-nav` and raise `onOverlayActiveChange`**, or `GamemasterScreen`'s document-level click/key handlers advance the show behind it. It must also **portal to `document.body`** — the panel is a fixed/transformed/overflow-scrolling ancestor, which on iOS Safari becomes the containing block for `position: fixed`, clipping the overlay to the sidebar — see [specs/gamemaster-run-of-show.md](specs/gamemaster-run-of-show.md) |
| `src/components/common/TeamJokers.tsx` + `JokerIcon.tsx` | Per-team joker UI rendered in the `Header` (stroke-SVG icons — no emoji) — see [specs/jokers.md](specs/jokers.md) |
| `src/components/common/QuestionScorePanel.tsx` + `src/utils/questionScores.ts` + `src/utils/correctAnswers.ts` | Gamemaster "Wertung pro Frage" breakdown: which team scored on which question, with explicit "keine Wertung" gaps. Two feeds, one row model — the manual `+`/`−` tally (nested `gameIndex → questionKey`, per-game totals *derived*) for normal games, and `scoreHistory` grouped by `questionNumber` for the inline-scored ones. A cell netting several deltas is marked `2×` so a re-judge never reads as "nothing happened" — see [specs/gamemaster-question-scores.md](specs/gamemaster-question-scores.md) |
| `GmInfoField` mixin in `src/types/config.ts` + `src/components/backend/questions/GmInfoField.tsx` | Optional host-only `gmInfo` note on every question type. Show-side games add `gmInfo: q.gmInfo` to their per-question `setGamemasterData` call; `GamemasterView` renders it under the answer unless `hideAnswers`. Not secret (the show receives it), only not rendered there — see [specs/gamemaster-info.md](specs/gamemaster-info.md) |
| `src/entries/{frontend,admin,gamemaster}.tsx` | Three separate React entry points, one per installable PWA (see [specs/pwa.md](specs/pwa.md)) |
| `vite.config.{frontend,admin,gamemaster,dev,shared}.ts` | Per-PWA Vite build configs plus the dev-server multi-entry config |
| `{show,admin,gamemaster}/index.html` | HTML entries for the three PWAs, each with its own manifest; root `/` redirects to `/show/`, scopes are disjoint so all three install separately (see [specs/pwa.md](specs/pwa.md)) |
| `src/hooks/useInstallPrompt.ts` + `src/components/common/InstallButton.tsx` | Cross-browser PWA install button (Chromium native prompt, Safari/Firefox manual-install popover) |
| `src/utils/safePlay.ts` + `src/utils/mediaLoadTimeout.ts` + `src/hooks/usePreloadAsset.ts` + `src/hooks/useGmConnected.ts` + `src/components/common/RetryImage.tsx` + `src/components/common/AssetReloadButton.tsx` | Asset-resilience primitives for audio/video games: `safePlay()` (play with retry + muted-autoplay fallback), `watchMediaLoad()` (slow-load watchdog), `usePreloadAsset` (prefetch via `fetch()` — **never** `new Audio()`/`new Image()`, which leak keep-alive connections and saturate Firefox's 6-per-origin limit), `<RetryImage>`, `useGmConnected()`, `<AssetReloadButton>`. Born from a live-show bug — see [specs/asset-resilience.md](specs/asset-resilience.md) |
| `specs/api/openapi.yaml` | OpenAPI 3.1 for every HTTP route — formal contract for the show/admin/gamemaster PWAs |
| `specs/api/asyncapi.yaml` | AsyncAPI 3.1 for every WebSocket channel at `/api/ws` |
| `specs/api/inventory.md` | Human-readable catalog of every route + channel; source of truth for the YAMLs |
| `docs/replace-frontend.md` / `docs/replace-admin.md` / `docs/replace-gamemaster.md` | Per-zone drop-in replacement guides — which endpoints + channels a replacement PWA must speak |
| `tests/contracts/` | vitest suite validating live server responses against `openapi.yaml` / `asyncapi.yaml` |

### API endpoints

| Endpoint | Returns |
|----------|---------|
| `GET /api/health` | `HealthResponse` — liveness probe for the supervisor's hang watchdog and for clients waiting out an outage; no file system / NAS access |
| `GET /api/settings` | `SettingsResponse` (incl. the resolved `showTitle`, `teamCount`, `pointMode`, `teamColors` + `incompatibleGames`) |
| `GET /api/game/:index` | `GameDataResponse` |
| `GET /api/run-of-show` | `RunOfShowResponse` — the active gameshow's running order with titles (backs the gamemaster "Ablauf" panel) |
| `GET /api/film-stripe/thumb` | `image/webp` — the 720p frame one colour of a film stripe came from (hover preview); cache only, no source or NAS access |
| `GET /api/film-stripe/frame` | `image/jpeg` — one precomputed still of a film (the preview's fallback); cache only, no source or NAS access |
| `POST /api/live-players` | `LivePlayersResponse` — writes the show's player adds/removes into the active gameshow (see specs/players.md) |
| `GET /api/background-music` | `string[]` of MP3 filenames |

Every route and channel is documented in [specs/api/openapi.yaml](specs/api/openapi.yaml) (HTTP) and [specs/api/asyncapi.yaml](specs/api/asyncapi.yaml) (WebSocket), grouped by zone — see [specs/api/README.md](specs/api/README.md) for the overview.

Admin CMS endpoints live under `/api/backend/*` — see [specs/admin-backend.md](specs/admin-backend.md). The WebSocket layer for gamemaster controls and backend events lives in [server/ws.ts](server/ws.ts). Per-video Whisper transcription jobs live under `/api/backend/assets/videos/whisper/*` ([server/whisper-jobs.ts](server/whisper-jobs.ts), setup `npm run whisper:install && npm run whisper:download-model`) — see [specs/whisper-transcription.md](specs/whisper-transcription.md).

---

## 2a. API contracts (first-class discipline)

The three PWAs (show / admin / gamemaster) are physically separate bundles that talk to the backend only via HTTP `/api/*` and WebSocket `/api/ws` — each is drop-in replaceable, but only because the contract is formally documented.

**The rule:** every change to an HTTP route or WebSocket channel MUST update the contract docs in the same commit. **A task is not done if the contract docs don't match the code.**

- Route added/removed/renamed/reshaped → update [specs/api/openapi.yaml](specs/api/openapi.yaml).
- WebSocket channel changed → update [specs/api/asyncapi.yaml](specs/api/asyncapi.yaml) + [server/ws.ts](server/ws.ts) top-comment.
- Zone changes (either kind) → also update [specs/api/inventory.md](specs/api/inventory.md), the OpenAPI tag, and the relevant [docs/replace-*.md](docs/) guide.

```bash
npm run contracts:lint      # redocly + asyncapi validation — must pass with zero errors
npm run test:contracts      # vitest: live server responses validated against schemas
```

`npm run verify` runs both automatically when you touch `specs/api/*.yaml`, so you rarely invoke them by hand. `test:contracts` auto-skips when no dev server is running (safe in CI); for real local verification run `npm run dev` in one terminal and `npm run test:contracts` in another. Full discipline + rationale: [specs/api/README.md](specs/api/README.md).

---

## 3. Spec-Driven Development

**The rule:** write a spec before writing any code. The spec defines *what* to build; implementation follows from it.

### The mandatory sequence

```
Spec → Types → Implementation → Tests → Verify against spec
```

All feature specs live in [`specs/`](specs/) — see [`specs/README.md`](specs/README.md) for the full index, the spec template, and how to write a new one.

### Spec workflow for AI agents

**Every task — new feature or change to existing code — follows this workflow without exception.**

1. **Before starting:** read every spec relevant to the task. If none exists, write one (template in `specs/README.md`) and confirm with the user before proceeding. If one exists but is outdated, update it before writing any code.
2. **During implementation:** tick off acceptance criteria as they are met. If the implementation must deviate from the spec, update the spec first — never silently diverge.
3. **After implementation:** verify every criterion is met — by running tests, manually testing in `npm run dev`, or both.
4. **Keep the spec current:** any behaviour, state shape, API contract, or UI change not in the original spec must be added to it before the task is done. The spec must always match reality.

### State conventions (referenced in specs)

`GameContext.tsx` is the **single source of truth** for all runtime app state.

```typescript
// src/context/GameContext.tsx — current AppState shape
interface AppState {
  settings: GlobalSettings;     // loaded from /api/settings
  teams: TeamState;             // team members + points + scoreHistory (persisted to localStorage)
  settingsLoaded: boolean;
  currentGame: CurrentGame | null;
  currentQuestion: number | null;      // live question; stamped onto each point delta. NOT persisted
  correctAnswersByGame: CorrectAnswersMap;  // gameIndex → questionKey → manual correct-answer tally
}
```

When a spec requires new state, extend `AppState` in this order:
1. Add type to `src/types/game.ts` or `src/types/config.ts`
2. Add field to `AppState`
3. Add `Action` union member
4. Handle in `reducer` (sync localStorage inside reducer, not in components)
5. Initialize in `getInitialState`

**State anti-patterns:**
- **Never** write directly to `localStorage` from a component — gameplay state goes through the reducer. **Documented exception:** device-local UI flags (GM lock / answer visibility in [GamemasterScreen.tsx](src/components/screens/GamemasterScreen.tsx) + [useGamemasterSync.ts](src/hooks/useGamemasterSync.ts), the run-of-show expand flag in [RunOfShowPanel.tsx](src/components/common/RunOfShowPanel.tsx), theme selection in `ThemeContext`) persist directly — they are per-device UI state, not show state. The playthrough store ([gamePlaythroughStore.ts](src/utils/gamePlaythroughStore.ts) — question order, current question, current phase) persists itself to the tab's `sessionStorage`, like `saveQueue`: it is a utility module outside React, per tab by design so a spare show tab never overwrites the projector's position
- **Never** store derived values — compute them from raw state at read time
- **Never** create a second React Context for app state

---

## 4. Game File Conventions

### Single-instance game
```json
// games/trump-oder-hitler.json
{ "type": "simple-quiz", "title": "...", "questions": [...] }
```
Referenced in `gameOrder` as `"trump-oder-hitler"`.

### Multi-instance game
```json
// games/allgemeinwissen.json
{
  "type": "simple-quiz",
  "title": "Allgemeinwissen",
  "instances": {
    "v1": { "questions": [...] },
    "v2": { "title": "Allgemeinwissen v2", "questions": [...] }
  }
}
```
Referenced as `"allgemeinwissen/v1"`. Instance fields override base fields.

**Rules:**
- Content language: **German** — questions, answers, rules, button labels
- Point value follows the gameshow's `pointMode` and is derived once, in `BaseGameWrapper`, from `currentIndex` — never pass or hardcode one (see [specs/point-system.md](specs/point-system.md))
- Type-level examples live in code, not files: `server/example-games.ts` (`EXAMPLE_GAMES`) defines one real example game per type, generated on demand as gitignored `games/beispiel-*.json` — see [specs/example-games.md](specs/example-games.md)
- Run `npm run validate` after any change to a game file or `config.json`
- `config.json` is encrypted with git-crypt — never commit unencrypted
- **`info` field on simple-quiz / bet-quiz questions is rendered as a subtitle ABOVE the question — visible during the question phase, not just on answer reveal.** Treat it as part of the question, never as answer-phase trivia. Do not use `info` for anything that names the answer, gives etymological hints, lists the answer in another language, or otherwise lets a player skip thinking. If the answer-image already gives the answer away (maps, photos, etc.), prefer to omit `info` entirely.
- **Host-only notes go in `gmInfo`, never in `info`.** `gmInfo` renders only in the GM card (under the answer, hidden with "Antworten verstecken"); `info` is shown to players above the question. See [specs/gamemaster-info.md](specs/gamemaster-info.md)

---

## 5. Game Types Reference

Full field semantics + config examples for every type: [GAME_TYPES.md](GAME_TYPES.md).

Every type can be *played* at any team count; the last column says which counts it can be **scored**
at (0 = the no-teams play-through, always allowed). At an unsupported count the server serves the game
`pointSystemEnabled: false` and it plays through without an award — see [specs/team-count.md](specs/team-count.md).

| Type | Questions source | Points awarded by | Scorable at |
|------|-----------------|-------------------|-------------|
| `simple-quiz` | JSON `questions[]` | `AwardPoints` (host picks winner) | 0–4 |
| `bet-quiz` | JSON `questions[]` (with `category`) | Inline per-question (±bet, one team per question); `scoringMode`: `standard` (default — only the answering team) or `transfer` (zero-sum — opponent moves opposite) | 0–4 (`transfer`: 0, 2) |
| `guessing-game` | JSON `questions[]` | `AwardPoints`; `scoringMode`: `auto` (**default** — the show counts the closer team per question and the award screen opens with that team preselected; one press books the positional points) or `standard` (host picks the winner) | 0–4 (`auto`: 0, 2–4) |
| `q1` | JSON `questions[]` (3 true + 1 false) | `AwardPoints` | 0–4 |
| `four-statements` | JSON `questions[]` (up to 4 clues → text/image answer) | `AwardPoints` | 0–4 |
| `fact-or-fake` | JSON `questions[]` | `AwardPoints` | 0–4 |
| `audio-guess` | JSON `questions[]` | `AwardPoints` | 0–4 |
| `video-guess` | JSON `questions[]` | `AwardPoints` | 0–4 |
| `quizjagd` | JSON `{ easy, medium, hard }` | Inline per-question (can be negative) | 0–4 |
| `final-quiz` | JSON `questions[]`, teams bet | Inline per-question, per team | 0–4 |
| `bandle` | JSON `questions[]` with `tracks[]` | `AwardPoints` | 0–4 |
| `image-guess` | JSON `questions[]` | `AwardPoints` | 0–4 |
| `colorguess` | JSON `questions[]` (image + answer; colors auto-extracted server-side) | `AwardPoints` | 0–4 |
| `ranking` | JSON `questions[]` (ordered `answers[]`, progressive reveal; optional `answerAudio` + trigger, optional shuffled `items[]` candidate pool) | `AwardPoints` | 0–4 |
| `wer-kennt-mehr` | JSON `questions[]` (question + *optional* example `answer`/`answerList` — no correct answer exists) | `scoringMode`: `standard` (default — positional points at game end), `count` (inline, higher count wins, tie splits), `count-penalty` (loser also loses the count, floored at 0) | 0–4 (`count`: 0, 2–4; `count-penalty`: 0, 2) |
| `random-frame` | JSON `questions[]` (video + answer; random still frame extracted at runtime via `GET /api/random-frame`, black frames skipped; GM can re-roll, admin prerenders fallback frames) | `AwardPoints` — see [specs/games/random-frame.md](specs/games/random-frame.md) | 0–4 |
| `city-compass` | JSON `questions[]` (hidden `center` city + 3–8 `neighbors`, drawn as inline SVG at their true bearing; km in the label, admin "Auto" fills the list) | `AwardPoints` — see [specs/games/city-compass.md](specs/games/city-compass.md) | 0–4 |
| `venn` | JSON `questions[]` (2–3 category `sets` + `answer`; two circles drawn as inline SVG, the third set is a hint circle) | `AwardPoints` — see [specs/games/venn.md](specs/games/venn.md) | 0–4 |
| `film-stripe` | JSON `questions[]` (video + answer; the film as a stripe of 240 average colours, **precomputed** in the admin and attached by the server as `stripe`; after the reveal, hovering a colour shows its 720p frame) | `AwardPoints` — see [specs/games/film-stripe.md](specs/games/film-stripe.md) | 0–4 |

---

## 6. How to Add a New Game Type

> **Detailed workflow:** [skills/add-gametype/SKILL.md](skills/add-gametype/SKILL.md) — use `/add-gametype` in Claude Code, or read the file directly in GitHub Copilot Chat. Follow it step by step; do not skip the spec phase.

The mandatory sequence: **Spec → Types → Implementation → Tests → Verify**

1. **Spec** — write `specs/games/<type>.md`, confirm with the user before any code
2. **Types** — question + config interfaces in `src/types/config.ts`; extend `GameType` and `GameConfig` unions
2b. **Team support** — declare `supportedTeamCounts` on the type's `GAME_TYPE_INFO` entry (tsc forces this); add a `SCORING_MODE_TEAM_COUNTS` entry if a scoring mode narrows it further. See [specs/team-count.md](specs/team-count.md)
3. **Component** — `src/components/games/MyGame.tsx`, wrapped in `<BaseGameWrapper>`; call `onGameComplete()` when done
4. **Register** — add `case 'my-type':` in `GameFactory.tsx`
5. **Server** — only if questions come from the filesystem; add builder in `server/index.ts`
6. **Validator** — add to `VALID_GAME_TYPES` in `validate-config.ts`; admin needs the type added in `GamesTab.tsx` + `GameEditor.tsx` + `gameTypeInfo.ts` (see skill)
7. **Example fixture** — add to `EXAMPLE_GAMES` in `server/example-games.ts`, with `rules` built from the archetypes in [specs/rules-standard.md](specs/rules-standard.md) (verbatim — never composed from scratch)
8. **Docs** — add section to `GAME_TYPES.md`; update the §5 table in this file
9. **Tests** — `tests/unit/games/MyGame.test.tsx` + e2e stub `tests/e2e/frontend/games/<my-type>.spec.ts` (`test.fixme` at minimum, so the grep-for-coverage property holds)
10. **API contracts** — add the config schema to `specs/api/openapi.yaml` (`GameType` enum + `GameConfig` discriminator)
11. **Verify** — `npm run verify`. A new game type touches `src/types/config.ts` + `GameFactory.tsx`, so it escalates to the full suite and picks up `validate` + `contracts:lint` on its own

---

## How to Add a New Joker

> **Detailed workflow:** `skills/add-joker/SKILL.md` — use `/add-joker` in Claude Code.

Adding a joker is a small, catalog-only change: append a `{ id, name, description }` entry to `JOKER_CATALOG` in [src/data/jokers.ts](src/data/jokers.ts) and add its stroke-SVG icon in `JokerIcon.tsx` (no emoji). Joker effects are resolved manually by the gamemaster — never add effect logic. See [specs/jokers.md](specs/jokers.md) for the full design.

---

## 7. Development Conventions

| Area | Rule |
|------|------|
| Types | All game config types in `src/types/config.ts`. Never create parallel type files for configs |
| State | All mutations via `dispatch()`. localStorage sync happens only inside `reducer` |
| Components | Every game component must use `BaseGameWrapper` — it owns phase transitions |
| Server | Re-reads `config.json` on every request — this is intentional, do not cache it |
| UI text | German only — no English strings in player-facing UI |
| Imports | Use `type` imports: `import type { Foo } from '...'` |
| Media URLs | Never interpolate a raw asset path into a media `src` (or `new Audio()` / `fetch()`) — filenames with `#`/`?`/`&` silently break the request. Build the src via `toMediaSrc()` / `assetUrl()` / `encodeAssetPath()` from [src/utils/assetUrl.ts](src/utils/assetUrl.ts). Config stores **raw** logical paths — encode only at the DOM `src` boundary, never the stored value |
| File exploration | **Never** use `find`, `ls`, `cat`, `head`, or `tail` via Bash for local files — use `Read` / `Glob` / `Grep` (Bash triggers permission prompts). Reserve Bash for git, npm, scripts, and other shell-only operations |
| Specs | Read relevant specs before every task. Update the spec immediately whenever implementation diverges. Never finish a task with a spec that doesn't match what was built |
| API contracts | Every route/channel change updates [specs/api/openapi.yaml](specs/api/openapi.yaml) / [specs/api/asyncapi.yaml](specs/api/asyncapi.yaml) in the same commit; zone changes also update the relevant [docs/replace-*.md](docs/) guide. `npm run verify` runs `contracts:lint` + the contract tests automatically whenever `specs/api/*.yaml` changes. See §2a |
| Verification | **Default: `npm run verify`.** It derives the change set from git and runs only the gates that change set can affect — scoped lint, the affected tsc program(s), `validate` on config/game JSON, `contracts:lint` on `specs/api/*.yaml`, and `vitest related` on the affected tests. Doc-only changes run nothing. It escalates to the full suite by itself when a shared-code file is touched — the authoritative list is `FULL_SUITE_TRIGGERS` in [scripts/verify-changed.cjs](scripts/verify-changed.cjs) (currently `src/types/config.ts`, `src/types/game.ts`, `GameContext.tsx`, `BaseGameWrapper.tsx`, `GameFactory.tsx`, `AwardPoints.tsx`, `src/services/api.ts`, `server/index.ts`, `server/ws.ts`, `server/whisper-jobs.ts`, `validate-config.ts`, `tests/setup.ts`, `vitest.config.ts`, `package.json`). **Do not hand-derive the escalation — let the script decide.** Run `npm run verify:full && npm run validate-assets` before a live show. The `pre-push` hook runs `validate` alone, because `config.json` and `games/*.json` reach GitHub Actions git-crypt encrypted; every other gate runs in `.github/workflows/ci.yml` on push. New features get new tests; changed behaviour gets updated tests — never delete or disable a test to make the suite pass. All selected gates must pass before a task is done |
| Responsive | Every frontend change must be responsive: `clamp()` for font-sizes/padding, Grid/flexbox, media queries on the 576/768/1024/1400px breakpoints. Never fixed widths without a fallback. Admin uses a hamburger drawer below 1024px; the show uses fluid typography |
| Frontend verification | After any frontend change (`.tsx`, `.css`, UI text), verify visually with Playwright screenshots at **375px**, **768px**, **1024px**, and **1920px** BEFORE reporting completion — never assume CSS changes work. Screenshots used for decisions (comparing variants, confirming a direction) must be saved as PNGs in the project root (gitignored), not just shown in chat — they are kept, and auto-pruned only once older than 7 days |
| CSS debugging | Check for global styles that cascade into unrelated components; trace specificity chains before applying narrow fixes. When a first fix fails or the user pushes back, re-examine root cause from scratch — consider simpler explanations first (e.g. box-shadow, not backdrop-filter) |
| JSON trailing newline | Every JSON file must end with a trailing `\n`. Never let a Write/Edit strip the final newline — verify after every JSON edit |
| Image filenames (people) | Name person images `Vorname Nachname.<ext>` — full name, real spaces, proper case. `Matthew Mercer.jpg`, not `mercer.jpg` or `matthew-mercer.jpg` |
| Rules phrasing | Every game's `rules` array must follow the canonical archetypes in [specs/rules-standard.md](specs/rules-standard.md), reused verbatim — task line first, mechanic lines second. A genuinely new mechanic becomes a new Archetype X entry in the spec in the same commit |
| Theme showcase | Every new frontend/admin UI component gets a representative example in [src/components/screens/ThemeShowcase.tsx](src/components/screens/ThemeShowcase.tsx) (`FrontendShowcase` / `AdminShowcase`), on its actual background, so all themes are verifiable at `/theme-showcase` |
| Docs | Top-level docs must stay in sync with the code. Adding/renaming/removing a game type, API endpoint, `AppState` field, or major feature updates every affected doc in the same task: `AGENTS.md` (esp. §5 table, §2 critical files + endpoints), `README.md`, `MODULAR_SYSTEM.md`, `GAME_TYPES.md`, `QUICK_START.md`, `docs/admin-guide.md`, `specs/README.md`. **A task is not done if a doc it affects is out of date** |

---

## 8. What NOT to Do

Every rule in §7 also applies in the negative; this list only adds what §7 doesn't already say:

- **Don't** write directly to `localStorage` from a component (see §3 for the documented GM-zone UI-flag exception)
- **Don't** add a `"games"` key to `config.json` (old format, rejected by validator)
- **Don't** commit `config.json` if git-crypt is not active
- **Don't** bypass `BaseGameWrapper` in a game component
- **Don't** hardcode point values or reintroduce a `pointValue` prop — `BaseGameWrapper` derives it from `currentIndex` + the gameshow's `pointMode`
- **Don't** skip `npm run validate` after config changes
- **Don't** start any task without first reading the relevant spec(s), and don't finish one with a failing test or an out-of-date spec/doc/contract

---

*Update this file whenever new game types, architectural patterns, or spec conventions are added.*
