# Gameshow

A browser-based team quiz gameshow for live events. Up to four teams compete across multiple game rounds (or none at all, for a pure play-through). The host controls the app from any device on the same network.

---

## Table of Contents

- [How to Play](#how-to-play)
  - [Starting the Game](#1-starting-the-game)
  - [Rules Screen](#2-rules-screen)
  - [During a Game](#3-during-a-game)
  - [Game Types](#4-game-types)
  - [Awarding Points](#5-awarding-points)
  - [Background Music](#6-background-music)
  - [End of the Gameshow](#7-end-of-the-gameshow)
- [Admin & Setup](#admin--setup)
- [Developer Docs](#developer-docs)

---

## How to Play

0–4 teams compete across multiple rounds — set per gameshow in the admin. The host drives the app — players just watch and answer.

### 1. Starting the Game

Open the app in a browser. You will see the **Home Screen**.

![Home Screen](./docs/screenshots/home-screen.png)

The players configured for the gameshow are listed on the home screen. Every player has a first name, a surname and a nickname (Spitzname); the show calls them by nickname, and only when two players share a nickname does it add as much of the surname as it takes to tell them apart ("Michi H." / "Michi P."). Add anyone else with the **Name hinzufügen** field, which suggests the known players while you type; a name that isn't known is added as written (several at once separated by commas). Remove a name with the ✕ next to it. A player who is already in the draw can't be added twice. Every add and remove on the show or the gamemaster also updates the gameshow's player list in the admin; a new name becomes a player with only a nickname, to be completed in the **Spieler** tab.

The app draws the teams in the background straight away and keeps them hidden. The gamemaster sees the draw on their phone: tapping a player opens a menu to move them to another team or remove them, and **Neu mischen** draws again. Adding or removing a player later only places or removes that one player. Click **Teams zuweisen** to show the teams; moving players and **Neu mischen** keep working after that. Revealed too early? **Zuweisung verbergen** on the gamemaster puts the show back to the player list without changing the draw.

> **Tip:** If the team randomization screen does not appear, the host has disabled it — the game starts directly.

---

### 2. Rules Screen

Before the first game, the global rules of the gameshow are shown.

![Rules Screen](./docs/screenshots/rules-screen.png)

Read the rules, then click **Weiter** or press the **→ right arrow key** to continue.

---

### 3. During a Game

The header at the top of the screen always shows both **team names**, their **scores**, and which game you are on (e.g. *Spiel 2 von 5*).

![Game Header](./docs/screenshots/header.png)

**Navigation**

| Action | Key / Click |
|--------|-------------|
| Next step / reveal answer | `→` Arrow, `Space`, `Enter`, or click anywhere |
| Go back (where supported) | `←` Arrow or `Backspace` |

---

### 4. Game Types

#### Simple Quiz

A question is shown. Both teams discuss and give their answer. The host then reveals the correct answer and awards points to the winning team.

![Simple Quiz — Question](./docs/screenshots/simple-quiz-question.png)

![Simple Quiz — Answer revealed](./docs/screenshots/simple-quiz-answer.png)

---

#### Bet Quiz (Einsatzquiz)

Before each question the category is revealed. Both teams **secretly wager** a portion of their current points. The team with the higher bet answers — correct gains the bet, wrong loses it. The gamemaster enters the winning team and their bet on the gamemaster panel; bets are hard-capped at the team's current points.

---

#### Guessing Game (Schätzspiel)

A numerical question is asked (e.g. *"How tall is the Eiffel Tower in meters?"*). Both teams write down a number — the team **closest** to the correct answer wins.

![Guessing Game](./docs/screenshots/guessing-game.png)

---

#### Q1 (Vier Aussagen)

Four statements about a topic are shown. **Three are true, one is false.** Teams pick the statement they think is wrong. The host then reveals the answer. (This game was previously named "four-statements".)

![Q1](./docs/screenshots/q1.png)

---

#### Four Statements (Hinweise raten)

Up to four clue-statements are revealed one at a time. Teams guess the target concept; host reveals the answer (text and/or image) after the last clue.

---

#### Fact or Fake (Fakt oder Fake)

A single statement is shown. Teams decide: **Fakt** (true) or **Fake** (false)? The host reveals the answer and an explanation.

![Fact or Fake](./docs/screenshots/fact-or-fake.png)

---

#### Audio Guess (Audio-Raten)

A music clip plays automatically. Teams try to identify the **song or artist**.

![Audio Guess](./docs/screenshots/audio-guess.png)

> Background music fades out automatically during this game type.

---

#### Video Guess (Video-Raten)

A short video clip plays. Teams try to identify the **movie, show, or scene**. The host reveals the answer; points are awarded via the points screen.

> Videos are transcoded on the fly and cached locally for smooth playback without live encoding during the show.

---

#### Bandle

A song plays in progressively longer snippets (Bandle-style). The first team to correctly name **title and artist** wins; the earlier they guess, the higher the points. The host picks the winner.

---

#### Image Guess (Bild-Raten)

An image is revealed progressively (blurred, pixelated, or cropped). Teams guess the **subject** (e.g. a movie, celebrity, or location). The host reveals the full image and awards points to the winner.

---

#### Color Guess (Farb-Puzzle)

Teams see only an auto-generated pie chart of a photo or logo's dominant colors (each wedge labelled with its percentage, hex revealed on hover). They guess what the image is; on reveal, the original image appears next to the chart. Works for PNG, JPG, and SVG — colors are extracted automatically on upload.

---

#### Ranking (Bestenlisten)

Teams guess the answers to a question in the correct order (e.g. *"Top 5 highest-grossing films of 2023 — in order"*). The host reveals one rank at a time, stacked below the question. Holding the **→** key reveals all remaining answers at once.

---

#### Quizjagd

Teams take turns. The active team picks a **difficulty level**, then answers a question:

| Difficulty | Points won / lost |
|------------|------------------|
| Easy | 3 |
| Medium | 5 |
| Hard | 7 |

Correct answer → points earned. Wrong answer → points deducted (minimum 0). Points are awarded **immediately** without a separate screen.

![Quizjagd](./docs/screenshots/quizjagd.png)

---

#### Final Quiz

A fast-paced buzzer round. The host reads a question and taps the team that buzzed in first. Correct = +1 point. Wrong = the other team gets a chance.

![Final Quiz](./docs/screenshots/final-quiz.png)

---

#### Random Frame (Zufallsbild)

The host picks a video; players see a **single random still frame** pulled from it and guess which movie/show it's from. The server extracts the frame live within a configurable time window (so it skips intros/outros) and automatically avoids near-black frames. If a frame is still bad, the gamemaster re-rolls it with one tap — and can pre-roll the next question's frame too.

#### City Compass (Städte-Kompass)

A compass rose with a `?` in the middle and named cities around it, each at the true compass bearing it has from the hidden city — Prague really is drawn north-west of Vienna, Budapest east of it. Teams work out which city is in the middle from those directions alone; the host can add the distance to each name to make it easier, or reveal the surrounding cities one at a time. Everything is drawn as SVG from coordinates in the game file, so it works with no network at all.

#### Schnittmenge (Venn)

Two overlapping circles, each labelled with a category — *Planet* and *Schokoriegel*. Teams name the term that belongs in the overlap (*Mars*). If nobody gets it, the host adds a third circle with one more category as a hint.

#### Filmstreifen (Film Stripe)

A whole film compressed into one stripe of colours: every moment becomes one line in its average colour, left to right. Teams name the film from the colours alone; after the reveal, the frame behind each colour can be shown. Stripes are computed in the admin ahead of the show, so the game runs without the video files.

---

### 5. Awarding Points

After most game types, the host sees a points screen with one card per team. Tap the winning team — or both, for a draw — and the card shows the points it would get; **Punkte vergeben & weiter** then books them and moves to the next game. Where the score is already known (the gamemaster's tally, or a game that scored itself) the winner is preselected, so it is one press.

![Award Points](./docs/screenshots/award-points.png)

---

### 5b. Jokers

If the active gameshow has jokers enabled, each team sees a row of joker icons at the bottom of the screen. Teams spend jokers by clicking the icon (or the host marks them used from the Gamemaster screen). Each joker is single-use per team; the gamemaster resolves the joker's effect manually. Jokers cannot be used in the last game. The available jokers per gameshow are configured in **Admin → Config**. When jokers are enabled, the **Regelwerk** (global rules) screen shown before the first game also carries a generic explanation of the joker mechanic for players — this text is editable in **Admin → Config** under "Joker-Regeln". See [specs/jokers.md](./specs/jokers.md) for the full design.

---

### 6. Background Music

A music panel is available on the right edge of the screen. Click the tab to open it.

![Music Panel](./docs/screenshots/music-panel.png)

From here you can play/pause, skip tracks, and adjust volume. Music crossfades smoothly between tracks (3-second fade).

By default the active theme's soundtrack plays (falling back to the general playlist). The admin toggle **Theme-Hintergrundmusik verwenden** switches to the general playlist for every theme.

---

### 7. End of the Gameshow

After all games are complete, the **Summary Screen** appears with the winner and a confetti animation.

![Summary Screen](./docs/screenshots/summary-screen.png)

---

## Admin & Setup

Everything — creating gameshows, editing questions, uploading images and audio, toggling jokers, normalising audio, replacing low-res images — is done through the **Admin Panel** at `http://localhost:3000/admin`. Hand-editing `config.json` or `games/*.json` is supported but is not the recommended workflow; the admin validates as you save and is faster than reaching for a JSON editor.

See the **[Admin Guide](./docs/admin-guide.md)** for the full walkthrough.

**Quick start:**

```bash
npm install
npm run build
npm start
```

`npm start` serves the compiled build from `dist/`, so `npm run build` must run first on a fresh clone. (For development use `npm run dev` instead — it hot-reloads and needs no prior build.)

`npm start` runs the server under a small supervisor (`scripts/supervise.cjs`): if the server process dies, it is restarted within about a second, and the crash is written to `logs/crash.log`. Server output is also kept in `logs/server-YYYY-MM-DD.log`. `npm run start:unsupervised` runs the server without it. See [specs/crash-recovery.md](./specs/crash-recovery.md).

Open `http://localhost:3000` — admin panel at `http://localhost:3000/admin`, gamemaster remote at `http://localhost:3000/gamemaster`.

---

## Developer Docs

- [AGENTS.md](./AGENTS.md) — AI development conventions and spec-driven workflow
- [specs/](./specs/) — Feature specifications (including [admin-backend.md](./specs/admin-backend.md) for the `/admin` CMS)
- [specs/api/](./specs/api/) — Formal API contracts (OpenAPI + AsyncAPI). Replace any PWA (show / admin / gamemaster) by implementing the contract for that zone.
- [docs/replace-frontend.md](./docs/replace-frontend.md) / [replace-admin.md](./docs/replace-admin.md) / [replace-gamemaster.md](./docs/replace-gamemaster.md) — Per-zone drop-in replacement guides

### Third-party data

The city table behind the `city-compass` game type (`src/data/cities.generated.ts`) is derived from [GeoNames](https://www.geonames.org), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), via the `all-the-cities` npm package. `scripts/generate-city-dataset.ts` filters it and applies German city names; run `npm run cities:generate` to rebuild it.
