# Replacing the frontend (show) PWA

This document tells you exactly what contract a drop-in replacement of the show PWA must implement. The show PWA is the player-facing surface served at `/show/` — it renders the active game, team randomization, team points, background music, and all 12 game types.

A replacement can be built in any technology as long as it speaks the HTTP + WebSocket contract described here. The backend makes no assumption about framework or build tool.

## What the show PWA does

- Shows the landing screen with team assignment and (optionally) team randomization.
- Shows the global rules screen.
- Renders the current game via `GameFactory` → one of 12 game components.
- Owns the joker bar, music panel, timer, lightbox, and end-of-game summary.
- Emits live state to the gamemaster over WebSocket: current answer card, current controls, team state, correct-answer tallies.
- Responds to gamemaster commands (`next`, `award`, `use-joker`, …).

The show PWA is the only PWA that participates in the **active-show protocol**: multiple show tabs can connect, but only one is the authoritative "active show" at a time. Inactive shows drop their own writes to the cached gamemaster channels so they don't corrupt what the gamemaster sees.

## Required HTTP endpoints

All return `application/json` unless noted. Full schemas: [openapi.yaml](../specs/api/openapi.yaml).

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/settings` | Global settings for the active gameshow (`showTitle` for the landing-page heading, point system incl. `pointMode`, rules, jokers, clean-install flag, `teamColors` — per-team accent colours, empty when the operator has them off; `players` of the gameshow and the whole `registry` for the add-field autocomplete). |
| `POST` | `/api/live-players` | **Optional.** Write the players added or removed during the show into the active gameshow (`{ add: [{ id } \| { nickname }], remove: [id] }`), so the admin stays in sync. Send it from the active show tab only. See [specs/players.md](../specs/players.md). |
| `GET` | `/api/theme` | Current theme names for frontend + admin. |
| `PUT` | `/api/theme` | Partial theme update (show PWA writes `frontend` key). |
| `GET` | `/api/game/:index` | Resolve `gameOrder[index]` → full `GameConfig` + navigation metadata. |
| `GET` | `/api/background-music` | List of MP3 filenames for the music panel. Optional `?theme=` filter. |
| `GET` | `/api/video-hdr?path=<asset>` | `{ isHdr: boolean }` — decides whether to stream from `/videos-sdr` (HDR source) or `/videos-compressed` (non-HDR). |
| `POST` | `/api/backend/stream-notify` | Body `{ active: boolean }`. Called on every video/audio play+pause so the server throttles background work. (Historical path prefix — this IS a frontend endpoint.) |
| `GET` | `/videos-compressed/:start/:end/:path` | Range-GET H.264 SDR segment stream. |
| `GET` | `/videos-sdr/:start/:end/:path` | Range-GET HDR→SDR tone-mapped segment stream. |
| `GET` | `/api/random-frame?path=<asset>&seed=<n>&variant=<n>&qindex=<n>&start=<s>&end=<s>` | `image/jpeg` — a random still frame from a video (random-frame game). Re-roll by bumping `variant` (the GM rotate counter); for a reachable source it's folded into the seed, for an unreachable source it cycles the per-question prerendered fallback frames (matched by `qindex`). Add `&prerendered=1` to force the downloaded frame (stopgap while a live frame loads). |
| `GET` | `/api/film-stripe/thumb?path=<asset>&i=<n>&v=<createdAt>` | `image/webp` — the 720p frame colour `i` of a film stripe was taken from (hover preview). Cache only; 404 when there is none. The size arrives as `stripe.thumbs`, the cache-buster as `stripe.createdAt`. |
| `GET` | `/api/film-stripe/frame?path=<asset>&i=<n>` | `image/jpeg` — still `i` of a film stripe (film-stripe game) — the hover preview's fallback when a thumbnail is missing. Served from the local cache only; 404 when the stripe was never computed. The colours and the number of stills arrive with the question as `stripe` in `GET /api/game/:index`. |
| `GET` | `/local-assets/**` | Raw asset files (images, audio, videos, background-music, bandle-audio). |
| `GET` | `/api/health` | **Optional.** `{ ok, uptimeSeconds, startedAt }`. The reference show polls it before an automatic page reload, so a reload never lands on the browser's error page while the server is restarting. See [specs/crash-recovery.md](../specs/crash-recovery.md). |

## Required WebSocket channels

One socket at `/api/ws`. Wire format: `{ channel, data }` for payloads, `{ type }` for meta. Full schemas: [asyncapi.yaml](../specs/api/asyncapi.yaml).

### Subscribe to (receive)

| Channel | Cached on server? | Purpose |
|---------|-------------------|---------|
| `show-presence` | no | Targeted to this socket. `{ isActive: boolean }` says whether this tab is the authoritative show. |
| `show-reemit-request` | no | Server asks the active show to re-emit its cached state (after reconnects). |
| `gamemaster-command` | no | Commands emitted by the gamemaster (`next`, `award`, `use-joker`, …). |
| `music-command` | no | **Optional.** `{ action: 'toggle'\|'skip'\|'volume'\|'seek', value?, timestamp }` background-music commands from the gamemaster. Only the active show acts on them, applying them to its background-music player. See [specs/gamemaster-music-control.md](../specs/gamemaster-music-control.md). |
| `gamemaster-team-state-v3` | yes | Team members + points + joker usage + `scoreHistory` (scoring-undo audit log) changes pushed by any other PWA. Covers teams 1-4; `team3`/`team4` are absent in a 0-2 team show — read a missing team as `[]` / `0`. See specs/team-count.md. |
| `show-hold` | yes | `{ active, message? }` panic/pause hold from the gamemaster. While `active`, render a full-screen hold over everything (above the lightbox + music controls). Cached → a reload mid-hold re-receives it. |
| `show-controls-hidden` | yes | **Optional.** `{ hidden }` from the gamemaster. While `hidden`, hide your own control buttons (the gamemaster drives the show); keep displays the audience reads (jokers, selected team, mirrored bets/guesses) visible. Keep any control that has no gamemaster equivalent, such as taking over as the active show. Apply it only while `gm-presence` reports a connected gamemaster: the value is cached and outlives the gamemaster, and a show without one needs its buttons. Cached → a reload re-receives it. |
| `gamemaster-question-tally` | yes | Correct-answer tally changes pushed by any other PWA. |
| `show-deck-session` | yes | **Optional.** `{ id }`. When it differs from the id your stored question orders belong to, deal new orders and drop any resume offer; adopt it when you have none. Changed by the admin's "Alle LocalStorage-Daten löschen" (`POST /api/backend/deck-session/reset`). |
| `content-changed` | no | `{ config?, theme?, games?, filmStripes? }`. On `config`/`games`/`filmStripes`, re-fetch `GET /api/game/:index` (and `/api/settings`) so edits, added games, and added questions apply without a reload. On `theme`, re-fetch `GET /api/theme`. Stay live without reloading. |
| `assets-changed` | no | `{ category }`. On `category === 'background-music'`, re-fetch `GET /api/background-music?theme=<id>` so DAM add/delete/move of music applies without a reload. Keep the running track playing on an add or a delete of a non-current track; only crossfade when the *currently-playing* track is deleted. |

### Publish to (send)

| Channel | Cached? | When to send |
|---------|---------|--------------|
| `gamemaster-answer` | yes | Whenever the visible answer card changes (or `null` when no question is active). Inactive shows must NOT send. |
| `gamemaster-controls` | yes | Whenever available controls / phase / gameIndex change. Inactive shows must NOT send. |
| `gamemaster-team-state-v3` | yes | On every team state mutation (joker used, points changed, roster edited locally). Bump `rev` to `(highest rev seen) + 1` on each mutation, and adopt the inbound `rev` verbatim when applying a peer's snapshot — the server drops a write that doesn't beat its cached rev and returns the cached value instead. Never reset `rev` (a points reset or storage wipe that restarts it at 0 is rejected, resurrecting the old score). |
| `gamemaster-question-tally` | yes | On every correct-answer tally mutation. |
| `music-state` | yes | **Optional.** `{ isPlaying, currentSong, currentTime, duration, volume }` background-music snapshot for the gamemaster's remote-control player. Emit on control changes + ~1 Hz while playing. Only the active show should send. See [specs/gamemaster-music-control.md](../specs/gamemaster-music-control.md). |

### Meta messages (send)

| Type | When to send |
|------|--------------|
| `{ type: 'show-register', id }` | Immediately on every WebSocket connect. Registers this tab as a show client. `id` is a **stable per-tab identity** you must persist in `sessionStorage` (survives reload of the same tab; differs between tabs) — the server uses it to let a reloading active frontend reclaim its slot while a different/background frontend stays inactive. Server decides whether it's the active show. |
| `{ type: 'show-claim', id }` | When the user clicks "take over" on a secondary show tab. Forces this tab to become active and records its `id` as the new owner. |

## Active-show protocol in detail

Whenever `show-presence.isActive === false`, this show must:
- Drop its own writes to `gamemaster-answer` and `gamemaster-controls` (they would overwrite the active show's cached value).
- Still render everything locally as usual (so the user can "take over" and see the right state).
- Stop writing to `localStorage` keys that mirror WS cache, so the active show's state wins on refresh.

When transitioning from `isActive: false` → `true` (via `show-claim`, or by reclaiming your own slot on reconnect when your `id` matches the owner), immediately re-emit:
- current `gamemaster-answer`
- current `gamemaster-controls`

This repopulates the server cache with this show's state rather than leaving the gamemaster staring at the previous active show's stale values.

## State persistence

The reference implementation writes these keys to `localStorage`:

| Key | Shape | Purpose |
|-----|-------|---------|
| `team1` / `team2` | `string[]` | Team members. Survives reload. |
| `team1Name` / `team2Name` | `string` | Optional custom team names. |
| `team1Points` / `team2Points` | `string` | The integer point totals. |
| `team1JokersUsed` / `team2JokersUsed` | `string[]` | Joker ids already spent. |
| `scoreHistory` | `ScoreLogEntry[]` | Scoring-undo audit log; each entry carries `gameIndex` and (for per-question awards) `questionNumber`. |
| `doubleNextGame` | `'team1' \| 'team2'` | Armed Aufholjoker multiplier. |
| `teamOrderSwapped` | `'true' \| 'false'` | Seating-order flip. |
| `teamStateRev` | `string` | Lamport `rev` last published on `gamemaster-team-state-v3`. |
| `currentGame` | `CurrentGame` | `{ currentIndex, totalGames }` — which game is active. |
| `gm:last-answer` | `GamemasterAnswerData` | Last emitted answer card (used for instant-paint on reload before the WS reconnects). |
| `gm:last-controls` | `GamemasterControlsData` | Same as above for controls. |
| `correctAnswersByQuestion` | `Record<gameIndex, Record<questionKey, { team1, team2 }>>` | Correct-answer tally, nested per question. Mirrored to WS cache. |

A replacement is free to pick different keys but must not leak admin-specific state into show localStorage (they share the same origin). When a localStorage write fails (quota full — Firefox shares one quota across all `localhost` ports), the reference show writes the value to the tab's `sessionStorage` as `ls-fallback:<key>` and reads that copy first, so a reload still restores teams and points. See [specs/crash-recovery.md](../specs/crash-recovery.md).

In `sessionStorage` (per tab, so a spare show tab never overwrites the projector's position) the reference show keeps `show:playthrough`: per game the shuffle seed, play order, high-water mark and current question, plus the show's position (game index, gameId, phase) and an open resume offer. A reload of the tab restarts the current game at its title screen in the same order and offers "Zurück zu Frage N" (show hint for 10 s, gamemaster `button` control `resume-previous` until the title screen is left). The snapshot records the server's deck session id (`show-deck-session` channel); when a different id arrives, the stored orders are dropped and every game deals a new order. Optional for a replacement. See [specs/crash-recovery.md](../specs/crash-recovery.md).

The reference show also shows a small dot in the top-left corner when the WebSocket has been closed for more than 3 s, so the host notices a server outage.

## Build & serve contract

- **Mount point**: `/show/` (set `base: "/show/"` in your build tool).
- **Service worker scope**: `/show/` — disjoint from `/admin/` and `/gamemaster/` so each PWA installs separately.
- **Web app manifest**: `manifest.webmanifest` linked from `show/index.html`. `start_url: "/show/"`, `scope: "/show/"`, `display: "standalone"`.
- **Build output**: static files under `dist/client/show/` (or equivalent) served by the same Express process (no separate web server needed).

## Example: minimal flow

```ts
// 1. On mount, read settings + first game.
const settings = await fetch('/api/settings').then(r => r.json());
const game0 = await fetch('/api/game/0').then(r => r.json());

// 2. Open WS and announce as a show client. `id` is a stable per-tab identity:
//    persist it in sessionStorage so a reload of THIS tab keeps the same id
//    (and reclaims the active slot) while other tabs get distinct ids.
let showId = sessionStorage.getItem('show-tab-id');
if (!showId) { showId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; sessionStorage.setItem('show-tab-id', showId); }
const ws = new WebSocket(`ws://${location.host}/api/ws`);
ws.addEventListener('open', () => {
  ws.send(JSON.stringify({ type: 'show-register', id: showId }));
});

// 3. Route messages.
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.channel === 'show-presence') setIsActive(msg.data.isActive);
  else if (msg.channel === 'gamemaster-command') handleCommand(msg.data);
  // ...
});

// 4. Publish answer-card state when the view changes.
function emitAnswer(answer: GamemasterAnswerData | null) {
  if (!isActive) return;
  ws.send(JSON.stringify({ channel: 'gamemaster-answer', data: answer }));
}

// 5. Tell the server you're playing a video (to throttle background work).
fetch('/api/backend/stream-notify', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ active: true }),
});
```

## What NOT to do from a replacement frontend

- **Don't call any `/api/backend/*` endpoint except `stream-notify`.** Those are the admin contract.
- **Don't write to `localStorage` keys scoped to admin or gamemaster.** Each PWA has its own.
- **Don't assume authentication.** There is none. Replacement implementations MAY add it but doing so breaks the current admin + gamemaster PWAs.
- **Don't cache `/api/game/:index` responses across game transitions.** The server re-reads `config.json` per request so edits in the admin are visible immediately; caching defeats this.
