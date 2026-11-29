# Spec: Crash recovery

## Goal

When the Node server dies during a live show, it comes back by itself within about a second and records why it died. The show and gamemaster screens show that the server is unreachable, the projector keeps the main-show slot after the restart, and a reload of the show tab restarts the game it was on, with the same shuffled question order, and offers a one-click way back to the question it was on.

## Acceptance criteria

### Supervisor and crash log
- [x] `npm start` runs `scripts/supervise.cjs`, which starts `node dist/server/server/index.js` with `UV_THREADPOOL_SIZE=32`. The old command is `npm run start:unsupervised`.
- [x] When the server process exits for any reason other than the supervisor itself receiving SIGINT/SIGTERM, the supervisor starts it again. The first restart is immediate, then the delay doubles from 1 s up to 10 s. The delay resets after 60 s of uptime. The supervisor never gives up.
- [x] SIGINT/SIGTERM to the supervisor is forwarded to the server; the supervisor exits after the server has exited and does not restart it.
- [x] Server stdout/stderr go to the console and to `logs/server-YYYY-MM-DD.log`.
- [x] Each unplanned exit appends an entry to `logs/crash.log` (time, exit code or signal, last ~80 stderr lines) and writes `logs/last-crash.json`.
- [x] Hang watchdog: once the server answers `GET /api/health`, the supervisor polls it every 5 s. If it gets no answer for 30 s, it logs "unresponsive", sends SIGKILL and restarts. `SUPERVISE_WATCHDOG=0` disables it.
- [x] `uncaughtException` in the server writes the stack to `logs/crash.log` synchronously, then exits with code 1.
- [x] `unhandledRejection` in the server is logged and the server keeps running.
- [x] A listen error (e.g. `EADDRINUSE`) is logged with a clear message and the server exits with code 1 instead of starting its background work on a server that isn't listening.
- [x] `GET /api/health` returns `{ ok: true, uptimeSeconds, startedAt }` without touching the file system or the NAS.
- [x] The admin System tab shows "Letzter Absturz: <Zeit> – <Grund>" when `logs/last-crash.json` exists (read once at boot, carried as `lastCrash` in the system-status payload).

### Known crash sources
- [x] Every `spawn` of yt-dlp and whisper has an `'error'` listener; a failed spawn becomes a failed job instead of killing the process.
- [x] Every file streamed into an HTTP response goes through `sendFileStream(res, path)`, which answers 404 if the file is gone before headers were sent and otherwise destroys the response. A cache file deleted between `stat` and `open` no longer kills the server. Nor does a client that hangs up while the file is opening (a hover preview moving on): Node 26's `pipeline` throws synchronously into a destroyed response, so the file is closed instead of piped.
- [x] `wss` has an `'error'` listener.
- [x] SIGTERM/SIGINT also close the HTTP server, so the port is free quickly for a restart.

### Main show screen after a restart
- [x] The server writes `activeShowId` to `.show-presence.json` (atomic tmp + rename) whenever it changes and restores it at boot.
- [x] For 15 s after boot, when an owner id was restored, a show tab with a different id does not become the active show, even if it is the only show tab connected.
- [x] When the 15 s window ends and the owner has not reconnected, the normal decision runs again over the show tabs that are connected, so a lone spare tab still becomes active.

### Connection indicators
- [x] The show screen displays a small dot in a corner after the WebSocket has been disconnected for 3 s; it disappears on reconnect. It carries `aria-label` and tooltip "Server getrennt".
- [x] The gamemaster screen displays the banner "Server getrennt – verbinde neu…" after 1.5 s disconnected; it disappears on reconnect.
- [x] A gamemaster command that could not be sent (socket not open) flashes "Befehl nicht gesendet" in the banner.
- [x] Taps on the banner do not advance the show (`data-gm-no-nav`).
- [x] Both components have examples in `ThemeShowcase`.
- [x] Before the chunk-load recovery reloads the page, it waits until `GET /api/health` answers, so a failed chunk during an outage does not reload onto the browser's error page.

### Reload restarts the game
- [x] The playthrough store (shuffle seed, play order, high-water mark, question cursor per game) and the show's current position `{ gameIndex, gameId, phase }` persist in the tab's `sessionStorage` under `show:playthrough`.
- [x] Every reload of the show tab on `/game?index=N` — normal (Cmd+R) or cache-bypassing (Cmd+Shift+R), the show no longer tells them apart — opens game N on its title screen. The question order stays the same (seed + play order are kept); the game's question cursor and high-water mark go back to 0. Other games keep their saved state.
- [x] At boot the show drops React Router's history state, so a game entered via back-navigation does not reopen at its last question (`resumeAtEnd`).
- [x] Points, scores and jokers are not reset: points booked during the restarted game stay, as after a run-of-show jump.
- [x] Corrupt or missing `sessionStorage` falls back to a fresh start without errors.

### Resume offer ("Zurück zu Frage N")
- [x] When the reload happened in the game phase or on the award screen, the store keeps a **resume offer**: the saved phase, question cursor and high-water mark. Reloads on the title or rules screen make no offer.
- [x] The offer applies only when the loaded game matches the saved position (`gameIndex` and `gameId`); otherwise it is dropped.
- [x] Show: while the restarted game is on its title screen, a hint card in the bottom-left corner reads "Seite neu geladen" with a button "Zurück zu Frage N" ("Zurück zum Beispiel" for play index 0, "Zurück zur Punktevergabe" for the award screen, "Zurück zum Spiel" for a game without a question order, e.g. Quizjagd). It disappears after 10 s, when the title screen is left, or when the button is used. A thin bar shows the remaining time. The card hides with the GM's "Show-Buttons ausblenden" toggle.
- [x] Gamemaster: while the restarted game is on its title screen, the landing-phase controls contain a `button` control `resume-previous` with the label "Zurück zu Frage N (vor dem Neuladen)" (same wording rules). No time limit; it disappears when the title screen is left or the offer is used.
- [x] Using the offer (show button or GM `resume-previous` command) jumps straight to the saved phase and, in the game phase, the saved question, and restores the high-water mark. It runs the same side effects as reaching that phase normally (`onRulesShow` for the game phase — fades out background music —, `onNextShow` for the award screen) but does not reset an auto-scored game's tally.
- [x] Leaving the title screen any other way (forward, back, another game) drops the offer for good. A second reload while the offer is still open keeps it.

### Fresh question order after clearing localStorage
- [x] The store is tied to a deck session token in `localStorage` (`show:deckSession`, a random id). The `sessionStorage` snapshot records the token it was written under.
- [x] At boot, when the token is missing (localStorage was cleared) or differs from the snapshot's, the snapshot is discarded: every game deals a new question order, and there is no position or resume offer. A new token is written.
- [x] When the show moves to a different game and the token is missing or changed (localStorage cleared while the tab stayed open), the stored orders are discarded the same way. A live refresh of the running game never checks, so a running game is never re-dealt.
- [x] A missing token counts as "localStorage cleared" only when a new token can be saved (written and read back). When it cannot (storage full, blocked, removed by an extension), the snapshot is kept under its own session — otherwise every reload would discard it and no resume offer would ever appear — and the show logs one `console.warn`.

## State / data changes

- New HTTP endpoint `GET /api/health` → `{ ok: true, uptimeSeconds: number, startedAt: string }`.
- `SystemStatusResponse` gains `lastCrash: { at: string; reason: string } | null` (HTTP `GET /api/backend/system-status` and the `system-status` WS channel).
- New server sidecar `.show-presence.json` → `{ activeShowId: string }` (gitignored).
- New server log folder `logs/` (gitignored): `crash.log`, `last-crash.json`, `server-YYYY-MM-DD.log`.
- `gamePlaythroughStore` entries gain `cursor: number`; the store gains `position: { gameIndex, gameId, phase } | null`, `resumeOffer: { gameIndex, gameId, phase, cursor: number | null, highWater } | null` and the deck session token. Persisted to `sessionStorage` (`show:playthrough`, with `session` + `resumeOffer`) and `localStorage` (`show:deckSession`) by the store itself — a utility module, not a component, like `saveQueue`. No `AppState` change: teams and points keep living in localStorage through the reducer.
- New gamemaster control id `resume-previous` (a `button` control in the landing phase; the command carries no value).

## UI behaviour

- **Show:** `ResumeOfferHint` card in the bottom-left corner (free on the title screen — the timers there run only in the game phase), `clamp()`-sized, no icon. `ConnectionDot` in the top-left corner, `clamp()`-sized, muted red, no text. Visible only after 3 s offline so short blips never flash it for the audience.
- **Gamemaster:** `GmConnectionBanner` across the top of the gamemaster screen.
- **Admin:** one line in the system-status card.

### Limits
- Using the resume offer re-opens the question at its start: the answer is hidden again, clue and reveal steps reset, the award screen's winner selection is lost.
- Inline-scored games (bet-quiz, quizjagd, final-quiz, wer-kennt-mehr `count`) keep the points already booked in team state. The gamemaster must not score the resumed question twice; `scoreHistory` shows what was booked.
- Quizjagd does not use the live question index; its resume offer returns only to the game phase, at the start of the game.
- `sessionStorage` does not survive closing the tab without the browser's session restore.
- A reload while the server is down still fails (no offline caching, see [pwa.md](pwa.md)).
- If the server process is stuck in a NAS kernel call, SIGKILL only takes effect once that call returns (see [nas-freeze-resilience.md](nas-freeze-resilience.md)); the watchdog then restarts it.

## Out of scope

- Persisting the server's WebSocket last-value cache across restarts; the active show re-seeds it on reconnect ([cross-device-gamemaster.md](cross-device-gamemaster.md)).
- Offline caching of the PWAs.
- `npm run dev` supervision (`tsx watch` restarts only on file changes).
