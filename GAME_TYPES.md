# Game Types Documentation

This document provides detailed information about each game type available in the gameshow system.

## Team count

A gameshow runs with **0–4 teams** (`GameshowConfig.teamCount`, default 2). Every type can be
*played* at any count; most can also be *scored* at any count. Three scoring modes are narrower,
because their mechanic needs a specific number of opponents:

| Type / mode | Scorable at | Why |
|---|---|---|
| `bet-quiz` · `transfer` | 0, 2 | Zero-sum: the bet moves off *the* opponent |
| `wer-kennt-mehr` · `count-penalty` | 0, 2 | Winner `+n` / loser `−n` is head-to-head |
| `wer-kennt-mehr` · `count` | 0, 2–4 | "Who named more" needs at least one opponent |
| `guessing-game` · `auto` | 0, 2–4 | "Closest guess" needs at least one opponent |
| everything else | 0–4 | — |

At an unsupported count the game still plays in full — the server just serves it
`pointSystemEnabled: false`, so it never reaches an award — and the operator is warned in the admin
and on the show's start screen. See [specs/team-count.md](specs/team-count.md).

---

## Gamemaster-Info (`gmInfo`)

Every question of **every** game type accepts an optional `gmInfo` string: a note for the host (background facts, pronunciation, "accept also X"). It is shown in the gamemaster card under the answer and is **never rendered on the show**. It is hidden while "Antworten verstecken" is on. Use it instead of `info`, which players see above the question.

```json
{ "question": "Wie heißt der längste Fluss der Welt?", "answer": "Nil", "gmInfo": "Knapp länger als der Amazonas. „Nil“ ohne Artikel gelten lassen." }
```

The note is not secret: the show receives it with the game config, it only does not render it. See [specs/gamemaster-info.md](specs/gamemaster-info.md).

---

## 1. Simple Quiz (`simple-quiz`)

**Description**: Standard quiz game where teams answer questions. The host reveals the answer after both teams have submitted their responses.

**Configuration Example**:
```json
{
  "type": "simple-quiz",
  "title": "General Knowledge Quiz",
  "randomizeQuestions": true,
  "rules": [
    "Each team writes down their answer",
    "Points are awarded to the team with the correct answer"
  ],
  "questions": [
    {
      "question": "What is the capital of France?",
      "answer": "Paris"
    }
  ]
}
```

**Optional Features**:
- **Answer List**: Display a ranked list with the correct answer highlighted
  ```json
  {
    "question": "Second highest mountain?",
    "answer": "K2 (8.611 m)",
    "answerList": [
      "1. Mount Everest (8.849 m)",
      "2. K2 (8.611 m)",
      "3. Kangchenzönga (8.586 m)",
      "4. Lhotse (8.516 m)",
      "5. Makalu (8.485 m)"
    ]
  }
  ```

- **Answer Image**: Display an image alongside the answer
  ```json
  {
    "question": "Who painted the Mona Lisa?",
    "answer": "Leonardo da Vinci",
    "answerImage": "/images/mona-lisa.jpg"
  }
  ```

- **Answer Audio**: Play audio when the answer is revealed
  ```json
  {
    "question": "What is this instrument?",
    "answer": "Violin",
    "answerAudio": "/audio/violin.mp3"
  }
  ```

- **Question Audio**: Play audio during the question (stops when answer is revealed)
  ```json
  {
    "question": "What song is this?",
    "answer": "Never Gonna Give You Up",
    "questionAudio": "/audio/rickroll-clip.mp3"
  }
  ```

- **Replace Image**: Swap the question image with the answer image instead of showing it separately
  ```json
  {
    "question": "What logo is this?",
    "questionImage": "/images/logo-blurred.jpg",
    "answerImage": "/images/logo-clear.jpg",
    "replaceImage": true
  }
  ```

- **Question Image in Fullscreen**: Open the question image in the fullscreen overlay as soon as the question appears ("Frage-Bild im Vollbild zeigen" in the admin). Without an answer image, the first "Weiter" only closes the overlay and the next one reveals the answer. With an answer image, the first "Weiter" shows the answer image in the overlay, the next one closes the overlay and the one after that goes to the next question. "Zurück" takes the same steps in reverse order. An overlay the host closed by hand stays closed, also for the answer image
  ```json
  {
    "question": "Welches Land ist das?",
    "answer": "Italien",
    "questionImage": "/images/map-italy.png",
    "questionImageFullscreen": true
  }
  ```

**How to Play**:
1. Question is displayed to both teams
2. Teams write down their answers
3. Host clicks to reveal the answer
4. Host awards points to the winning team

---

## 1b. Bet Quiz / Einsatzquiz (`bet-quiz`)

**Description**: Same question shape as `simple-quiz` but with a required `category` per question. Before each question the category is revealed; both teams secretly write down a wager from their current total points. The gamemaster selects which team had the higher bet and enters the bet amount — that team answers the question. Correct → team gains the bet; wrong → team loses the bet. The bet is hard-capped at the team's current points.

**Scoring modes** (`scoringMode`, default `standard`; selected via the "Punktevergabe" dropdown in the admin GameEditor base settings):
- `standard` (default): only the answering (betting) team is affected — correct → `+bet`, wrong → `−bet`. The opponent is untouched.
- `transfer`: **zero-sum** — the opponent moves opposite the answering team. Correct → answering `+bet` **and** opponent `−bet`; wrong → answering `−bet` **and** opponent `+bet`. Totals still floor at 0. A rule line describing the opponent transfer is appended automatically.

**Configuration Example**:
```json
{
  "type": "bet-quiz",
  "title": "Einsatzquiz",
  "scoringMode": "transfer",
  "rules": [
    "Vor jeder Frage wird die Kategorie enthüllt.",
    "Beide Teams setzen geheim einen Teil ihrer Punkte.",
    "Das Team mit dem höheren Einsatz beantwortet."
  ],
  "questions": [
    { "category": "Geografie", "question": "Hauptstadt von Australien?", "answer": "Canberra" },
    { "category": "Sport", "question": "Wie viele Spieler im Fussball-Team?", "answer": "11" }
  ]
}
```

Question fields match `simple-quiz` (image, audio, list, colors, timer, replaceImage, questionImageFullscreen) — `category` is required. `scoringMode` is optional (omit it for the default `standard`).

**How the Game Works**:
1. Category screen reveals the topic of the next question
2. Teams write their bets secretly (on paper)
3. Gamemaster picks the winning team + enters their bet (hard-capped at the team's current points)
4. Question is shown; a banner on screen displays the team, its members, and the bet amount (plus a transfer hint in `transfer` mode)
5. Host reveals answer, marks Richtig/Falsch — points are awarded immediately (`standard`: +bet / −bet to the answering team; `transfer`: also the opposite delta to the opponent)
6. The first question acts as an example (no points awarded)

---

## 2. Audio Guess (`audio-guess`)

**Description**: Teams listen to audio clips and identify the song, artist, or sound. Questions are defined in JSON with audio trim markers for short/long versions.

**Configuration Example**:
```json
{
  "type": "audio-guess",
  "title": "Music Quiz",
  "rules": [
    "Aufgabe: Identifizieren eines Songs anhand eines sehr kurzen Ausschnittes.",
    "Beide Teams schreiben ihre Antwort auf.",
    "Wenn keines der Teams den Song erkennen kann, wird eine längere Version gespielt."
  ],
  "questions": [
    {
      "answer": "bad guy - Billie Eilish",
      "audio": "/audio/audio-guess/song.m4a",
      "audioStart": 30,
      "audioEnd": 33,
      "isExample": true
    },
    {
      "answer": "Dancing Queen - ABBA",
      "audio": "/audio/audio-guess/abba.m4a",
      "audioStart": 10,
      "audioEnd": 14
    }
  ]
}
```

**Question Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `answer` | string | yes | Song name / artist shown on reveal |
| `audio` | string | yes | Path to audio file in `/audio/` DAM |
| `audioStart` | number | no | Start time (seconds) for the short clip; also used as start for the long version |
| `audioEnd` | number | no | End time (seconds) for the short clip |
| `isExample` | boolean | no | Marks the question as an example |

**How to Play**:
1. Short audio clip plays automatically (trimmed via `audioStart`/`audioEnd`)
2. Teams listen and write their answer
3. If no one guesses, the host plays the longer version (from `audioStart`)
4. Host reveals the correct answer
5. Host awards points

---

## 2b. Video Guess (`video-guess`)

**Description**: Teams watch a video clip and guess what film, show, or scene is being shown. The video plays from a start marker to a question marker, then pauses. On reveal, the answer text is shown and optionally the video continues to an answer end marker. An optional `question` prompt can be displayed above the video to ask something more specific than the default "which film is this?".

**Configuration Example**:
```json
{
  "type": "video-guess",
  "title": "Film Quiz",
  "rules": [
    "Aufgabe: Erkennt den Film anhand eines kurzen Ausschnittes.",
    "Beide Teams schreiben ihre Antwort auf.",
    "Nach der Auflösung wird optional ein weiterer Ausschnitt gezeigt."
  ],
  "questions": [
    {
      "answer": "Der Hobbit - Eine unerwartete Reise",
      "video": "/videos/der-hobbit.m4v",
      "videoStart": 120,
      "videoQuestionEnd": 135,
      "videoAnswerEnd": 160
    },
    {
      "answer": "Iron Man",
      "video": "/videos/iron-man.mp4",
      "videoStart": 60,
      "videoQuestionEnd": 75,
      "videoAnswerEnd": 90
    }
  ]
}
```

**Question Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `answer` | string | yes | Answer text shown on reveal |
| `video` | string | yes | Path to video file in `/videos/` DAM |
| `question` | string | no | Prompt shown above the video (both phases), e.g. "Welcher Film ist das?" |
| `videoStart` | number | no | Start time (seconds) for playback (default: 0) |
| `videoQuestionEnd` | number | no | Time (seconds) where video pauses for the question |
| `videoAnswerEnd` | number | no | Time (seconds) where the answer segment ends |
| `answerImage` | string | no | Path to image shown alongside answer |

**How to Play**:
1. Video clip plays automatically from `videoStart` to `videoQuestionEnd`, then pauses
2. Teams discuss and write their answer
3. Host reveals the answer — answer text is shown
4. If `videoAnswerEnd` is set, video continues from `videoQuestionEnd` to `videoAnswerEnd`
5. Host awards points

---

## 3. Guessing Game (`guessing-game`)

**Description**: Teams guess numerical values. The team closest to the correct answer wins.

**Configuration Example**:
```json
{
  "type": "guessing-game",
  "title": "Number Guessing",
  "randomizeQuestions": true,
  "rules": [
    "Both teams enter their guess",
    "Closest answer wins the round"
  ],
  "questions": [
    {
      "question": "How many countries are in Europe?",
      "answer": 44
    },
    {
      "question": "Population of Tokyo (in millions)?",
      "answer": 37400000
    },
    {
      "question": "„Dancing Queen“ — ABBA",
      "answer": 1976,
      "questionAudio": "/audio/ABBA/01 Dancing Queen.m4a",
      "questionAudioStart": 42,
      "answerImage": "/images/Audio-Covers/ABBA Gold.jpg"
    }
  ]
}
```

**Features**:
- Automatic number formatting (e.g., 1.000.000)
- Calculates which team is closer
- Displays both guesses and the correct answer
- `scoringMode` (`"auto"` is the **default**, also when the field is absent; `"standard"` opts out): with automatic scoring the show counts the won questions itself (equidistant guesses count for both teams, the example question never counts). The award screen then opens with that team's card already selected (both on an equal count) and each card showing its won-question count, so one press books the positional points — and the host can still pick a different team before confirming. The gamemaster's per-question tally fills itself: the score boxes show the running standing and "Wertung pro Frage" lists every judged question, both read-only (no `+`/`−` at all — the show awards the points). Starting the game again from its title screen clears that standing, so a restart begins at 0–0. Set it in admin via the "Punktevergabe" dropdown
- Optional `questionAudio`: auto-plays while the question is shown (with play/pause + restart controls, mirrored to the gamemaster) — e.g. "guess the release year of this song". Keeps playing through the result phase; stops on the next question
- Optional `questionAudioStart` / `questionAudioEnd` / `questionAudioLoop`: trim the section that plays (same semantics as simple-quiz; pick the points on the waveform in admin)
- Optional `answerImage`: shown after the reveal

**How to Play**:
1. Question is displayed
2. Both teams enter their numerical guess
3. Host submits both guesses
4. System reveals which team was closer
5. Host confirms the verdict the show already worked out — or, with `scoringMode: "standard"`, picks the winning team by hand

---

## 4. Q1 (`q1`)

**Description**: Teams identify the one false statement among four — three are true, one is false. Spec: [`specs/games/q1.md`](specs/games/q1.md).

**Configuration Example**:
```json
{
  "type": "q1",
  "title": "Q1",
  "randomizeQuestions": true,
  "rules": [
    "Drei Aussagen sind wahr, eine ist falsch",
    "Findet die falsche Aussage"
  ],
  "questions": [
    {
      "Frage": "Tier",
      "trueStatements": [
        "Es ist ein Säugetier",
        "Es lebt meist in Afrika",
        "Es hat einen langen Rüssel"
      ],
      "wrongStatement": "Es legt Eier",
      "answer": "Elefant"
    }
  ]
}
```

**How to Play**:
1. Statements are revealed one at a time
2. Teams confer as each new statement appears
3. After all four, host advances to reveal which is false (red) and which are true (green)

## 4b. Four Statements (`four-statements`)

**Description**: Host reveals up to 4 clue-statements one at a time, describing a target concept. After the last clue, host reveals the answer (text and/or image). Spec: [`specs/games/four-statements.md`](specs/games/four-statements.md).

**Configuration Example**:
```json
{
  "type": "four-statements",
  "title": "Wer bin ich?",
  "rules": ["Errate die Lösung anhand von bis zu 4 Hinweisen."],
  "questions": [
    {
      "topic": "Gesucht ist ein Erfinder",
      "statements": [
        "Geboren 1847 in den USA",
        "Hält über 1000 Patente",
        "Gründete General Electric",
        "Sein bekanntestes Produkt leuchtet"
      ],
      "answer": "Thomas Edison",
      "answerImage": "images/edison.jpg"
    }
  ]
}
```

**How to Play**:
1. Host shows the topic prompt; no clues visible yet
2. Host advances once per clue to reveal it
3. After the last clue, host advances once more to reveal the answer (text + image)
4. Host awards points

---

## 5. Fact or Fake (`fact-or-fake`)

**Description**: Teams determine if a statement is true (fact) or false (fake).

**Configuration Example**:
```json
{
  "type": "fact-or-fake",
  "title": "True or False",
  "randomizeQuestions": true,
  "rules": [
    "Read the statement carefully",
    "Decide if it's a fact or fake"
  ],
  "questions": [
    {
      "statement": "The Great Wall of China is visible from space",
      "answer": "Fake",
      "explanation": "This is a common myth. The Great Wall is not visible from space with the naked eye."
    },
    {
      "statement": "Honey never spoils",
      "answer": "Fact",
      "explanation": "Archaeologists have found 3000-year-old honey in Egyptian tombs that was still edible."
    }
  ]
}
```

**How to Play**:
1. Statement is displayed
2. Teams vote "Fact" or "Fake"
3. Host reveals the answer with explanation
4. Host awards points to correct teams

---

## 6. Quizjagd (`quizjagd`)

**Description**: Turn-based betting quiz game where teams alternate choosing question difficulty and wager points accordingly.

**Configuration Example**:
```json
{
  "type": "quizjagd",
  "title": "Quiz Hunt",
  "questionsPerTeam": 10,
  "rules": [
    "Teams take turns",
    "Choose 3, 5, or 7 points for easy, medium, or hard questions",
    "Correct: gain points, Wrong: lose points",
    "Each team answers 10 questions"
  ],
  "questions": [
    {
      "question": "Example: How many legs does a spider have?",
      "answer": "8",
      "difficulty": 3,
      "isExample": true
    },
    {
      "question": "What is the capital of Italy?",
      "answer": "Rome",
      "difficulty": 3
    },
    {
      "question": "What year did World War II end?",
      "answer": "1945",
      "difficulty": 5
    },
    {
      "question": "What is the Heisenberg Uncertainty Principle?",
      "answer": "Simultaneous indeterminacy of position and momentum",
      "difficulty": 7
    }
  ]
}
```

**Configuration Options**:
- **`questionsPerTeam`** (optional): Number of questions each team answers (default: 10)

**How to Play**:
1. Teams alternate turns
2. Active team chooses difficulty: 3 (easy), 5 (medium), or 7 (hard) points
3. Question is displayed based on chosen difficulty
4. Team answers the question
5. Host marks answer as correct or incorrect
6. Points are added (correct) or subtracted (incorrect)
7. Other team takes their turn
8. Each team answers the configured number of questions (default: 10)

**Question Properties**:
- **`question`** (required): The question text
- **`answer`** (required): The correct answer
- **`difficulty`** (required): Point value - 3 (easy), 5 (medium), or 7 (hard)
- **`isExample`** (optional): Set to `true` for the first question only

**Special Features**:
- First question with `isExample: true` is shown as a demonstration (no points awarded)
- Questions are randomly selected from each difficulty pool
- No question is shown twice
- Negative points are prevented (teams can't go below 0)
- Visual feedback when marking answers (green glow for correct, red for incorrect)

---

## 7. Final Quiz (`final-quiz`)

**Description**: Fast-paced buzzer round where the first team to answer correctly wins the point.

**Configuration Example**:
```json
{
  "type": "final-quiz",
  "title": "Speed Round",
  "randomizeQuestions": true,
  "rules": [
    "First team to buzz in gets to answer",
    "Correct answer wins the point",
    "Wrong answer gives the other team a chance"
  ],
  "questions": [
    {
      "question": "What is H2O?",
      "answer": "Water"
    }
  ]
}
```

**How to Play**:
1. Question is displayed
2. Teams buzz in (Team 1 or Team 2 button)
3. Buzzing team gives their answer
4. Host awards point if correct
5. Quick succession of questions

---

## 8. Bandle (`bandle`)

**Description**: Teams guess songs by hearing instruments revealed one at a time. Each question has multiple audio tracks — the first is a single instrument, each subsequent track adds more instruments to the mix. The host reveals tracks one by one; fewer tracks needed to guess = better. Inspired by bandle.app.

**Configuration Example**:
```json
{
  "type": "bandle",
  "title": "Bandle",
  "rules": [
    "Ihr hört einen Song Schicht für Schicht.",
    "Zuerst nur ein Instrument, dann kommen nach und nach weitere dazu.",
    "Wer den Song mit weniger Hinweisen erkennt, gewinnt."
  ],
  "questions": [
    {
      "answer": "Maroon 5 - Sugar",
      "tracks": [
        { "label": "Schlagzeug", "audio": "/audio/bandle/sugar/track1.mp3" },
        { "label": "Bass", "audio": "/audio/bandle/sugar/track2.mp3" },
        { "label": "Gitarre", "audio": "/audio/bandle/sugar/track3.mp3" },
        { "label": "Streicher + Orgel", "audio": "/audio/bandle/sugar/track4.mp3" },
        { "label": "Gesang", "audio": "/audio/bandle/sugar/track5.mp3" }
      ],
      "answerImage": "/images/audio-covers/maroon5-sugar.jpg",
      "isExample": true
    }
  ]
}
```

**Question Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `answer` | string | yes | Song title and artist |
| `tracks` | BandleTrack[] | yes | Ordered array of track objects |
| `tracks[].label` | string | yes | Instrument name shown on screen |
| `tracks[].audio` | string | yes | Path to pre-mixed audio file |
| `answerImage` | string | no | Cover art shown on reveal |
| `isExample` | boolean | no | Marks as example question |
| `disabled` | boolean | no | Excluded from play |

**Audio Track Convention**: Each track file is a cumulative pre-mix. Track 1 = drums only, Track 2 = drums + bass, Track 3 = drums + bass + guitar, etc. The number of tracks per question can vary (typically 3–6).

**How to Play**:
1. Host advances through the game landing and rules screens
2. First track plays automatically — teams discuss
3. Host presses right arrow to reveal the next instrument (audio auto-plays)
4. Teams can guess at any point; host can click "Auflösen" to reveal the answer immediately
5. After reveal, host advances to the next song
6. After the last song, points are awarded via AwardPoints

---

## 9. Image Guess (`image-guess`)

Teams guess what an image shows as it is progressively de-obfuscated. The image starts heavily obfuscated and automatically becomes clearer over time on a timer. The host reveals the answer when ready.

### Configuration Example

```json
{
  "type": "image-guess",
  "title": "Bilderrätsel",
  "rules": [
    "Ein Bild wird schrittweise enthüllt.",
    "Erratet so früh wie möglich, was darauf zu sehen ist!"
  ],
  "questions": [
    {
      "image": "/images/example.jpg",
      "answer": "Eiffelturm",
      "isExample": true
    },
    {
      "image": "/images/bild1.jpg",
      "answer": "Brandenburger Tor",
      "obfuscation": "blur",
      "steps": 5,
      "duration": 15
    },
    {
      "image": "/images/bild2.jpg",
      "answer": "Mona Lisa",
      "obfuscation": "pixelate",
      "answerImage": "/images/mona-lisa-full.jpg"
    },
    {
      "image": "/images/bild3.jpg",
      "answer": "Kolosseum",
      "obfuscation": "zoom",
      "zoomOrigin": "40% 60%"
    }
  ]
}
```

### Question Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `image` | string | Yes | Path to image file in `/images/` DAM |
| `answer` | string | Yes | Text shown when the answer is revealed |
| `answerImage` | string | No | Different image shown on reveal (replaces question image) |
| `obfuscation` | `"blur"` \| `"pixelate"` \| `"zoom"` | No | Obfuscation effect (default: `"blur"`) |
| `steps` | number | No | Number of obfuscation levels, 2-10 (default: 5) |
| `duration` | number | No | Total seconds from max obfuscation to clear (default: 15) |
| `zoomOrigin` | string | No | CSS transform-origin for zoom mode (e.g. `"30% 70%"`) |
| `isExample` | boolean | No | Mark as example question |
| `disabled` | boolean | No | Skip this question |

### Obfuscation Modes

- **blur**: Gaussian blur that progressively sharpens (CSS `filter: blur()`)
- **pixelate**: Classic mosaic/pixel effect that increases resolution over time (canvas-based)
- **zoom**: Extreme zoom into a portion of the image that progressively zooms out to reveal the full picture

### How to Play

1. A heavily obfuscated image is shown — teams try to guess what it is
2. The image automatically becomes clearer over time (one step every `duration / steps` seconds)
3. Teams can guess at any point — guessing earlier (more obfuscated) is more impressive
4. The host advances (ArrowRight/click) to reveal the answer at any time
5. After reveal, host advances to the next image
6. After the last image, points are awarded via AwardPoints

---

## 10. Color Guess (`colorguess`)

Teams see only a pie chart of the dominant colors of an image (photo or logo, including SVG) and must guess what the image shows. The host then reveals the original image next to the chart.

### Configuration Example

```json
{
  "type": "colorguess",
  "title": "Logo Farbenspiel",
  "rules": [
    "Ihr seht nur die Farbverteilung eines Logos.",
    "Erratet, zu welcher Marke es gehört!"
  ],
  "questions": [
    { "image": "/images/Logos/Logo Quiz/level1/amazon.svg", "answer": "Amazon" },
    { "image": "/images/Logos/Logo Quiz/level1/google.svg", "answer": "Google" }
  ]
}
```

### Question Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `image` | string | Yes | Path to image in `/images/` DAM. Must end in `.png`, `.jpg`, `.jpeg`, `.webp`, or `.svg` |
| `answer` | string | Yes | Text shown when the answer is revealed |
| `disabled` | boolean | No | Skip this question |

> Authors never list colors — the server extracts them from the image and caches them in `local-assets/images/.color-profiles.json`, keyed by mtime. See [specs/games/colorguess.md](specs/games/colorguess.md).

### How to Play

1. Teams see only a pie chart of the image's dominant colors, with percentages on each wedge
2. Hovering or clicking a wedge reveals its hex code
3. Teams guess what the image shows
4. The host advances (ArrowRight/click) to reveal the original image next to the pie chart
5. After the last image, points are awarded via AwardPoints

---

## 11. Ranking (`ranking`)

Teams guess the answers to a question in the correct order (e.g. "Top 5 highest-grossing films of 2023 — in order"). The host reveals one rank at a time, stacked below the question, until the full list is shown. Holding the Right arrow key reveals all remaining answers at once.

Give a question an `items` list to **give the teams the items to sort**: during the guessing phase those bare candidates are shown in a shuffled order (a labelled pool), so teams arrange the given items rather than recalling them. `items` are deliberately separate from `answers` — the `answers` reveal the full solution (item + its value), so they must not be shown during guessing. The correct order is still revealed rank-by-rank once the host advances. Simply omit `items` for a classic open-recall question where the items must not be shown — the pool is driven purely by whether `items` is present.

### Configuration Example

```json
{
  "type": "ranking",
  "title": "Bestenlisten",
  "rules": [
    "Errate die Antworten in der richtigen Reihenfolge.",
    "Pro Runde wird ein Platz nach dem anderen aufgelöst."
  ],
  "questions": [
    {
      "question": "Diese vier Kriege nach Dauer sortieren (kurz → lang)",
      "items": ["Falklandkrieg", "Golfkrieg 1991", "Vietnamkrieg", "Zweiter Weltkrieg"],
      "answers": [
        "Golfkrieg 1991 (rund 6 Wochen Kampfhandlungen)",
        "Falklandkrieg 1982 (74 Tage)",
        "Zweiter Weltkrieg (6 Jahre, 1939–1945)",
        "Vietnamkrieg (rund 20 Jahre, 1955–1975)"
      ]
    }
  ]
}
```

`items` holds the bare candidates shown to teams; `answers` (revealed rank-by-rank) carry the full solution with its value. Omit `items` for an open-recall question.

### Question Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `question` | string | Yes* | The prompt shown at the top. *May be empty when `items` provide the prompt — a question needs a non-empty `question` or `items` |
| `answers` | string[] | Yes | Ordered list of answers; index 0 = rank 1. At least one non-empty entry. May carry the full solution (item + value) |
| `items` | string[] | No | Bare candidates shown to teams during guessing (shuffled). Their presence enables the pool. Distinct from `answers`; order is irrelevant |
| `topic` | string | No | Optional subtitle rendered under the question |
| `answerAudio` | string | No | Optional audio clip played during the reveal |
| `answerAudioTrigger` | `'first' \| 'all'` | No | When the clip plays: on the first revealed answer (default `first`) or once all are revealed |
| `disabled` | boolean | No | Skip this question |

Each question's `items` are edited via the collapsible "Zu sortierende Elemente" list in the admin editor (per-row inputs, remove buttons, and newline-paste bulk entry).

> In the admin editor the answers list is collapsed by default (compact ` · `-joined preview); expand the header to edit. The answer audio is picked with the shared asset picker and a toggle selects the trigger.

### How to Play

1. Teams see the question with no answers revealed yet
2. Host advances (ArrowRight / click) to reveal one answer at a time in the correct order
3. Each revealed answer is prefixed with its rank (`1.`, `2.`, …) and stacked below the previous
4. Holding ArrowRight for ≥500 ms reveals all remaining answers at once
5. After the last answer of the last question, points are awarded via AwardPoints

---

## 12. Wer kennt mehr? (`wer-kennt-mehr`)

Both teams compete to name *more* of a given thing than the other team (e.g. "Nennt so viele europäische Hauptstädte wie möglich"). Teams call out their answers; the host counts how many each team named.

Three **scoring modes** (config `scoringMode`, default `standard`):

- **`standard`** (default — a **mid-show** game like any other): no points are awarded per round, but the gamemaster can record who named more each round ("Wer hatte mehr?" → one toggle per team, several selected = a shared round); a running **round-win tally** is shown on the GM as scorekeeping guidance (the show frontend stays clean). After the last question a reward screen shows the tally and awards the **game's points** (whatever the gameshow's `pointMode` says) to the team(s) the host selects (several cards = a draw) and confirms — the shared award screen, rendered inside the game's card. Honors the **Aufholjoker** (×2 for the armed team), like every other award-screen game. It hides the correct-answer tracker, so under `per-correct-answer` it falls back to the positional value — see [specs/point-system.md](specs/point-system.md).
- **`count`** (a **final** game): the team that named more wins the round and is awarded **points equal to that count** — so a strong round can swing the global score hard. A tie (both teams selected) splits the points (`floor(count / 2)` each).
- **`count-penalty`** (a **final** game, high stakes): like `count`, but the losing team also **loses** that count (floored at 0). A tie changes nothing.

Each question shows the prompt (with an optional question image and time limit); on reveal, a set of **example answers** is shown so the host can verify counts — either a single string (`answer`) or a compact, multi-column list (`answerList`) that fits 15+ items.

There is no correct answer in this game type, so **both example fields are optional and neither is validated**. A question may carry none at all — the answer phase then reveals nothing and the round is scored purely on the counts the host enters.

### Configuration Example

```json
{
  "type": "wer-kennt-mehr",
  "title": "Wer kennt mehr?",
  "scoringMode": "count",
  "rules": [
    "Nennt so viele passende Begriffe wie möglich.",
    "Beide Teams nennen nacheinander so viele passende Begriffe wie möglich.",
    "Das Team mit den meisten richtigen Nennungen gewinnt die Runde.",
    "Der Gewinner erhält so viele Punkte, wie es Begriffe genannt hat.",
    "Bei Gleichstand teilen sich beide Teams die Punkte."
  ],
  "questions": [
    {
      "question": "Nennt so viele Bundesländer Deutschlands wie möglich.",
      "info": "Es gibt 16.",
      "answerList": ["Bayern", "Berlin", "Hamburg", "Hessen", "Sachsen", "Thüringen"]
    },
    {
      "question": "Nennt so viele Planeten unseres Sonnensystems wie möglich.",
      "answer": "Merkur, Venus, Erde, Mars, Jupiter, Saturn, Uranus, Neptun",
      "timer": 60
    }
  ]
}
```

### Question Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `question` | string | Yes* | The prompt. *Either `question` or `questionImage` is required |
| `questionImage` | string | No | Optional image shown with the question (no answer image) |
| `info` | string | No | Optional subtitle rendered above the question |
| `answer` | string | No | A single example answer — a host-side aid, not a solution |
| `answerList` | string[] | No | Example answers rendered as a compact grid on reveal |
| `timer` | number | No | Time limit in seconds (same behaviour as simple-quiz) |
| `disabled` | boolean | No | Skip this question |

### Game-Level Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `scoringMode` | `"standard"` \| `"count"` \| `"count-penalty"` | No | How rounds score. `standard` (default): the GM keeps a round-win tally (guidance only); the host awards positional game points to the winner on a summary screen, like every other game (Aufholjoker ×2 applies). `count`: winning team gets points = the entered count, inline. `count-penalty`: like `count`, but the loser also loses that count (floored at 0); a tie changes nothing. Selected via the **"Punktevergabe"** dropdown in the admin GameEditor base settings. |

### How to Play

1. Question 0 is a non-scoring **Beispiel** (practice) round; real rounds are labelled `Frage N von M`
2. Teams see the prompt (and optional image / timer) and call out as many valid answers as they can
3. The host advances to reveal the example answers
4. The host toggles the **winning team** (selecting both teams = tie)
5. **`count` mode:** the host enters the **higher count**; "Punkte vergeben" awards that count to the winner — a tie splits it (`floor(count / 2)` each) — and advances to the next round
6. **`standard` mode:** no per-round scoring — each round is just reveal the answer and press forward to the next question. After the last question a reward screen appears; the host selects the overall winner (or both cards for a tie — the recorded round wins are preselected) and confirms to award the game's positional points

---

## 13. Random Frame (`random-frame`)

Players see a **single random still frame** extracted at runtime from a video the host picked, and guess which movie/show it is from. The host can constrain the time window so the frame never comes from the intro or outro, and the gamemaster can re-roll a fresh frame on demand (e.g. when the picked frame is black).

### Configuration Example

```json
{
  "type": "random-frame",
  "title": "Aus welchem Film?",
  "questions": [
    {
      "video": "/videos/Filme/Matrix.mkv",
      "answer": "The Matrix",
      "frameStart": 300,
      "frameEnd": 5400,
      "answerImage": "/images/Poster/matrix.jpg"
    },
    {
      "video": "/videos/Filme/Inception.mp4",
      "answer": "Inception",
      "question": "Aus welchem Film stammt dieses Bild?"
    }
  ]
}
```

### Question Fields

- **`video`** (required): DAM video path the frame is extracted from
- **`answer`** (required): The movie/show title — the answer players guess
- **`question`** (optional): Prompt shown above the frame. Defaults to *"Aus welchem Film stammt dieses Bild?"*
- **`answerImage`** (optional): Image (e.g. a poster) shown alongside the answer text on reveal
- **`frameStart`** (optional): Earliest second a random frame may be picked from (skips the intro). Defaults to **5 % of the runtime** so frames span the whole film (falls back to 180 s if the duration can't be probed)
- **`frameEnd`** (optional): Latest second a random frame may be picked from (skips the outro). Defaults to **92 % of the runtime** (falls back to 900 s), clamped to the real video duration
- **`disabled`** (optional): Hide the question from playback

### How to Play

1. Question 0 is the **Beispiel** (practice) round; real rounds are labelled `Bild N von M`
2. The frame is requested from the server (`GET /api/random-frame`), which picks a random timestamp within the bounds and **automatically skips near-black / near-uniform frames**
3. Teams guess which film the still is from
4. If the frame is bad, the gamemaster presses **"Neues Bild"** to re-roll a fresh random frame (shown on both the show and the GM card)
5. The host advances to reveal the answer (and optional answer image)
6. While the answer is revealed, the gamemaster previews the **next** question's frame and can pre-roll it with **"Nächstes Bild"**
7. The host awards the round's points to the winning team via the standard point screen

### Offline / NAS-only videos

Videos often live only on the NAS, which may not be mounted at the live event. In the admin Zufallsbild editor, the **"Bilder herunterladen"** button prerenders **3 frame variants per question** to the local cache while the source is still reachable; a ✓ badge shows which questions are prepared, and clicking again refills them with fresh random frames. At show time the server always live-extracts when the source is reachable (so "Neues Bild" yields genuinely new frames); only when the source is unreachable does it serve the prerendered frames, and then the GM rotate cycles the 3 downloaded variants.

---

## 14. City Compass (`city-compass`)

A hidden city sits at the center of a compass rose, and the named cities around it are placed at their **true geographic bearing** from it. Teams identify the center city from that constellation. Every neighbor sits on the same ring — distance is never encoded in the radius, and where it is shown at all it is written into the label, so the angles carry the puzzle.

The rose is inline SVG drawn from coordinates in the game JSON, so it needs no map tiles and no network access at show time. When a question appears, the constellation draws itself: each spoke runs outward from the center, its dot lands, and the name fades in, one city after another and done inside a second.

### Configuration Example

```json
{
  "type": "city-compass",
  "title": "Städte-Kompass",
  "questions": [
    {
      "center": { "name": "Wien", "lat": 48.2085, "lon": 16.3721, "country": "AT" },
      "neighbors": [
        { "name": "Moskau", "lat": 55.7522, "lon": 37.6156, "country": "RU" },
        { "name": "Berlin", "lat": 52.5244, "lon": 13.4105, "country": "DE" },
        { "name": "Belgrad", "lat": 44.804, "lon": 20.4651, "country": "RS" },
        { "name": "Budapest", "lat": 47.4984, "lon": 19.0404, "country": "HU" },
        { "name": "Krems an der Donau", "lat": 48.4092, "lon": 15.6142, "country": "AT" }
      ]
    }
  ]
}
```

### Question Fields

- **`center`** (required): The city teams have to name. Never rendered before the reveal
- **`neighbors`** (required): 3–8 cities drawn around it. **The order is the reveal order**
- **`question`** (optional): Prompt shown above the rose. Defaults to *"Welche Stadt liegt im Zentrum?"*
- **`info`** (optional): Small-font subtitle above the question. Must not name the answer
- **`answerImage`** (optional): Image shown alongside the answer on reveal
- **`disabled`** (optional): Hide the question from playback

A city is `{ name, lat, lon, country? }`. Coordinates are **stored**, not looked up at runtime — that keeps the city dataset out of the show bundle and makes the rose a pure function of the question, so an admin edit reaches a running show as soon as the new config arrives.

### Instance Options

- **`showDistances`** (optional, default `false`): Append the distance to each neighbor's name (`Linz · 180 km`). Left off, the bearing is the only clue — that is the intended puzzle, and switching distances on makes it easier
- **`reveal`** (optional, default `"all"`): `"all"` shows the whole constellation at once; `"progressive"` starts with two neighbors and adds one per host advance. It starts at two because one city alone gives only a direction

### Automatic Neighbor Selection

The admin editor has an **Auto** button that fills the neighbor list from a curated dataset of about 3100 cities (`src/data/cities.generated.ts`). It runs in the browser, so it also works at an offline event.

- Candidates lie **60–2000 km** from the center. Nearer than that is a suburb of the answer; further is outside the game's range
- Prominence gates distance: capitals and cities above 300,000 inhabitants are eligible at any distance, cities above 150,000 up to 1200 km, and small towns only up to 350 km
- One slot is reserved for a **regional town** rather than a capital — the hint that pins the region down, and the reason small Austrian and German towns are in the dataset at all. `Schwer` drops it
- Picks are at least 25° apart in bearing, and the set spans a near and a far band
- Population counts only weakly, so the largest cities do not take every slot: about 37 different cities show up across 20 re-rolls for one center
- **Neu würfeln** re-rolls with a new seed; the same seed always gives the same selection

Cities can also be searched and added by hand, and a city the dataset does not have can be entered with its own coordinates.

### How to Play

1. Question 0 is the **Beispiel** (practice) round; real rounds are labelled `Stadt N von M`
2. Teams look at the constellation and write down which city they think sits in the middle
3. With `reveal: "progressive"` the host advances to add one more neighbor at a time
4. The host advances to reveal the answer: the `?` in the middle becomes the city name
5. The host awards the round's points to the winning team via the standard point screen

The gamemaster card shows the center city as the answer plus the full neighbor list, marking which cities the audience can already see.

---

## 15. Venn (`venn`) — "Schnittmenge"

Two overlapping circles each carry a category; the teams name the term that belongs to both. An optional third category is a hint: it appears as a third circle on the next host advance. The diagram is inline SVG, so it needs no assets.

### Configuration Example

```json
{
  "type": "venn",
  "title": "Schnittmenge",
  "rules": [
    "Gesucht ist ein Begriff, der in alle gezeigten Kategorien passt; als Hinweis kann eine dritte Kategorie dazukommen."
  ],
  "rulesPreset": "simultaneous-race",
  "questions": [
    { "sets": ["Planet", "Schokoriegel", "Römischer Gott"], "answer": "Mars" },
    { "sets": ["Raubkatze", "Sportmarke"], "answer": "Puma" }
  ]
}
```

### Question Fields

- **`sets`** (required): 2 or 3 category names, one per circle. The first two are on screen from the start; a third is the hint circle
- **`answer`** (required): The term in the overlap of all circles. Never rendered before the reveal
- **`answerImage`** (optional): Image shown below the answer on reveal
- **`gmInfo`** (optional): Host-only note
- **`disabled`** (optional): Hide the question from playback

Write the first two sets so that they already have one clear answer; the third only narrows it. Every set has to really contain the answer.

### How to Play

1. Question 0 is the **Beispiel** round; real rounds are labelled `Frage N von M`
2. Two circles with their categories appear, with a `?` in the overlap
3. If the question has a third set, the host's next advance adds it as a dashed hint circle
4. The next advance reveals the answer in the overlap
5. Holding the forward key, or the gamemaster's **Auflösung** button, jumps straight to the answer
6. The host awards the round's points via the standard point screen

The gamemaster card lists the categories and marks which are on screen; a tap on one shows exactly that many circles.

---

## 16. Film Stripe (`film-stripe`) — "Filmstreifen"

A whole film as one stripe of colours: the film is sampled at 240 evenly spaced moments, each reduced to its average colour, drawn left to right in film order. *Findet Nemo* is blue, *Dune* is sand. There is no further hint; after the reveal, the frame behind each colour can be shown.

The stripe is **precomputed**. It takes between a few seconds and a few minutes per film (about three minutes for a 15 GB 4K film on a local disk, longer from the NAS), so the admin computes it ahead of the show ("Streifen berechnen") and the show only reads the cache — it works with the NAS unmounted.

### Configuration Example

```json
{
  "type": "film-stripe",
  "title": "Filmstreifen",
  "rules": [
    "Gesucht ist ein Film, zu sehen als Farbstreifen: von links nach rechts der ganze Film, jede Linie die Durchschnittsfarbe eines Moments."
  ],
  "rulesPreset": "simultaneous-race",
  "questions": [
    { "video": "/videos/Finding Nemo.m4v", "answer": "Findet Nemo", "answerImage": "/images/Movie Posters/finding-nemo.jpg" }
  ]
}
```

### Question Fields

- **`video`** (required): DAM video path. The stripe is computed from this file
- **`answer`** (required): The film title
- **`question`** (optional): Prompt above the stripe. Defaults to *"Welcher Film ist das?"*
- **`info`** (optional): Small subtitle above the prompt, shown from the start — a hint such as the genre. Must not name the film
- **`answerImage`** (optional): Image shown with the answer, usually the poster
- **`gmInfo`** (optional): Host-only note
- **`disabled`** (optional): Hide the question from playback

The server adds `stripe: { colors, frames, framePositions, start, end, thumbs?, createdAt }` to each question when it serves the game. Never write that field into a game file.

### How to Play

1. Question 0 is the **Beispiel** round; real rounds are labelled `Film N von M`
2. The stripe appears; the teams guess
3. The host's next advance (or the gamemaster's **Auflösung** button) reveals the title and the poster
4. After the reveal, hovering or clicking a colour — on the show or on the stripe in the gamemaster card (on touch: tap, or hold and slide) — shows the frame it came from, large on the show. Before the reveal there is no preview: a frame would give the film away
5. The host awards the round's points via the standard point screen

A film whose stripe was never computed shows a notice instead of the stripe and can still be revealed.

---

## Common Configuration Options

### Available for All Game Types:

- **`type`** (required): The game type identifier
- **`title`** (required): Display name for the game
- **`rules`** (optional): Array of rule strings displayed before the game starts
- **`randomizeQuestions`** (optional): Set to `true` to randomize question order (preserves first question as example). The dealt order is fixed for the session, so editing the game's questions **while it is being played** does not re-shuffle it: added questions queue at the end, removed ones drop out, and the host stays on the same question — see [specs/live-question-order.md](specs/live-question-order.md)

### Notes:
- First question is always treated as an example question
- Point values increase per game (Game 1 = 1 point, Game 2 = 2 points, etc.)
- All static assets (images, audio) should be placed in their respective folders

---

## Folder Structure

```
gameshow/
├── games/              # Individual game config files
│   ├── allgemeinwissen.json
│   ├── quizjagd.json
│   └── ...
├── audio/              # Audio files for quizzes (including audio-guess songs)
├── images/             # Images for simple-quiz answers
├── background-music/   # Background music (optional)
└── config.json         # Gameshow selector (activeGameshow + gameshows + settings)
```

Each game file in `games/` contains the full config for that game (type, title, rules, questions).
For games with multiple question sets, use `instances` — see [MODULAR_SYSTEM.md](MODULAR_SYSTEM.md).

---

## Tips for Creating Games

1. **Start Simple**: Begin with simple-quiz to test your setup
2. **Test Questions**: Use the first question as a test/example
3. **Use Descriptive Names**: Name your audio/image files clearly - they become the answers
4. **Balance Difficulty**: Mix easy and hard questions for engagement
5. **Prepare Media**: Have all images and audio ready before configuring
6. **Check Paths**: Verify all file paths are correct (case-sensitive)
7. **Validate JSON**: Use a JSON validator to check your config file before running
