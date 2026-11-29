# Admin Guide — Creating Your Own Gameshow

This guide explains how to **set up the app** and **create your own gameshow** using the Admin Panel.

> **Always prefer the admin** over editing `config.json` / `games/*.json` by hand. The admin validates as you type, keeps file references intact when you rename or move things, and refreshes the running game without a restart. The file-level details in [MODULAR_SYSTEM.md](../MODULAR_SYSTEM.md) are there as a reference, not as the primary workflow.

---

## Table of Contents

1. [Setup & Installation](#1-setup--installation)
2. [Opening the Admin Panel](#2-opening-the-admin-panel)
3. [Creating a Gameshow](#3-creating-a-gameshow)
4. [Creating & Editing Games](#4-creating--editing-games)
   - [Simple Quiz](#simple-quiz)
   - [Bet Quiz (Einsatzquiz)](#bet-quiz)
   - [Guessing Game](#guessing-game)
   - [Q1](#q1)
   - [Four Statements](#four-statements)
   - [Fact or Fake](#fact-or-fake)
   - [Audio Guess](#audio-guess)
   - [Quizjagd](#quizjagd)
   - [Final Quiz](#final-quiz)
   - [Video Guess](#video-guess)
   - [Bandle](#bandle)
   - [Image Guess](#image-guess)
   - [Color Guess](#color-guess)
   - [Ranking](#ranking)
   - [Wer kennt mehr?](#wer-kennt-mehr)
   - [Random Frame (Zufallsbild)](#random-frame-zufallsbild)
   - [City Compass (Städte-Kompass)](#city-compass-städte-kompass)
   - [Schnittmenge (Venn)](#schnittmenge-venn)
   - [Filmstreifen (Film Stripe)](#filmstreifen-film-stripe)
5. [Uploading Media (Images & Audio)](#5-uploading-media-images--audio)
6. [Global Settings](#6-global-settings)
7. [Jokers](#7-jokers)
8. [Managing a Live Session](#8-managing-a-live-session)
9. [Running the Gameshow](#9-running-the-gameshow)

---

## 1. Setup & Installation

### Requirements

- [Node.js](https://nodejs.org/) (v18 or later)
- A terminal

### Steps

**1. Install dependencies**

```bash
npm install
```

**2. Build**

```bash
npm run build
```

`npm start` serves the compiled build from `dist/`, so this must run first on a fresh clone. (For development use `npm run dev` instead — it hot-reloads and needs no prior build.)

**3. Start the server**

```bash
npm start
```

`npm start` runs the server under a small supervisor (`scripts/supervise.cjs`): if the server process dies, it is restarted within about a second, and the crash is written to `logs/crash.log`. Server output is also kept in `logs/server-YYYY-MM-DD.log`. `npm run start:unsupervised` runs the server without it.

**4. Open the app**

```
http://localhost:3000
```

The app is now running. Open it on the computer that will display the game (e.g. connected to a projector or TV).

---

## 2. Opening the Admin Panel

Go to:

```
http://localhost:3000/admin
```

This opens the Admin Panel. It has **five tabs**:

| Tab | Purpose |
|-----|---------|
| **Session** | Manage team names and points during a live session |
| **Config** | Themes, global settings and global rules |
| **Gameshows** | Create gameshows and set the active one |
| **Spiele** | Create and edit game files |
| **Assets** | Upload images and audio files |

![Admin Panel Overview](./screenshots/admin-overview.png)
> *Add screenshot: `docs/screenshots/admin-overview.png` — the admin panel with all tabs visible*

> **Tip:** The Admin Panel never interrupts the game. You can switch between `/` and `/admin` freely at any time.

---

## 3. Creating a Gameshow

A **gameshow** is a named collection of games played in order.

### Step 1 — Go to the Gameshows tab

![Gameshows Tab](./screenshots/admin-gameshows.png)
> *Add screenshot: `docs/screenshots/admin-gameshows.png` — the Gameshows tab*

Each gameshow is shown as a collapsible card. On load, only the **active** gameshow is expanded; the rest are collapsed. Click a card's chevron (▶) to expand or collapse it. Activating a different gameshow while you're on the page doesn't change which cards are open.

### Setting the number of teams

Each gameshow card has a **Teams** dropdown next to the player roster: **0 – ohne Wertung**,
**1 – Publikum gegen die Show**, or **2**–**4 Teams** (default 2). It decides how many teams the
show is played with — the start screen, the header, the award screen and the gamemaster all follow it.

The two lowest settings both run *without any team assignment* — there is no roster to fill in and
no random split, the host just starts the show. They differ only in whether points exist:

- **0 – ohne Wertung**: identical to switching the point system off. The show runs purely to present
  the questions — no score anywhere, no jokers, no award screen at the end of a game.
- **1 – Publikum gegen die Show**: points *are* awarded exactly as usual (one card on the award
  screen, the running score in the header), but there is only one side — the audience plays against
  the show rather than against another team. Rename that side in the admin if you'd rather it read
  "Publikum" than "Team 1".

Some games can only be scored with certain team counts (for example the Einsatzquiz in *transfer*
mode needs exactly two). If your gameshow contains such a game, the card shows a warning and the
affected rows get an **"Ohne Wertung"** badge. Those games still play in full — they simply don't
award points, and the same warning appears on the show's start screen so the host knows in advance.

### Giving each team its own colour

Turn on **Team-Farben** in the *Konfiguration* tab, then pick a colour per team in the
**Team-Farben** card just below it. Once it is on, every place a team appears is marked with
that colour — the start screen's team cards, the score header, the guess and award screens,
the gamemaster's panels and the admin's own team fields. It is always an accent: a coloured
edge plus a small dot next to the team's name, never coloured text or a tinted background,
so the colours cannot make anything harder to read on a projector.

All four colour fields stay editable no matter how many teams the active gameshow uses, so
you can set them up before you decide on the team count. Clear a field (the ✕ next to it) to
let the *theme* decide that team's colour instead — Harry Potter, for instance, brings its own
house colours. With **Team-Farben** switched off, nothing is marked and the show looks exactly
as it did before.

Colours are global: every gameshow on this installation uses the same four. Changing one
reaches a running show within a second, without reloading anything.

### Choosing how points are awarded

Next to the **Teams** dropdown sits a **Punkte** dropdown deciding how each game's result becomes
points. It applies to the whole gameshow:

- **Nach Spielreihenfolge** (default): the classic rule — the first game is worth 1 point, the second
  2, and so on. Later games matter more, so the show stays open until the end.
- **Jedes Spiel 1 Punkt**: every game is worth exactly one point, whatever its position. Use it when
  all rounds should count equally.
- **1 Punkt pro richtiger Antwort**: each team collects one point per correct answer. The count comes
  from the **+ / −** buttons the gamemaster presses during the game, so it only works if someone is
  keeping score there. At the end of a game the award screen no longer asks who won — it lists each
  team's correct answers and the points that follow from them, and the host just confirms. Correct a
  miscount on the gamemaster before confirming; the screen follows along live.

Four game types bring their own scoring and ignore the last setting: the **Einsatzquiz** and the
**Finalrunde** (which pay out the teams' own stakes), the **Quizjagd** (3/5/7 per question) and
**Wer kennt mehr** in its counting modes. If your gameshow contains one of these while
*1 Punkt pro richtiger Antwort* is selected, the card shows a note and the affected rows get an
**"Eigene Wertung"** badge. They still play and still score — just by their own rule.

### Step 2 — Add a new gameshow

Click **"+ Neue Gameshow"**. A new card appears, already expanded for editing.

![New Gameshow Card](./screenshots/admin-config-new-gameshow.png)
> *Add screenshot: `docs/screenshots/admin-config-new-gameshow.png` — a new gameshow card being edited*

- Enter a **name** for your gameshow (e.g. *"Weihnachtsparty 2024"*)
- Optionally fill in **Titel** to give this gameshow its own start-screen heading (empty = the global
  title from the Config tab — see [Global Settings](#6-global-settings))
- Click **"Set as active"** to make it the one that runs when players open the app
- To edit one of the games, click the **↗** next to its trash button, or open a dropdown (game, version or "Spiel hinzufügen…") and click the **↗** next to an entry: the game opens in the **Spiele** tab, on the version that row uses. Cmd/Ctrl-click opens it in a new browser tab.

### Players

Pick the gameshow's players in the **Spieler** field of its card. The suggestions come from the
global player list (the **Spieler** tab, see below). Typing a name that is not in it offers
**„…“ neu anlegen**: enter first name, surname and nickname (Spitzname — leave it empty to use the
first name), and the player is added to the list and to this gameshow at once. Click a player to see which games they already played.

### The Spieler tab

Every player exists once, with a nickname (Spitzname) and usually a first name and a surname. A first
name or a nickname is required, and the same full name can't be added twice; an empty nickname is set
to the first name. The tab lists every player as a whole name — `Michael „Michi“ Huber`, the nickname
only when it differs from the first name — and the search finds players by any of the three names.

Players added during the show (on the show's **Name hinzufügen** field or on the gamemaster) land here
too, with only the nickname they were typed as, marked **Name fehlt**: open them and fill in first
name and surname. Every add and remove during the show also updates the active gameshow's
**Spieler** field.

- **+ Spieler** opens a popup to add a player.
- Click a name to open the player in a lightbox: the names (they save as you type, like every other
  field, and the change reaches every gameshow; a name that already exists shows an error and isn't
  saved until it is fixed) and below them the statistics: which games the player already played
  or has coming up, by gameshow and by game type. ✕, Esc or a click outside close it.
- Clicking a player name anywhere else in the admin (a gameshow's player chips, "Bereits gespielt von"
  in the game editor, the planning lines) opens the same lightbox, without leaving that tab.
- The number next to a name is how many gameshows the player is in (hover lists them).
- ✕ deletes a player; a player who is in a gameshow is removed from it too, after a confirmation.
- The **Aktiv** switch in the lightbox disables a player: they stay in the gameshows they are in (and
  in the statistics), but no field suggests them any more — not in the Gameshows tab, not on the show
  or the gamemaster — unless you type one of their names in full (first name, surname, nickname or the
  full name). The list dims them and marks them **Deaktiviert**.
- A player taken out of their last gameshow (the × on a gameshow's player chip, or a remove on the
  show or the gamemaster) disappears from this tab as well — like a player you delete here, they go
  to a local bin (`players-bin.json`, not committed). Type one of their names in full (first name,
  surname, nickname or full name) in a gameshow's **Spieler** field, or on the show or gamemaster,
  and they are suggested again ("· aus dem Papierkorb"); adding them brings them back as they were. A player you add here and haven't put in
  a gameshow yet stays; deleting a whole gameshow keeps its players.

On the show, players are called by their nickname. Only when two players in the draw share a
nickname does the show add as much of the surname as it takes to tell them apart — usually just the
first letter: "Michi H." / "Michi P.", "Jo Ka." / "Jo Ko.".

### Step 3 — Add games to the gameshow

In the **Game Order** section of your gameshow card:

1. Click **"Add game"**
2. Select a game from the dropdown
3. Drag to reorder, or click the trash icon to remove

![Game Order](./screenshots/admin-config-game-order.png)
> *Add screenshot: `docs/screenshots/admin-config-game-order.png` — the game order list with add/remove/reorder controls*

Changes save automatically, and the save survives leaving the page: switch tabs or close the
editor right after an edit and it is still written. The usual **"Gespeichert"** box in the
bottom-right corner reports it, from whichever tab you are on. If the server is unreachable that
box counts down and keeps retrying on its own — or press **Jetzt versuchen**.

---

## 4. Creating & Editing Games

Go to the **Spiele tab**.

![Games Tab](./screenshots/admin-games.png)
> *Add screenshot: `docs/screenshots/admin-games.png` — the games list with search and game type badges*

### Sorting and filtering the list

The button next to the search field (it shows the current sort, e.g. `Name ↓`) opens sorting and filtering:

- **Sort** by **Name** (default), **Typ**, **Geändert**, **Erstellt** or **Status** (Neu first, Gespielt last). Click the active sort again to reverse it. You can also click a column heading (Titel, Status, Typ, or the date) to sort by it. Sorting by **Geändert** or **Erstellt** adds a column with that date; Name and Status show no date.
- **Filter** — tick one or more of **Neu**, **Ungespielt**, **Gemischt** and **Gespielt** to show only those games. The button then names the filter too, e.g. `Name ↓ · Neu`.

Sort and filter stay set when you switch to another admin tab and come back; reloading the page resets them.

The status is the same badge the gameshow's "Spiel hinzufügen…" picker shows, worked out for the **active gameshow** and its players: **Neu** = never played in an earlier gameshow, **Ungespielt** = played before, but not by these players, **Gemischt** = some of these players know it (for a game with several instances: some instances), **Gespielt** = all of these players already played it. The **Status** sort orders the list by this status, in that order. Without an active gameshow the filter and the Status sort are hidden.

"Erstellt" is the date the game file was first committed to git; a game that is not committed yet shows its last save.

### Creating a new game

Click **"New game"**. A dialog appears:

![New Game Dialog](./screenshots/admin-games-new.png)
> *Add screenshot: `docs/screenshots/admin-games-new.png` — the new game dialog with filename and type fields*

1. Enter a **filename** (e.g. `wissensquiz`)
2. Choose a **game type**
3. Click **Create**

The editor opens automatically.

### Changing a game's type

You can switch a game's type from the **Spieltyp** dropdown in the editor. If the game already has questions and the new type uses a different question format, a warning appears — confirming it discards the existing questions and starts fresh; cancelling keeps the current type. Switching between **Klassisches Quiz** and **Einsatzquiz** keeps the questions (same format), so no warning is shown.

### Disabling a game

Games that aren't good enough to keep offering — but that you don't want to delete — can be **disabled**. In the game editor, toggle **"Spiel deaktiviert"** in the *Grundeinstellungen* card. For multi-instance games you can instead disable a single instance via **"Instanz deaktiviert"** in that instance's header (or the whole game with **"Ganzes Spiel deaktiviert"**).

A disabled game no longer appears when you add games to a gameshow (neither in the picker nor in the Planung overview). Gameshows that **already** use it keep working unchanged — the game still plays, and its row shows a small **"Deaktiviert"** marker so you can see it's still in use. The game also stays in the **Spiele** list so you can re-enable it any time.

### Notes for the gamemaster

Every question editor, for every game type, has an **"Info für Gamemaster (nur GM-Ansicht)"** field. Use it for background facts, pronunciation or "accept also X". The text appears only in the gamemaster view, under the answer, and is never shown on the projector. It is hidden while **"Antworten verstecken"** is on. Anything players should see above the question belongs in the question's regular info field instead. The note is not secret: it is part of the game data the show loads, it is only not displayed there.

---

### Simple Quiz

A standard question-and-answer game.

![Simple Quiz Editor](./screenshots/admin-games-simple-quiz.png)
> *Add screenshot: `docs/screenshots/admin-games-simple-quiz.png` — the simple quiz question editor*

**Each question has:**
- **Question text** — what is shown to the players
- **Answer** — revealed when the host clicks
- **Timer** *(optional)* — countdown timer in seconds
- **Question Image** *(optional)* — shown with the question
- **Answer Image** *(optional)* — shown when the answer is revealed
- **Question Audio** *(optional)* — plays with the question
- **Answer Audio** *(optional)* — plays with the answer
- **Answer List** *(optional)* — show multiple answers (e.g. "Name 5 countries")

To add a question: click **"Add question"** at the bottom of the list.
To reorder: use the **↑ ↓** arrows.
To delete: click the **trash icon**.

---

### Bet Quiz

Also called *Einsatzquiz*. Same question editor as **Simple Quiz** with one extra required field: **Kategorie** (the topic shown before each question). During play, both teams secretly bet a portion of their current points on the question; the gamemaster picks the winning team and enters the bet on the gamemaster panel. Correct = +bet, wrong = −bet. The bet is hard-capped at the team's current points.

---

### Guessing Game

Teams guess a number. The closest team wins.

**Each question has:**
- **Question text** — e.g. *"How tall is the Eiffel Tower in meters?"*
- **Answer** — the correct number (e.g. `330`)
- **Answer Image** *(optional)*

**Punktevergabe** (game-wide dropdown next to "Fragen zufällig anordnen"):
- **Automatisch** *(default)* — the show counts who was closer per question (equidistant guesses count for both teams; the **Beispiel** question never counts). The award screen then names the winner with both teams' counts, and one press awards the points. On the gamemaster you no longer count anything yourself: the score boxes and **Wertung pro Frage** fill in automatically as you reveal each question, and their `+`/`−` buttons are gone, so it is never unclear whether you or the show awarded a question. Starting the game again from its title screen resets that count (the teams' points stay — undo those under **Letzte Wertungen** if you replay a game you already scored). To fix a mistyped guess, submit that question again; after the points are booked, use the undo under **Letzte Wertungen**.
- **Manuell** — you pick the winning team on the award screen yourself, as in every other game.

---

### Q1

Four statements are shown. Three are true, one is false. Teams identify the false one. (Previously named "four-statements".)

**Each question has:**
- **Topic/Question** — the subject (e.g. *"About elephants"*)
- **3 true statements**
- **1 false statement**
- **Explanation** *(optional)* — shown after the answer is revealed

---

### Four Statements

Up to four clue-statements about a target concept. Revealed one at a time; host reveals the answer after the last clue.

**Each question has:**
- **Topic** — prompt shown at the top
- **1–4 statements** (clues)
- **Answer text** *(optional if answerImage set)*
- **Answer image** *(optional if answer set)* — picked from DAM

---

### Fact or Fake

A single statement is shown. Teams vote: true or false?

**Each question has:**
- **Statement** — e.g. *"A group of flamingos is called a flamboyance"*
- **Answer toggle** — set to **Fakt** or **Fake**
- **Explanation** *(optional)*

---

### Audio Guess

Teams identify a song or artist from an audio clip. Questions are based on **audio files** in the Assets tab — there is no question editor for this game type.

![Audio Guess Info](./screenshots/admin-games-audio-guess.png)
> *Add screenshot: `docs/screenshots/admin-games-audio-guess.png` — the audio-guess info panel pointing to the Assets tab*

To set up an Audio Guess game:

1. Go to the **Assets tab**
2. Open the **Audio-Guess** category
3. Create a folder for each question. **The folder name is the answer** shown to players.
4. Upload the audio file(s) into that folder.
5. Prefix a folder with `Beispiel_` to mark it as an example question (shown before the real game)

```
audio-guess/
├── Beispiel_Bohemian Rhapsody/    ← example question
│   └── clip.mp3
├── Hotel California/              ← real question
│   └── clip.mp3
└── Africa - Toto/
    └── clip.mp3
```

---

### Quizjagd

Teams take turns choosing a difficulty (3, 5, or 7 points) and answering questions.

**Settings:**
- **Questions per team** — how many turns each team gets

**Each question has:**
- **Question text**
- **Answer**
- **Difficulty** — 3 (easy), 5 (medium), or 7 (hard)
- **Is Example** toggle — marks the question as a practice round

---

### Final Quiz

A fast buzzer round. The host taps the team that buzzed in first.

**Each question has:**
- **Question text**
- **Answer**
- **Answer Image** *(optional)*

---

### Video Guess

A short video clip plays; teams identify the movie, show, or scene. Videos are transcoded on the fly and cached locally, so playback during the show never waits on encoding.

**Each question has:**
- **Video file** (picked from the Videos asset category)
- **Answer**
- Optional: start/end markers, subtitle language/track

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference.

---

### Bandle

A song plays in progressively longer intros (Bandle-style). Earlier guesses score more points; the host picks the winning team.

**Each question has:**
- **Tracks** (list of audio snippets revealed in order)
- **Title / artist** as the expected answer

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference.

---

### Image Guess

An image is revealed progressively (e.g. pixelated, blurred, or cropped). Teams guess the subject; the host reveals the full image and awards points.

**Each question has:**
- **Image file** (picked from the Images asset category)
- **Answer**
- Optional reveal settings

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference.

---

### Color Guess

Teams see only a pie chart of the dominant colors of a photo or logo (PNG/JPG/SVG) and guess what it shows. On reveal, the host shows the original image next to the chart. Colors are extracted automatically on the server when the image is uploaded — authors only provide the image and the answer.

**Each question has:**
- **Image file** (picked from the Images asset category — `.png`, `.jpg`, `.jpeg`, `.webp`, or `.svg`)
- **Answer**

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference and [specs/games/colorguess.md](../specs/games/colorguess.md) for behaviour details.

---

### Ranking

Teams guess the answers to a question in the correct order (e.g. *"Top 5 highest-grossing films of 2023 — in order"*). The host reveals one rank at a time; holding the **→** key reveals all remaining answers at once.

**Each question has:**
- **Question text** — the prompt
- **Topic** *(optional)* — subtitle rendered under the question
- **Answers** — ordered list, index 0 = rank 1

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference and [specs/games/ranking.md](../specs/games/ranking.md) for behaviour details.

---

### Wer kennt mehr?

A **final** game where both teams name as many of a given thing as possible (e.g. *"Nennt so viele europäische Hauptstädte wie möglich"*). The host counts how many each team named; the team that named more wins the round and scores **points equal to that count**. A tie splits the points. Because counts can be large, it can swing the global score hard.

**Each question has:**
- **Question / task** — the prompt (or a question image)
- **Question image** *(optional)* — shown with the prompt (no answer image)
- **Zusatzinfo** *(optional)* — subtitle above the question
- **Example answer / example list** — a single example or a compact list, shown on reveal so the host can verify counts
- **Timer** *(optional)* — time limit in seconds

When playing: reveal the examples, enter the higher count, toggle the winning team (select both for a tie), then press **Punkte vergeben**. The first question is a non-scoring **Beispiel** (practice) round.

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference and [specs/games/wer-kennt-mehr.md](../specs/games/wer-kennt-mehr.md) for behaviour details.

---

### Random Frame (Zufallsbild)

Players see a **single random still frame** pulled from a video and guess which movie/show it is from. The frame is extracted live by the server, which automatically skips near-black frames.

**Each question has:**
- **Video** — pick the source video from the DAM
- **Answer (film)** — the title players must guess (auto-filled from the filename when you pick the video)
- **Frage** *(optional)* — a custom prompt (defaults to *"Aus welchem Film stammt dieses Bild?"*)
- **Antwort-Bild** *(optional)* — e.g. a poster, shown with the answer on reveal
- **Start / Ende (Sek.)** *(optional)* — the time window the random frame is taken from, so it skips the intro/outro. Left empty, it defaults to a fraction of the whole runtime (start 5 %, end 92 %) so frames are spread across the entire film, not bunched near the start

When playing: if the shown frame is bad (e.g. all black), press **Neues Bild** on the gamemaster screen to re-roll a fresh one. While the answer is revealed you can also pre-roll the **next** question's frame with **Neues nächstes Bild**. The first question is a non-scoring **Beispiel** round.

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference and [specs/games/random-frame.md](../specs/games/random-frame.md) for behaviour details.

---

### City Compass (Städte-Kompass)

A compass rose with a `?` in the middle and named cities around it, each at the true bearing it has from the hidden city. Teams name the city in the middle.

**Each question has:**
- **Gesuchte Stadt (Zentrum)** — search for the city teams have to name. Picking it fills in its coordinates
- **Nachbarstädte** — the cities drawn around it, 3 to 8 of them. Use ↑/↓ to reorder; the order is the reveal order. Each row shows how far away and in which direction the city lies. A city further than 2000 km is marked in red
- In every city field you can type a few letters and then use ↑/↓ and Enter — with only one match, Enter takes it straight away. Escape closes the list
- **Fragetext** *(optional)* — a custom prompt (defaults to *"Welche Stadt liegt im Zentrum?"*)
- **Zusatzinfo** *(optional)* — a subtitle above the question. Do not put anything in it that gives the answer away
- **Bild zur Auflösung** *(optional)* — shown with the answer on reveal

**The Auto button.** Pick the center city, then press **Auto** and the neighbor list fills itself: mostly capitals and large cities, plus one regional town, spread around the compass and across near and far distances. **Neu würfeln** gives a genuinely different set — city size counts only weakly, so the same handful of big capitals does not come back every time. The dropdowns next to it set how many cities to use (3–8) and how hard the question should be — *Leicht* leans on nearer, better-known cities, *Schwer* on distant ones and drops the regional town. You can always add or remove cities by hand afterwards, and the preview below shows exactly what the audience will see.

**Two settings apply to the whole instance:**
- **Entfernungen anzeigen** — off by default, which leaves the angles as the only clue. Switch it on to print the km next to every city, which makes the question noticeably easier
- **Aufdecken** — *Alle auf einmal* (the default) shows the full constellation; *Schrittweise* starts with two cities and adds one on each host advance

Editing a question while the show is running is safe: swap a city and the rose redraws on the stage screen within a second, without jumping to a different question.

See [GAME_TYPES.md](../GAME_TYPES.md) for the full field reference and [specs/games/city-compass.md](../specs/games/city-compass.md) for behaviour details.

---

### Schnittmenge (Venn)

Two overlapping circles, each with a category. Teams name the term that fits both — *Planet* and *Schokoriegel* give *Mars*.

**Each question has:**
- **Kategorie 1** and **Kategorie 2** — the two circles the question opens with. They should already have one clear answer
- **Hinweis-Kategorie** *(optional)* — a third category. It appears as a dashed third circle when the host advances, before the answer
- **Antwort** — the term that fits every category
- **Antwort-Bild** *(optional)* — shown with the answer
- **Vorschau** — the diagram as the audience will see it, once two categories are filled in

Every category has to really contain the answer. Long category names are set smaller or broken into two lines automatically; check the preview.

See [GAME_TYPES.md](../GAME_TYPES.md) for the field reference and [specs/games/venn.md](../specs/games/venn.md) for behaviour details.

---

### Filmstreifen (Film Stripe)

A whole film shown as one stripe of colours, left to right in film order. Teams name the film. After the reveal, the frame behind each colour can be shown.

**Each question has:**
- **Video** — the film. Picking it fills in the answer from the file name
- **Antwort** — the film title
- **Frage** *(optional)* — a custom prompt (defaults to *"Welcher Film ist das?"*)
- **Antwort-Bild** *(optional)* — shown with the answer; the film poster works well

**Streifen berechnen.** The stripe is not computed during the show. Press **Streifen berechnen** above the questions once the films are chosen: the server samples every film and stores the stripe and the preview frames locally. This takes up to a few minutes per film (about three for a 4K film on the local disk, longer from the NAS); the progress bar shows the film being worked on, and the job also appears in the System tab. Films that already have a current stripe are skipped.

Under each video field you see the stripe as a thin preview. Point at or click a colour (on touch: tap, or hold and slide) to see the frame it was taken from (720p), the colour computed from it, and where in the film it is. The same works on the stripe in the show and on the gamemaster card (where it also shows the frame large on the show) — but there only after the answer is revealed. *"kein Streifen berechnet"* means the film will show a notice on stage instead of a stripe. *"Streifen veraltet"* means the video file was replaced since, or the stripe was computed by an older version — compute again. A stripe from before the hover preview existed shows the nearest still until it is computed again.

Once computed, the game runs without the video files: you can prepare at home with the NAS mounted and play at the venue without it.

See [GAME_TYPES.md](../GAME_TYPES.md) for the field reference and [specs/games/film-stripe.md](../specs/games/film-stripe.md) for behaviour details.

---

### Multi-Instance Games

Any game type can have **multiple instances** — separate question sets that share one game file. This is useful when you want to reuse the same game format across different gameshows.

![Multi-Instance Tabs](./screenshots/admin-games-instances.png)
> *Add screenshot: `docs/screenshots/admin-games-instances.png` — the tab bar showing multiple instances (v1, v2, etc.)*

To add an instance: click **"+"** in the tab bar.
To rename: double-click the active tab.
To reference in a gameshow: use `gamename/instancename` (e.g. `wissensquiz/v2`).

---

## 5. Uploading Media (Images & Audio)

Go to the **Assets tab**.

![Assets Tab](./screenshots/admin-assets.png)
> *Add screenshot: `docs/screenshots/admin-assets.png` — the assets tab with the four category tabs (Bilder, Audio, Audio-Guess, Hintergrundmusik)*

There are four categories:

| Category | Contents |
|----------|----------|
| **Bilder** | Images used in questions |
| **Audio** | Audio clips used in questions |
| **Audio-Guess** | Audio clips for the Audio Guess game type |
| **Hintergrundmusik** | Background music tracks |

### Uploading files

Drag and drop files onto the upload zone, or click to open a file picker.

![Upload Zone](./screenshots/admin-assets-upload.png)
> *Add screenshot: `docs/screenshots/admin-assets-upload.png` — the drag-and-drop upload zone*

### Organizing with folders

Click **"New folder"** to create a subfolder. Drag files between folders to move them.

> **Note:** When you move a file, all game files that reference it are updated automatically.

### Merging duplicate assets

If the same media was uploaded twice under different filenames (e.g. `in-the-end-linkin-park.jpg` and `in-the-end.jpg`), you can merge them into one:

1. Open the asset preview (click an image, audio, or video card).
2. Click **⇆ Zusammenführen** in the modal header.
3. Pick the second asset in the picker — all folders of the current category are searchable.
4. Compare the two assets side-by-side, choose which file to **keep**, and confirm.

The kept file stays; the other is deleted. Every game that referenced the deleted file is rewritten to point at the kept file. For image merges, a small alias note is written so the auto-cover/poster downloaders won't re-create the deleted filename the next time they run. When merging audio or video files that each have an auto-generated cover, the matching covers are merged in the same step.

### Replacing low-resolution images

The DAM flags images smaller than the projector render size with a "Niedrige Auflösung" filter. To swap one out, open the image and click **↻ Ersetzen**. The modal has four tabs:

1. **Suchen** — search the web (DuckDuckGo, Wikimedia Commons, GitHub-SVG logos).
2. **URL einfügen** — paste a direct image URL.
3. **Datei / Einfügen** — drag-and-drop, file picker, or Strg+V from clipboard.
4. **AI hochskalieren** — local-AI upscale via Real-ESRGAN. Pick a model + scale, click **Vorschau erstellen** (~3-8 s), and confirm — no internet needed. Requires `npm run upscaler:install` once; on Linux also `sudo apt install libvulkan1 mesa-vulkan-drivers`. The upscaler refuses SVG and GIF sources, and warns about images already at projector resolution or in text-heavy categories like `Logos/`. See [specs/dam-image-upscale.md](../specs/dam-image-upscale.md).

In all four cases the original bytes are backed up under `local-assets/images/.replace-backups/` before the swap.

### Using images in questions

In the Simple Quiz editor, click the image field and pick an uploaded image from the asset browser.

You can also paste an image into the picker. Copy an image, or the URL of an image, and press **Strg+V** (**⌘V** on a Mac) while the picker is open. This works in both **DAM** and **🌐 Online** mode. The picker shows a preview; choose the target folder under **Speichern in:** and click **✓ Übernehmen**. The image is saved to the DAM and set on the question. A clipboard image is named `pasted-<Datum>.png`; an image from a URL keeps the file name from the URL. **Verwerfen** or Esc discards the paste.

To change or improve an image that is already on a question, click its thumbnail, either in the collapsed question row or in the image field. The enlarged view shows the image's size in pixels and two buttons:

- **↻ Ersetzen** opens the same picker as **Ändern** (DAM, **🌐 Online**, Strg+V). The picked image is set on this question only; the old file and other games stay unchanged.
- **✨ Hochskalieren** opens the replace dialog of the Assets tab on its **AI hochskalieren** tab. It only appears when the image's resolution is too low for the game, by the same rule as the Assets tab's **Niedrige Auflösung** filter (smaller than 1920 × 540, or 1920 × 648 in Bilderrätsel), and only for JPG, PNG and WebP. The result overwrites the file in the DAM, so every game that uses it gets the new version. The dialog's other tabs (search, URL, file) replace the file's content the same way.

![Image Picker](./screenshots/admin-assets-image-picker.png)
> *Add screenshot: `docs/screenshots/admin-assets-image-picker.png` — the image picker lightbox*

### Loading audio or video from YouTube in a question

Audio and video fields in the game editor can take a track straight from YouTube, without going through the Assets tab first:

1. Click the audio or video field (or **Ändern**) and switch the picker from **DAM** to **▶ YouTube**.
2. Search by keyword, or paste a YouTube link into **URL einfügen** and press **Vorschau**.
3. Click a result to open the preview player and check that it is the right video. **Auf YouTube öffnen ↗** opens it on YouTube, for videos that can't be played embedded. The **✕** in the preview's corner (or Esc) closes the preview.
4. Choose the target folder under **Speichern in:** and click **✓ Herunterladen**.

Progress shows in the download tracker. When it finishes, the file is in the DAM and set on the question. Audio is normalized and gets the YouTube thumbnail as its cover, the same as a download from the Assets tab. If you close the picker during the download, the file still lands in the DAM, but the question is left unchanged.

### Background music

Upload audio files to **Hintergrundmusik**. They play continuously during the gameshow with 3-second crossfades between tracks.

Tracks in a theme subfolder (e.g. `Hintergrundmusik/maerchen/`) play while that theme is active; a theme without its own folder content falls back to the root-level tracks. To always play the root-level tracks regardless of the theme, switch off **Theme-Hintergrundmusik verwenden** (Config tab → "Globale Einstellungen"). The change reaches a running show without a reload.

---

## 6. Global Settings

Go to the **Config tab** and scroll to the top.

![Global Settings](./screenshots/admin-config-settings.png)
> *Add screenshot: `docs/screenshots/admin-config-settings.png` — the global settings section with toggles*

| Setting | What it does |
|---------|-------------|
| **Titel der Show** | The heading on the start screen (also the gamemaster's label and the browser tab title). Leave it empty for the built-in *"Game Show"*. A single gameshow can override it — see below. |
| **Point system enabled** | Show/hide team scores in the header and the points-awarding screen |
| **Team randomization enabled** | Show/hide the home screen where players enter their names |

### Naming the show

The **Titel der Show** field replaces the *"Game Show"* heading players see on the start screen —
enter *"Sommerfest Quiz 2026"* and that is what goes on the projector.

If your gameshows each need their own title, leave the global field as the fallback and fill in the
**Titel** field on the gameshow card in the **Gameshows tab** instead: it applies whenever that
gameshow is the active one, and its placeholder shows the global title it would otherwise inherit.
Clearing it goes back to inheriting. The change reaches a running show immediately — no reload.

### Global rules

Add rules that are shown to all players before the first game. Click **"Add rule"** to add a rule line.

![Global Rules](./screenshots/admin-config-rules.png)
> *Add screenshot: `docs/screenshots/admin-config-rules.png` — the global rules editor*

---

## 7. Jokers

Each gameshow can offer a set of **jokers** — single-use powers a team can spend during the show. Open the **Gameshows tab**, expand the gameshow card, and find the **"Verfügbare Joker"** checklist to enable or disable individual jokers.

- The catalog is fixed and lives in `src/data/jokers.ts`. To add a new joker, run the `add-joker` skill (see `skills/add-joker/SKILL.md`).
- Each enabled joker appears as a row of icons at the bottom of the player screen during every phase.
- Teams spend a joker by clicking its icon; the gamemaster can also mark jokers used remotely. While **Show-Buttons ausblenden** is on, the icons stay visible but only the gamemaster can mark them.
- Each joker is single-use **per team** — the effect is resolved manually by the gamemaster.
- **Joker pro Spiel zurücksetzen** (Config tab → "Globale Einstellungen" toggle; hover for details): off (default) = each joker is one use for the whole show; on = every joker *except* the Aufholjoker becomes available again at the start of each game. The Aufholjoker is always one-use-per-show.
- Jokers cannot be used in the last game of a gameshow, unless "Joker im letzten Spiel erlauben" is enabled.
- When a gameshow has any joker enabled, the **Regelwerk** (global rules) screen shown before the first game automatically appends a generic explanation of the joker mechanic for players — no need to add a joker line to the global rules by hand.
- That explanation text is editable in the **Config tab** under **"Joker-Regeln"** (right below "Globale Regeln"). It is prefilled with a sensible default, so you only edit it if you want different wording. It appears only while the active gameshow has jokers enabled.

See [specs/jokers.md](../specs/jokers.md) for the full design.

---

## 8. Managing a Live Session

Go to the **Session tab** during a live game.

![Session Tab](./screenshots/admin-session.png)
> *Add screenshot: `docs/screenshots/admin-session.png` — the session tab with team name fields and point inputs*

From here you can:
- **Edit team names and members** — the members field lists full names, separated by commas. A
  player can only be in one team once; a duplicate is refused and the field keeps your text
- **Edit points directly** — correct a mistake by entering the right number
- **Reset points** — set both teams back to 0
- **Clear session data** — wipe all stored data (requires double confirmation)

---

## 9. Running the Gameshow

### Before the event

1. Set up your gameshow in the **Config tab**
2. Create all your games in the **Spiele tab**
3. Upload all media in the **Assets tab**
4. Add background music if desired
5. Validate: open the app at `http://localhost:3000` and click through a test run

### During the event

1. Open `http://localhost:3000` on the display (projector/TV)
2. Open `http://localhost:3000/admin` on your host device (tablet/laptop)
3. The gameshow's players are drawn into teams in the background and listed on the home screen without their teams; add or remove names there or on the gamemaster. The gamemaster previews the draw, taps a player to move or remove them, can press **Neu mischen**, and reveals the teams with **Teams zuweisen** (**Zuweisung verbergen** takes them off the show again, keeping the draw)
4. Navigate with **arrow keys** or by **clicking**
5. After each game, award points to the winning team
6. The app ends automatically on the summary screen

### Tips

- The admin panel never interrupts the game — you can check or correct things at any time
- Points can be manually corrected in the **Session tab** if you make a mistake
- Use **keyboard shortcuts** (`→` to advance, `←` to go back) for smooth presenting
- If you run the show from the gamemaster, press **Show-Buttons ausblenden** in its toolbar. The projector then hides its own buttons (Weiter, Richtig/Falsch, the music player, …). Joker icons, the team picks on the points screen and the entered bets and guesses stay visible. On the start screen a click anywhere on the projector (or the right arrow, down arrow or space key) then takes the next step: it reveals the drawn teams, and the next click continues to the rules. Press **Show-Buttons einblenden** to bring the buttons back. The setting applies to every show screen and stays on when the projector reloads. It only takes effect while a gamemaster is connected: if the gamemaster device drops out, the projector shows its buttons again so the show can carry on without it.

### If the server crashes

With `npm start`, a crashed server restarts by itself within about a second. Nothing needs to be reloaded:

- The show and the gamemaster reconnect on their own. While the server is unreachable, the show displays a small red dot in the top-left corner (after 3 s), and the gamemaster displays "Server getrennt – verbinde neu…". A command tapped in that state is **not** sent ("Befehl nicht gesendet") — tap it again once the banner is gone.
- The projector stays the main show, even if a second show tab is open.
- If you do reload the show tab, the current game starts again at its title screen, with the questions in the same order. For 10 seconds a card in the bottom-left corner offers **Zurück zu Frage N** (or **Zurück zur Punktevergabe**); the gamemaster shows the same button until you move on. It reopens the question at its start: the answer is hidden again. Points already awarded stay — don't award that question twice.
- Before a new gameshow, press **Alles löschen** in the admin's Session tab ("Alle LocalStorage-Daten löschen"). Besides the team data it tells every open show to mix all questions anew; there is no "Zurück zu Frage N" afterwards. Clearing localStorage in the browser's DevTools does not change the question order.
- The **System** tab shows "Letzter Absturz" with the time and reason. The full trace is in `logs/crash.log`.

---

*For player instructions, see the [User Guide](./user-guide.md).*
