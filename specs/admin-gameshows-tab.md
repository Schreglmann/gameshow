# Spec: Admin Gameshows tab

## Goal
Move gameshow management out of the admin **Config** tab into its own **Gameshows** tab, and make gameshow cards collapsible so a show with many gameshows stays scannable.

## Acceptance criteria
- [ ] A **Gameshows** tab appears in the admin sidebar between **Config** and **Spiele**.
- [ ] The Config tab no longer renders gameshows — only Themes, Global Settings, and Global Rules.
- [ ] The Gameshows tab lets you create (`+ Neue Gameshow`), rename, edit (players, planning, game order, jokers), activate, and delete gameshows — same functionality as before the split.
- [ ] Clicking a player chip's name in the **Spieler** combobox opens the player lightbox (names + games-played history) over the tab. See [player-stats.md](player-stats.md). The combobox picks registry players and can create a new one ("„…“ neu anlegen") — see [players.md](players.md).
- [ ] Each gameshow card is collapsible via a disclosure chevron in its header. When collapsed, the header still shows the name, a game-count chip, the active badge / "Als aktiv setzen" button, and the delete button.
- [ ] The game-count chip (collapsed header) and the expanded-header meta line both show the **total number of questions** across all games in the gameshow next to the game count, e.g. `3 Spiele · 42 Fragen`. The total sums each referenced game/instance's question count (quizjagd buckets summed).
- [ ] The gameshow name is shown as plain text (not an always-on input). Clicking it swaps it for an input; Enter/Blur commits the rename, Escape cancels — the same inline click-to-edit pattern as DAM filenames.
- [ ] On page load (Gameshows tab mount), **only the active gameshow** is expanded; all others are collapsed.
- [ ] Activating a different gameshow while on the page does **not** change which cards are expanded: the previously-expanded card stays open and the newly-activated one is **not** auto-expanded.
- [ ] Creating a new gameshow opens it expanded.
- [ ] Renaming a gameshow keeps its expansion state across the id change.
- [x] Every entry in a game row's game dropdown, in the "Spiel hinzufügen…" picker and in a row's version dropdown has a **↗** link that opens that game in the **Spiele** tab's editor, on a specific instance (see "Jump to a game" below). Clicking it navigates without changing the row. Each game row also has its own **↗** beside the trash button, opening the row's game on the row's instance (the first enabled one while none is picked).
- [ ] Edits autosave to `config.json` and survive a reload — including a reload or tab switch inside the debounce window, see [admin-save-queue.md](admin-save-queue.md).

## State / data changes
- No new `AppState` / `config.json` fields. `GameshowConfig`, `activeGameshow`, `gameshows` unchanged.
- `GameFileSummary` (the `GET /api/backend/games` response item) gains `questionCount?` (single-instance) and `questionCounts?` (per-instance map) so the tab can sum totals without fetching every game file. OpenAPI updated accordingly.
- New shared hook `src/components/backend/useEditableConfig.ts` encapsulates config fetch / save / `content-changed` WS reconciliation / conflict banner, used by both `ConfigTab` and `GameshowsTab`. The debounce and the write itself live in the module-scope save queue (`src/services/saveQueue.ts`), not in the hook — see [admin-save-queue.md](admin-save-queue.md).
- Expand state is **UI-only**, owned by `GameshowsTab` as a `Set<string>` of expanded gameshow ids; initialized once on first config load from `config.activeGameshow`. Not persisted.

## UI behaviour
- Components: new `GameshowsTab.tsx`; `ConfigTab.tsx` (gameshows removed); `GameshowEditor.tsx` (new `expanded` + `onToggleExpand` props, body wrapped); `AdminScreen.tsx` (new `'gameshows'` tab, nav entry + pane).
- Chevron mirrors the existing `gs-jokers-chevron` pattern (`▶` rotates 90° when open) — classes `gs-collapse-toggle` / `gs-collapse-chevron`.
- Name rename mirrors the DAM inline-rename pattern: a `.gs-name-text` span (hover affordance) that, on click, is replaced by an autofocused `.be-input`. `editingName` / `editName` are local `GameshowEditor` state; commit (Enter/Blur) calls `onRename(editName)`, Escape just exits edit mode. `renameGameshow` trims the input, no-ops on empty/unchanged, sets the name and re-derives the id atomically in one `setConfig`.
- Responsive at 375 / 768 / 1024 / 1920 px (header is flex; no fixed widths).

### Jump to a game
- Each dropdown entry is a `.game-combobox-row` holding the select button (`.game-combobox-item`) and a sibling `<a class="game-combobox-open">↗</a>` (a link inside a button is invalid HTML). Title / aria-label: `„<Titel> (<Instanz>)“ im Editor öffnen`.
- The link's `href` is the admin's existing hash route `#games/<file>[/<instance>]` (`gameEditorHash()` in `src/components/backend/openGame.ts`, shared with the player-stats game links), so a plain click opens the editor and Cmd/Ctrl/middle-click opens it in a new tab. `mousedown` is prevented so the input's blur doesn't close the dropdown before the click lands.
- A link to a multi-instance game always names an instance:
  - row dropdown, the row's own game → the row's instance;
  - row dropdown, another game → the instance the row would get if that game were picked (`rowInstanceFor`: same instance name if the game has it, else its only enabled instance) — and when that leaves none, the game's first enabled instance;
  - "Spiel hinzufügen…" picker → the first enabled instance, the one adding the game puts into `gameOrder`;
  - version dropdown → that entry's instance.
  Single-instance games link to `#games/<file>`.
- The row ↗ (`.gs-row-open`, same 24 px footprint as `.be-delete-btn`) sits just before the trash button so it lines up across rows whatever badges a row shows; a row without a game gets an empty `.gs-row-open-spacer` instead.

## Out of scope
- Persisting expand state across reloads or per-user.
- Adding a deep-link hash sub-route for an individual gameshow.
- Any change to gameshow data shape or the activation API.

## Team count + incompatible-game warnings
Each gameshow card carries a **Teams** `<select>` (0–4, default 2) next to the Spieler roster,
writing `GameshowConfig.teamCount` (stored as absent at the default 2). When at least one game in the
`gameOrder` cannot be scored at that count, the card shows a `ConflictBanner`-styled summary and each
affected row gets an **"Ohne Wertung"** badge whose tooltip names the counts the type supports. The
games still play — the server serves them `pointSystemEnabled: false`. See [team-count.md](team-count.md).
