import { useState, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { useTheme, THEMES, ADMIN_THEMES, THEME_SWATCHES } from '@/context/ThemeContext';
import type { ThemeId } from '@/context/ThemeContext';
import { JobRow, type UnifiedJob } from '@/components/backend/SystemTab';
import { JOKER_CATALOG, getJoker, GENERIC_JOKER_RULES } from '@/data/jokers';
import JokerIcon from '@/components/common/JokerIcon';
import TeamDot from '@/components/common/TeamDot';
import TeamCardName from '@/components/common/TeamCardName';
import type { TeamKey } from '@/utils/teams';
import { teamNameLongHint } from '@/utils/teamNames';
import ColorPickerField from '@/components/backend/ColorPickerField';
import DeadlineTimer from '@/components/common/DeadlineTimer';
import { ColorPie } from '@/components/games/ColorGuess';
import CompassRose from '@/components/common/CompassRose';
import VennDiagram from '@/components/common/VennDiagram';
import FilmStripeBar from '@/components/common/FilmStripeBar';
import FilmFramePreview from '@/components/common/FilmFramePreview';
import FilmStripeStagePreview from '@/components/common/FilmStripeStagePreview';
import type { FilmStripeStatus } from '@/services/backendApi';
import { QRCodeSVG } from 'qrcode.react';
import RulesEditor from '@/components/backend/RulesEditor';
import SpellCheckPanel, { type SpellGroup } from '@/components/backend/SpellCheckPanel';
import { SpellCheckProvider, type SpellCheckCtxValue } from '@/components/backend/SpellCheckContext';
import SpellField from '@/components/backend/SpellField';
import type { SpellMatch } from '@/services/backendApi';
import NavIcon from '@/components/backend/AdminNavIcons';
import NasSyncConflictsCard from '@/components/backend/NasSyncConflictsCard';
import type { NasSyncConflictEntry } from '@/services/backendApi';
import ConflictBanner from '@/components/backend/ConflictBanner';
import SaveStatusToast from '@/components/backend/SaveStatusToast';
import RetryImage from '@/components/common/RetryImage';
import AssetReloadButton from '@/components/common/AssetReloadButton';
import ConnectionDot from '@/components/common/ConnectionDot';
import ResumeOfferHint from '@/components/common/ResumeOfferHint';
import GmConnectionBanner from '@/components/common/GmConnectionBanner';
import type { RulesPreset } from '@/types/config';
import '@/admin.css';
import '@/backend.css';
import '@/styles/gamemaster.css';
import '@/styles/header-jokers.css';
import '@/styles/install-button.css';
import '@/styles/inactive-show-overlay.css';
import '@/styles/suggest-input.css';

/** Four jokers — the count a real show usually runs, and the one that makes the
 *  header joker grid two rows deep. Used by the multi-team header preview. */
const SHOWCASE_JOKERS = ['solo-answer', 'comeback', 'double-answer', 'call-friend'];

const SPELL_DEMO_GROUPS: SpellGroup[] = [
  {
    key: 'allgemeinwissen::v1',
    groupLabel: 'Allgemeinwissen · v1',
    issues: [
      {
        id: 'demo-spelling',
        label: 'Frage 3 · Antwort',
        text: 'Die Hauptstdat von Frankreich.',
        match: {
          message: 'Möglicher Rechtschreibfehler gefunden.',
          shortMessage: 'Rechtschreibfehler',
          offset: 4,
          length: 10,
          replacements: ['Hauptstadt'],
          ruleId: 'GERMAN_SPELLER_RULE',
          issueType: 'misspelling',
          categoryId: 'TYPOS',
          categoryName: 'Mögliche Tippfehler',
          fingerprint: 'GERMAN_SPELLER_RULE::hauptstdat',
        },
      },
      {
        id: 'demo-grammar',
        label: 'Frage 5 · Fragetext',
        text: 'Wem gab er dem Buch?',
        match: {
          message: 'Im Akkusativ heißt es „das Buch“.',
          shortMessage: 'Kasusfehler',
          offset: 11,
          length: 3,
          replacements: ['das'],
          ruleId: 'DE_AGREEMENT',
          issueType: 'grammar',
          categoryId: 'GRAMMAR',
          categoryName: 'Grammatik',
          fingerprint: 'DE_AGREEMENT::dem',
        },
      },
    ],
  },
  {
    key: 'staedte-quiz::v2',
    groupLabel: 'Städte-Quiz · v2',
    issues: [
      {
        id: 'demo-spelling-2',
        label: 'Frage 1 · Fragetext',
        text: 'In welchem Bundesland liegt Nürnburg?',
        match: {
          message: 'Möglicher Rechtschreibfehler gefunden.',
          shortMessage: 'Rechtschreibfehler',
          offset: 28,
          length: 8,
          replacements: ['Nürnberg'],
          ruleId: 'GERMAN_SPELLER_RULE',
          issueType: 'misspelling',
          categoryId: 'TYPOS',
          categoryName: 'Mögliche Tippfehler',
          fingerprint: 'GERMAN_SPELLER_RULE::nürnburg',
        },
      },
    ],
  },
];

// Lektorat showcase demo data (inline underlines + popover) — see specs/spellcheck.md.
const SPELL_DEMO_SPELLING_MATCH: SpellMatch = {
  message: 'Möglicher Tippfehler gefunden.', shortMessage: 'Rechtschreibfehler', offset: 4, length: 10,
  replacements: ['Hauptstadt'], ruleId: 'GERMAN_SPELLER_RULE', issueType: 'misspelling', categoryId: 'TYPOS',
  categoryName: 'Mögliche Tippfehler', fingerprint: 'GERMAN_SPELLER_RULE::hauptstdat',
};
const SPELL_DEMO_GRAMMAR_MATCH: SpellMatch = {
  message: 'Im Akkusativ heißt es „das Buch“.', shortMessage: 'Kasusfehler', offset: 11, length: 3,
  replacements: ['das'], ruleId: 'DE_AGREEMENT', issueType: 'grammar', categoryId: 'GRAMMAR',
  categoryName: 'Grammatik', fingerprint: 'DE_AGREEMENT::dem',
};
const SPELL_DEMO_CTX: SpellCheckCtxValue = {
  enabled: true,
  getMatches: (segKey) => (segKey === 'demoSpelling' ? [SPELL_DEMO_SPELLING_MATCH] : segKey === 'demoGrammar' ? [SPELL_DEMO_GRAMMAR_MATCH] : []),
  apply: () => {},
  allowWord: () => {},
  ignore: () => {},
};

/** A made-up film for the stripe showcase: a cold blue opening, a warm middle, a dark
 *  finale — with the scene-to-scene flicker a real stripe has. */
const SHOWCASE_FILM_STRIPE: string[] = Array.from({ length: 160 }, (_, i) => {
  const t = i / 159;
  const hue = t < 0.35 ? 212 - t * 60 : t < 0.7 ? 34 + (t - 0.35) * 40 : 268 - (t - 0.7) * 120;
  const flicker = ((i * 37) % 11) - 5;
  const lightness = Math.max(8, Math.min(62, (t < 0.7 ? 42 : 24) + flicker * 2.4));
  return `hsl(${Math.round(hue)} ${t < 0.7 ? 46 : 30}% ${Math.round(lightness)}%)`;
});

/** A stripe status as the admin form gets it, without thumbnails or stills (nothing to load). */
const SHOWCASE_FILM_STRIPE_STATUS: FilmStripeStatus = {
  ready: true, current: true, sourceReachable: true, frames: 0, colors: SHOWCASE_FILM_STRIPE,
  framePositions: [], start: 180, end: 5580, thumbs: null, createdAt: null,
};

// Admin row passes `themes={ADMIN_THEMES}` (curated subset); frontend row uses all THEMES.
function ThemeRow({ value, onChange, themes = THEMES }: { value: ThemeId; onChange: (id: ThemeId) => void; themes?: typeof THEMES }) {
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {themes.map(t => {
        const active = value === t.id;
        return (
          <button
            key={t.id}
            className="theme-option"
            style={active ? { borderColor: 'var(--admin-accent)', background: 'rgba(var(--admin-accent-rgb), 0.1)' } : undefined}
            onClick={() => onChange(t.id)}
          >
            <div className="theme-preview" style={{ background: THEME_SWATCHES[t.id] }} />
            <span className="theme-name">{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 32 }}>
      <h3 style={{ textAlign: 'left', marginBottom: 12, fontSize: '0.95em', borderBottom: '1px solid rgba(var(--glass-rgb), 0.15)', paddingBottom: 6, color: 'rgba(var(--text-rgb), max(0.5, var(--text-fade-floor, 0)))', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{title}</h3>
      {children}
    </div>
  );
}

function GlassCard({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="quiz-container" style={{ animation: 'none', width: '100%', minHeight: 'auto', margin: 0, ...style }}>
      {children}
    </div>
  );
}

const PLACEHOLDER_IMG = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250" viewBox="0 0 400 250">' +
  '<rect fill="#334155" width="400" height="250" rx="4"/>' +
  '<text x="200" y="118" text-anchor="middle" fill="#94a3b8" font-family="system-ui" font-size="16">Bild-Platzhalter</text>' +
  '<path d="M170 140 l20-30 l15 20 l10-10 l25 35 h-70z" fill="#475569"/>' +
  '<circle cx="185" cy="100" r="10" fill="#475569"/>' +
  '</svg>'
);

function FrontendShowcase() {
  // Stable far-future deadline so the showcase ring renders a steady value
  // (~45s of 60s) instead of restarting every render.
  const [showcaseDeadlineEndsAt] = useState(() => Date.now() + 45000);
  return (
    <div>
      <Section title="Header">
        <header style={{ position: 'relative', animation: 'none' }}>
          <div className="team-header-cell team-header-left" data-team="team1">
            <span className="team-header-label">
              <span className="team-header-name">Team 1</span>
              <span className="team-header-score">: <span>12</span> Punkte</span>
            </span>
          </div>
          <div id="gameNumber">Spiel 3 von 8</div>
          <div className="team-header-cell team-header-right" data-team="team2">
            <span className="team-header-label">
              <span className="team-header-name">Team 2</span>
              <span className="team-header-score">: <span>9</span> Punkte</span>
            </span>
          </div>
        </header>
      </Section>

      <Section title="Header mit 4 Teams">
        {/* Same shape as the two-team header — a side, the counter, a side —
            except each side is a COLUMN of two team pills, the joker grid drops
            to a single row and everything steps down a size. That keeps one team
            per row, so a joker grid is never adjacent to another team's name.
            See specs/team-count.md and specs/header.md. */}
        <header data-team-count={4} style={{ position: 'relative', animation: 'none' }}>
          <div className="team-header-stack team-header-stack-left">
            {(['Team 1', 'Team 2'] as const).map((name, i) => (
              <div key={name} data-team={i === 0 ? 'team1' : 'team2'} className="team-header-cell team-header-left">
                <span className="team-header-label">
                  <span className="team-header-name">{name}</span>
                  <span className="team-header-score">: <span>{[12, 9][i]}</span> Punkte</span>
                </span>
                <HeaderJokersPreviewRow
                  side="left"
                  enabled={SHOWCASE_JOKERS}
                  used={i === 1 ? ['comeback'] : []}
                />
              </div>
            ))}
          </div>
          <div id="gameNumber">Spiel 3 von 8</div>
          <div className="team-header-stack team-header-stack-right">
            {(['Team 3', 'Team 4'] as const).map((name, i) => (
              <div key={name} data-team={i === 0 ? 'team3' : 'team4'} className="team-header-cell team-header-right">
                <HeaderJokersPreviewRow
                  side="right"
                  enabled={SHOWCASE_JOKERS}
                  used={i === 1 ? ['call-friend'] : []}
                />
                <span className="team-header-label">
                  <span className="team-header-name">{name}</span>
                  <span className="team-header-score">: <span>{[7, 4][i]}</span> Punkte</span>
                </span>
              </div>
            ))}
          </div>
        </header>
      </Section>

      <Section title="Header mit 4 Teams (ohne Joker)">
        {/* The same header with no jokers enabled (or in the last game, where
            they are hidden). Each side — with or without jokers — is a centred
            row-wrap line of content-sized pills: both teams on ONE line when the
            column is wide enough (it is at 1920px), the second dropping under
            the first when not. In this narrow showcase section the sides wrap,
            so drag the window wide to see the one-line form. See specs/header.md. */}
        <header data-team-count={4} style={{ position: 'relative', animation: 'none' }}>
          <div className="team-header-stack team-header-stack-left">
            {(['Team 1', 'Team 2'] as const).map((name, i) => (
              <div key={name} data-team={i === 0 ? 'team1' : 'team2'} className="team-header-cell team-header-left">
                <span className="team-header-label">
                  <span className="team-header-name">{name}</span>
                  <span className="team-header-score">: <span>{[12, 9][i]}</span> Punkte</span>
                </span>
              </div>
            ))}
          </div>
          <div id="gameNumber">Spiel 3 von 8</div>
          <div className="team-header-stack team-header-stack-right">
            {(['Team 3', 'Team 4'] as const).map((name, i) => (
              <div key={name} data-team={i === 0 ? 'team3' : 'team4'} className="team-header-cell team-header-right">
                <span className="team-header-label">
                  <span className="team-header-name">{name}</span>
                  <span className="team-header-score">: <span>{[7, 4][i]}</span> Punkte</span>
                </span>
              </div>
            ))}
          </div>
        </header>
      </Section>

      <Section title="Team-Anzahl-Warnung (Startseite)">
        {/* Non-blocking notice listing the games that cannot be scored at the
            configured team count. See specs/team-count.md. */}
        <div className="cache-preflight-banner team-count-warning" role="status">
          <div className="cache-preflight-banner__head">
            <span className="cache-preflight-banner__icon" aria-hidden="true">⚠️</span>
            <strong>2 Spiele passen nicht zu 3 Teams und werden ohne Wertung gespielt</strong>
          </div>
          <ul className="cache-preflight-banner__list">
            <li>Einsatzquiz <span className="team-count-warning__type">(Einsatzquiz)</span> · Runde 5</li>
            <li>Wer kennt mehr? <span className="team-count-warning__type">(Wer kennt mehr?)</span> · Runde 6</li>
          </ul>
        </div>
      </Section>

      <Section title="Führungswechsel-Banner (Lead Change)">
        <header style={{ position: 'relative', animation: 'none', marginBottom: 56 }}>
          <div className="team-header-cell team-header-left">
            <span className="team-header-label">
              <span className="team-header-name">Team 1</span>
              <span className="team-header-score">: <span>9</span> Punkte</span>
            </span>
          </div>
          <div id="gameNumber">Spiel 4 von 8</div>
          <div className="team-header-cell team-header-right">
            <span className="team-header-label">
              <span className="team-header-name">Team 2</span>
              <span className="team-header-score">: <span>12</span> Punkte</span>
            </span>
          </div>
          <div className="fuehrungswechsel-banner" style={{ animation: 'none' }}>
            Führungswechsel! <span className="fuehrungswechsel-leader">Team 2</span> führt
          </div>
        </header>
      </Section>

      <Section title="Typography">
        <h1 style={{ marginTop: 0 }}>Heading 1</h1>
        <h2>Heading 2</h2>
        <h3 style={{ marginBottom: 8 }}>Heading 3</h3>
        <GlassCard>
          <p style={{ color: 'var(--text-primary)', marginBottom: 4 }}>Primary text on glass card</p>
          <p style={{ color: 'rgba(var(--text-rgb), max(0.7, var(--text-fade-floor, 0)))', marginBottom: 4 }}>Secondary text (70%)</p>
          <p style={{ color: 'rgba(var(--text-rgb), max(0.5, var(--text-fade-floor, 0)))', marginBottom: 4 }}>Muted text (50%)</p>
          <p style={{ color: 'rgba(var(--text-rgb), max(0.35, var(--text-fade-floor, 0)))' }}>Faint text (35%)</p>
        </GlassCard>
      </Section>

      <Section title="Buttons">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'center' }}>
          <button>Accent Button</button>
          <button className="quiz-button active">Active / Success</button>
          <button className="next-game-button" style={{ margin: 0, display: 'inline-block' }}>Weiter</button>
          <button className="music-control-button" style={{ margin: 0 }}>Ausschnitt wiederholen</button>
          <button type="button" className="swap-teams-button" aria-label="Teams tauschen" title="Teams tauschen">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7.5 21 3 16.5m0 0 4.5-4.5M3 16.5h13.5" />
              <path d="M16.5 3 21 7.5m0 0-4.5 4.5M7.5 7.5H21" />
            </svg>
          </button>
          <button disabled>Disabled</button>
        </div>
      </Section>

      <Section title="PWA Install Button">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'center' }}>
          <button type="button" className="install-button install-button--frontend" style={{ marginTop: 0 }}>
            <span aria-hidden="true" className="install-button-icon">⤓</span>
            <span>App installieren</span>
          </button>
          <button type="button" className="install-button install-button--gamemaster" style={{ position: 'static' }}>
            <span aria-hidden="true" className="install-button-icon">⤓</span>
            <span>Gamemaster installieren</span>
          </button>
        </div>
      </Section>

      <Section title="Inactive Show Overlay">
        {/* Match the real .inactive-show-overlay veil (0.82 black) — the card
            hardcodes white text for that surface. */}
        <div style={{ position: 'relative', minHeight: 220, padding: 16, borderRadius: 12, background: 'rgba(0, 0, 0, 0.82)' }}>
          <div className="inactive-show-card" style={{ position: 'relative', margin: '0 auto' }}>
            <h2>Dieses Frontend ist nicht aktiv</h2>
            <p>Ein anderes Frontend ist aktuell als Haupt-Frontend registriert. Um Inhalte hier anzuzeigen und zu kontrollieren, musst du übernehmen.</p>
            <button type="button" className="inactive-show-claim-btn">Als Haupt-Frontend übernehmen</button>
          </div>
        </div>
      </Section>

      {/* Real component, forced visible and rendered in-flow instead of pinned
          to the viewport corner. See specs/crash-recovery.md. */}
      <Section title="Server getrennt (Punkt auf der Show)">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <ConnectionDot forceVisible inline />
          <span>Erscheint oben links, wenn der Server länger als 3 s nicht erreichbar ist.</span>
        </div>
      </Section>

      {/* Real component, rendered in-flow and without its 10 s timeout.
          See specs/crash-recovery.md. */}
      <Section title="Nach dem Neuladen (Hinweis unten links)">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 16 }}>
          <ResumeOfferHint inline offer={{ phase: 'game', cursor: 4 }} onResume={() => {}} />
          <ResumeOfferHint inline offer={{ phase: 'points', cursor: null }} onResume={() => {}} />
        </div>
      </Section>

      <Section title="Quiz — Question & Answer">
        <GlassCard>
          <div className="quiz-question-number">Frage 3 von 10</div>
          <div className="quiz-question" style={{ marginBottom: 16 }}>Wie heisst die Hauptstadt von Frankreich?</div>
          <img className="quiz-image" src={PLACEHOLDER_IMG} alt="Platzhalter" style={{ maxHeight: 140 }} />
          <div className="quiz-answer" style={{ animation: 'none' }}>
            <p>Paris</p>
          </div>
        </GlassCard>
      </Section>

      <Section title="Bet Quiz — Kategorie-Enthüllung">
        <GlassCard>
          <div className="quiz-question-number">Frage 2 von 8</div>
          <div className="bet-quiz-category">Geografie</div>
        </GlassCard>
      </Section>

      <Section title="Bet Quiz — Einsatz-Banner">
        <GlassCard>
          <div className="bet-quiz-banner">
            <span className="bet-quiz-banner-team">Team 1</span>
            <span className="bet-quiz-banner-members"> · Alice, Bob</span>
            <span className="bet-quiz-banner-bet"> · Einsatz: 12 Punkte</span>
          </div>
          <div className="quiz-question-number">Frage 2 von 8</div>
          <div className="quiz-question">Welche Stadt ist die Hauptstadt von Australien?</div>
          <div className="quiz-answer" style={{ animation: 'none' }}>
            <p>Canberra</p>
          </div>
        </GlassCard>
      </Section>

      <Section title="Audio Controls">
        <GlassCard>
          <div className="quiz-question">Welcher Song ist das?</div>
          <div className="audio-controls">
            <button className="audio-ctrl-btn">&#9654;</button>
            <div className="audio-ctrl-divider" />
            <button className="audio-ctrl-btn">&#8634;</button>
            <div className="audio-ctrl-divider" />
            <span className="audio-timestamp">0:12 / 0:30</span>
          </div>
          <div className="button-row">
            <button className="music-control-button" style={{ margin: 0 }}>Ausschnitt wiederholen</button>
            <button className="music-control-button" style={{ margin: 0 }}>Ganzer Song</button>
          </div>
        </GlassCard>
      </Section>

      <Section title="Answer List">
        <GlassCard>
          <div className="quiz-question" style={{ marginBottom: 12 }}>Welches Land hat die meisten Einwohner?</div>
          <ul className="answer-list" style={{ width: '100%', maxWidth: 400, margin: '0 auto' }}>
            <li>A) USA</li>
            <li className="correct">B) China</li>
            <li>C) Indien</li>
            <li>D) Russland</li>
          </ul>
        </GlassCard>
      </Section>

      <Section title="Wer kennt mehr? — Beispiele (kompaktes Raster)">
        <GlassCard>
          <div className="quiz-question" style={{ marginBottom: 12 }}>Nennt so viele Bundesländer wie möglich.</div>
          <div className="quiz-answer" style={{ animation: 'none' }}>
            <ul className="wkm-examples">
              {['Baden-Württemberg', 'Bayern', 'Berlin', 'Brandenburg', 'Bremen', 'Hamburg',
                'Hessen', 'Mecklenburg-Vorpommern', 'Niedersachsen', 'Nordrhein-Westfalen',
                'Rheinland-Pfalz', 'Saarland', 'Sachsen', 'Sachsen-Anhalt',
                'Schleswig-Holstein', 'Thüringen'].map(s => <li key={s}>{s}</li>)}
            </ul>
          </div>
        </GlassCard>
      </Section>

      <Section title="Answer with Image">
        <GlassCard style={{ textAlign: 'left' }}>
          <div className="answer-list-with-image">
            <img className="quiz-image" src={PLACEHOLDER_IMG} alt="Platzhalter" style={{ maxHeight: 120, margin: 0 }} />
            <ul className="answer-list">
              <li>A) Berlin</li>
              <li className="correct">B) Wien</li>
              <li>C) Bern</li>
            </ul>
          </div>
        </GlassCard>
      </Section>

      <Section title="Retry Image (loaded vs final failure)">
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
          <GlassCard style={{ flex: '1 1 240px', maxWidth: 320 }}>
            <div className="quiz-question-number">Geladen</div>
            <RetryImage className="quiz-image" src={PLACEHOLDER_IMG} alt="Platzhalter" style={{ maxHeight: 140 }} />
          </GlassCard>
          <GlassCard style={{ flex: '1 1 240px', maxWidth: 320 }}>
            <div className="quiz-question-number">Fehler (Browser-Default)</div>
            <RetryImage className="quiz-image" src="/does-not-exist.png" alt="Fehler-Platzhalter" maxRetries={0} style={{ maxHeight: 140 }} />
          </GlassCard>
        </div>
      </Section>

      <Section title="Asset Reload Button (frontend fallback when no GM is connected)">
        <GlassCard>
          <div className="quiz-question-number">Audio konnte nicht geladen werden</div>
          <div className="asset-reload-button-wrap">
            <AssetReloadButton onClick={() => undefined} />
          </div>
        </GlassCard>
      </Section>

      <Section title="Timer">
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
          <div className="timer-display">0:45</div>
          <div className="timer-display timer-display--low">0:08</div>
          <div className="timer-display timer-display--done" style={{ animation: 'none' }}>0:00</div>
        </div>
      </Section>

      <Section title="Gamemaster Toolbar Toggles">
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
            <button
              type="button"
              className="gm-ablauf-toggle"
              aria-pressed={false}
              title="Ablauf der Show anzeigen — aktuelles Spiel, nächstes Spiel, und direkt zu einem Punkt springen."
            >
              Ablauf
            </button>
            <button
              type="button"
              className="gm-lock-toggle"
              aria-pressed={false}
              title="Klicks und Tasten in der Gamemaster-Ansicht sperren, damit nichts versehentlich weitergeschaltet wird. Weiter/Zurück bleiben aktiv."
            >
              Steuerung sperren
            </button>
            <button
              type="button"
              className="gm-images-toggle"
              aria-pressed={false}
              title="Antwort-Bilder sind ausgeblendet. Klicken zum Einblenden."
            >
              Bilder einblenden
            </button>
            <button
              type="button"
              className="gm-answers-toggle"
              aria-pressed={false}
              title="Antworten, Antwort-Bilder und die Vorschau der nächsten Frage sind sichtbar. Klicken zum Verstecken, z. B. um den Spielern den Bildschirm zu zeigen."
            >
              Antworten verstecken
            </button>
            <button
              type="button"
              className="gm-show-controls-toggle"
              aria-pressed={false}
              title="Buttons auf der Show ausblenden (Weiter, Richtig/Falsch, Musik-Player, …), weil die Show von hier gesteuert wird."
            >
              Show-Buttons ausblenden
            </button>
            <div className="gm-deadline-group" role="group" aria-label="Deadline-Timer (Demo)">
              <div className="gm-deadline-durations" role="group" aria-label="Countdown-Dauer wählen (Demo)">
                <div className="gm-deadline-durations-label">Countdown</div>
                <div className="gm-deadline-durations-grid">
                  <button type="button" className="gm-deadline-segment">30s</button>
                  <button type="button" className="gm-deadline-segment">60s</button>
                  <button type="button" className="gm-deadline-segment">90s</button>
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
            <button
              type="button"
              className="gm-lock-toggle gm-lock-toggle--locked"
              aria-pressed={true}
              title="Klick- und Tastatursteuerung der Show ist gesperrt. Klicken zum Entsperren."
            >
              Steuerung gesperrt
            </button>
            <button
              type="button"
              className="gm-images-toggle gm-images-toggle--showing"
              aria-pressed={true}
              title="Antwort-Bilder werden angezeigt. Klicken zum Ausblenden."
            >
              Bilder ausblenden
            </button>
            <button
              type="button"
              className="gm-answers-toggle gm-answers-toggle--hidden"
              aria-pressed={true}
              title="Antworten sind versteckt — nur die Frage ist zu sehen. Klicken zum Anzeigen."
            >
              Antworten zeigen
            </button>
            <button
              type="button"
              className="gm-show-controls-toggle gm-show-controls-toggle--active"
              aria-pressed={true}
              title="Die Buttons der Show sind ausgeblendet — gesteuert wird nur hier. Klicken zum Einblenden."
            >
              Show-Buttons einblenden
            </button>
            <div className="gm-deadline-group" role="group" aria-label="Deadline-Timer aktiv (Demo)">
              <div className="gm-deadline-durations" role="group" aria-label="Countdown-Dauer wählen aktiv (Demo)">
                <div className="gm-deadline-durations-label">Countdown</div>
                <div className="gm-deadline-durations-grid">
                  <button type="button" className="gm-deadline-segment">30s</button>
                  <button type="button" className="gm-deadline-segment">60s</button>
                  <button type="button" className="gm-deadline-segment">90s</button>
                </div>
              </div>
              <div className="gm-deadline-ring">
                <DeadlineTimer endsAt={showcaseDeadlineEndsAt} totalSeconds={60} silent />
              </div>
              <button type="button" className="gm-deadline-btn gm-deadline-btn--extend">+10s</button>
              <button type="button" className="gm-deadline-btn gm-deadline-btn--pause">Pause</button>
              <button type="button" className="gm-deadline-btn gm-deadline-btn--stop">Stop</button>
            </div>
            <div className="gm-scroll-group" role="group" aria-label="Show scrollen (Demo)">
              <div className="gm-scroll-label">Scrollen</div>
              <div className="gm-scroll-grid">
                <button type="button" className="gm-scroll-btn">⤒ Anfang</button>
                <button type="button" className="gm-scroll-btn">Antwort</button>
                <button type="button" className="gm-scroll-btn">⤓ Ende</button>
              </div>
            </div>
            <div className="gm-music-group" role="group" aria-label="Hintergrundmusik (Demo)">
              <div className="gm-music-label">Musik</div>
              <div className="music-controls docked visible">
                <div className="music-controls-content">
                  <div className="music-song-info">
                    <span className="song-name" data-text="Beispiel-Titel"></span>
                    <span className="song-time">1:23 / 3:45</span>
                  </div>
                  <div className="music-controls-row">
                    <button type="button">⏸</button>
                    <div className="volume-control">
                      <input type="range" min="0" max="100" defaultValue={20} readOnly />
                      <span className="volume-label">20%</span>
                    </div>
                    <button type="button">⏭</button>
                  </div>
                  <div className="music-timeline">
                    <div className="timeline-bar">
                      <div className="timeline-progress" style={{ width: '37%' }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Gamemaster Next-Answer Preview">
        <div className="gamemaster-card" style={{ textAlign: 'center' }}>
          <div className="gamemaster-meta">Frage 3 / 10</div>
          <div className="gamemaster-title">Allgemeinwissen</div>
          <div className="gamemaster-question">Welcher Fluss ist der längste der Welt?</div>
          <div className="gamemaster-answer">Nil</div>
          <div className="gamemaster-gm-info">
            <div className="gamemaster-gm-info-label">Info für Gamemaster</div>
            <div className="gamemaster-gm-info-text">Mit 6.650 km knapp länger als der Amazonas – auch „Nil“ ohne Artikel gelten lassen.</div>
          </div>
          <div className="gamemaster-next">
            <div className="gamemaster-next-label">Nächste Frage</div>
            <div className="gamemaster-next-question">Wie viele Planeten hat unser Sonnensystem?</div>
            <div className="gamemaster-next-answer">8</div>
          </div>
        </div>
      </Section>

      {/* Hint list: the answer stays visible above it — that is the point of the
          separate block. See specs/games/city-compass.md. */}
      <Section title="Gamemaster Hinweisliste">
        <div className="gamemaster-card" style={{ textAlign: 'center' }}>
          <div className="gamemaster-meta">Frage 2 / 8</div>
          <div className="gamemaster-title">Städte-Kompass</div>
          <div className="gamemaster-question">Welche Stadt liegt im Zentrum?</div>
          <div className="gamemaster-answer">Wien · AT</div>
          <div className="gamemaster-hints">
            <div className="gamemaster-hints-label">Hinweise</div>
            <ul className="gamemaster-answer-list">
              {[
                { rank: 1, text: 'Budapest · 215 km', revealed: true },
                { rank: 2, text: 'Brno · 111 km', revealed: true },
                { rank: 3, text: 'Graz · 145 km', revealed: false },
              ].map(hint => (
                <li key={hint.rank}>
                  <div className={`gamemaster-answer-item gamemaster-answer-item--static${hint.revealed ? ' revealed' : ' pending'}`}>
                    <span className="gamemaster-answer-rank">{hint.rank}</span>
                    <span className="gamemaster-answer-text">{hint.text}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Section>

      {/* The popover a GM button with a `menu` opens next to itself (a player on
          the start screen). Shown in place here; live it is portalled to <body>
          and positioned from the tapped button. See GmButtonMenu.tsx. */}
      <Section title="Gamemaster Spieler-Menü (Auslosung)">
        <div className="gamemaster-card" style={{ textAlign: 'center' }}>
          <div className="gm-info">Vorschau – auf der Show noch verborgen. Spieler antippen zum Verschieben oder Entfernen.</div>
          <div className="gm-button-group gm-button-group--team" data-team="team1">
            <div className="gm-group-label"><TeamDot team="team1" />Team 1 (6)</div>
            <div className="gm-button-row gm-button-row--grid">
              {['Bartholomäus-Maximilian', 'Jo', 'Kathi', 'Michi H.', 'Péter', 'Steffi'].map(name => (
                <button key={name} className={`gm-btn${name === 'Kathi' ? ' gm-btn--menu-open' : ''}`}>{name}</button>
              ))}
            </div>
          </div>
          <div className="gm-menu-popover" role="menu" aria-label="Katharina „Kathi“ Berger" style={{ position: 'static', margin: '10px auto 0', width: 'fit-content' }}>
            <div className="gm-menu-title">Katharina „Kathi“ Berger</div>
            <button type="button" role="menuitem" className="gm-btn gm-menu-item">→ Team 2</button>
            <button type="button" role="menuitem" className="gm-btn gm-menu-item">→ Team 3</button>
            <button type="button" role="menuitem" className="gm-btn gm-menu-item gm-btn--danger">Entfernen</button>
          </div>
        </div>
      </Section>

      {/* After the reveal the team name on a GM team card is tapped to rename the
          team: the resting header (pencil) and the open editor with the long-name
          hint. Static copies of GroupLabelRename in GamemasterView.tsx. */}
      <Section title="Gamemaster Teamname auf der Teamkarte">
        <div className="gamemaster-controls-panel">
          <div className="gm-button-group gm-button-group--team" data-team="team1">
            <button type="button" className="gm-group-label gm-group-label--editable" aria-label="Name Team 1 ändern">
              <TeamDot team="team1" />
              <span className="gm-group-label-text">Die Donaudampfschifffahrtskapitäne (3)</span>
              <svg className="gm-group-label-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
            <div className="gm-button-row gm-button-row--grid">
              {['Anna', 'Jo', 'Kathi'].map(name => <button key={name} className="gm-btn">{name}</button>)}
            </div>
          </div>
          <div className="gm-button-group gm-button-group--team" data-team="team2">
            <form className="gm-group-rename" onSubmit={e => e.preventDefault()}>
              <div className="gm-group-rename-row">
                <TeamDot team="team2" />
                <input className="gm-input gm-group-rename-input" aria-label="Name Team 2" defaultValue="Die unglaublich schnellen Füchse" />
                <button type="submit" className="gm-btn gm-btn--primary gm-group-rename-btn" aria-label="Speichern">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                </button>
                <button type="button" className="gm-btn gm-group-rename-btn" aria-label="Abbrechen">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
              <div className="gm-group-rename-hint" role="status">{teamNameLongHint(2)}</div>
            </form>
            <div className="gm-button-row gm-button-row--grid">
              {['Ben', 'Carla', 'Dora'].map(name => <button key={name} className="gm-btn">{name}</button>)}
            </div>
          </div>
        </div>
      </Section>

      {/* A GM "Spieler hinzufügen" field with the registry autocomplete open. */}
      <Section title="Gamemaster Spieler hinzufügen (Autocomplete)">
        <div className="gamemaster-card" style={{ textAlign: 'center', paddingBottom: 120 }}>
          <form className="gm-input-group" onSubmit={e => e.preventDefault()}>
            <div className="gm-input-field">
              <label className="gm-input-label">Spieler hinzufügen</label>
              <span className="suggest-wrap">
                <input className="gm-input" placeholder="Name (mehrere mit Komma)" defaultValue="jo" readOnly />
                <span className="suggest-list" role="listbox">
                  <button type="button" role="option" aria-selected="false" className="suggest-item">Johanna Berger</button>
                  <button type="button" role="option" aria-selected="true" className="suggest-item is-active">Johannes „Jo“ Kaiser</button>
                </span>
              </span>
            </div>
            <button type="submit" className="gm-btn gm-btn--primary">Hinzufügen</button>
          </form>
        </div>
      </Section>

      <Section title="Gamemaster mit versteckten Antworten">
        <div className="gamemaster-card" style={{ textAlign: 'center' }}>
          <div className="gamemaster-meta">Frage 3 / 10</div>
          <div className="gamemaster-title">Allgemeinwissen</div>
          <div className="gamemaster-question">Welcher Fluss ist der längste der Welt?</div>
          <div className="gamemaster-answer gamemaster-answer--hidden">Antworten versteckt</div>
          <ul className="gamemaster-answer-list">
            {[1, 2, 3].map(rank => (
              <li key={rank}>
                <button
                  type="button"
                  className={`gamemaster-answer-item${rank === 1 ? ' revealed' : ' pending'}`}
                  title="In Frontend bis hierher aufdecken"
                >
                  <span className="gamemaster-answer-rank">{rank}</span>
                  <span className="gamemaster-answer-text gamemaster-answer-text--masked">•••••</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section title="Gamemaster Desync Warning">
        <div className="gm-desync-banner" role="alert">
          <div className="gm-desync-text">
            <strong className="gm-desync-title">Anzeige möglicherweise veraltet</strong>
            <span className="gm-desync-detail">
              Die angezeigte Antwort passt nicht zur aktuellen Spielphase. Synchronisiere neu, um die aktuelle Antwort zu laden.
            </span>
          </div>
          <button type="button" className="gm-btn gm-btn--primary gm-desync-btn">
            Jetzt synchronisieren
          </button>
        </div>
      </Section>

      <Section title="Gamemaster Server getrennt">
        <div style={{ display: 'grid', gap: 12 }}>
          <GmConnectionBanner forceState="offline" inline />
          <GmConnectionBanner forceState="dropped" inline />
        </div>
      </Section>

      {/* Static markup with the real classes, per the convention in this file.
          The panel is rendered in its GUTTER form (static block, no drawer
          chrome) with one row of each state. See specs/gamemaster-run-of-show.md. */}
      <Section title="Gamemaster Ablauf (Run-of-Show)">
        <nav
          className="gm-runofshow"
          aria-label="Ablauf der Show"
          style={{ position: 'static', width: 'min(320px, 100%)', transform: 'none', transition: 'none', borderRight: 'none' }}
        >
          <div className="gm-runofshow-header">
            <span className="gm-runofshow-heading">Ablauf</span>
            {/* Expand control — shown here with an explicit display, since it is
                normally scoped to the real `.gm-sidebar`. */}
            <button type="button" className="gm-runofshow-expand" style={{ display: 'inline-flex' }} aria-label="Alle Spiele zeigen">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="4 10 12 18 20 10" />
                <polyline points="4 4 12 12 20 4" />
              </svg>
            </button>
          </div>
          <div className="gm-runofshow-listbox">
          <ul className="gm-runofshow-list">
            <li className="gm-runofshow-item--window">
              <button type="button" className="gm-runofshow-row gm-runofshow-row--past">
                <span className="gm-runofshow-marker">1</span>
                <span className="gm-runofshow-text">
                  <span className="gm-runofshow-label">Allgemeinwissen</span>
                  <span className="gm-runofshow-sublabel">Klassisches Quiz</span>
                </span>
              </button>
            </li>
            <li className="gm-runofshow-item--window">
              <button type="button" className="gm-runofshow-row gm-runofshow-row--current" disabled aria-current="true">
                <span className="gm-runofshow-marker">2</span>
                <span className="gm-runofshow-text">
                  <span className="gm-runofshow-label">Quizjagd</span>
                  <span className="gm-runofshow-sublabel">Quizjagd</span>
                </span>
              </button>
            </li>
            <li className="gm-runofshow-item--window">
              <button type="button" className="gm-runofshow-row">
                <span className="gm-runofshow-marker">3</span>
                <span className="gm-runofshow-text">
                  <span className="gm-runofshow-label">Klassische Musik</span>
                  <span className="gm-runofshow-sublabel">Musikraten</span>
                </span>
              </button>
            </li>
            <li className="gm-runofshow-item--window">
              <button type="button" className="gm-runofshow-row gm-runofshow-row--missing" disabled>
                <span className="gm-runofshow-marker">4</span>
                <span className="gm-runofshow-text">
                  <span className="gm-runofshow-label">geloescht/v1</span>
                  <span className="gm-runofshow-sublabel">Referenz nicht gefunden</span>
                </span>
                <span className="gm-runofshow-badge gm-runofshow-badge--missing">Fehlt</span>
              </button>
            </li>
            <li className="gm-runofshow-item--window">
              <button type="button" className="gm-runofshow-row">
                <span className="gm-runofshow-marker">·</span>
                <span className="gm-runofshow-text">
                  <span className="gm-runofshow-label">Zusammenfassung</span>
                </span>
              </button>
            </li>
          </ul>
          </div>
        </nav>
      </Section>

      {/* Flattened out of its overlay, like the admin Confirm Dialog section. */}
      <Section title="Gamemaster Sprung-Bestätigung">
        <div className="gm-confirm-box" role="alertdialog" aria-label="Sprung bestätigen" style={{ margin: 0, animation: 'none' }}>
          <h3 className="gm-confirm-title">Zu «Finale» springen?</h3>
          <div className="gm-confirm-description">
            Das laufende Spiel wird verlassen und «Finale» startet von vorne.
            <br />
            Bereits vergebene Punkte bleiben erhalten.
          </div>
          <div className="gm-confirm-actions">
            <button type="button" className="gm-btn">Abbrechen</button>
            <button type="button" className="gm-btn gm-btn--primary">Springen</button>
          </div>
        </div>
      </Section>

      <Section title="Gamemaster Score-History (Undo)">
        <div className="gm-score-history">
          <button type="button" className="gm-score-history-header" aria-expanded="true">
            <span className="gm-score-history-title">Letzte Wertungen</span>
            <span className="gm-score-history-count" aria-hidden="true">3</span>
            <span className="gm-score-history-chevron" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </button>
          <ul className="gm-score-history-list">
            <li className="gm-score-history-item">
              <span className="gm-score-delta positive">+3</span>
              <span className="gm-score-history-meta">
                <span className="gm-score-history-team">Die Adler</span>
                <span className="gm-score-history-game">Spiel 3</span>
              </span>
              <button type="button" className="gm-btn gm-btn--danger gm-score-undo">Rückgängig</button>
            </li>
            <li className="gm-score-history-item">
              <span className="gm-score-delta negative">−2</span>
              <span className="gm-score-history-meta">
                <span className="gm-score-history-team">Quizfüchse</span>
                <span className="gm-score-history-game">Spiel 2</span>
              </span>
              <button type="button" className="gm-btn gm-btn--danger gm-score-undo">Rückgängig</button>
            </li>
          </ul>
        </div>
      </Section>

      <Section title="Gamemaster Wertung pro Frage">
        <div className="gm-qscore">
          <button type="button" className="gm-qscore-header" aria-expanded="true">
            <span className="gm-qscore-title">Wertung pro Frage</span>
            <span className="gm-qscore-count" aria-hidden="true">3/4</span>
            <span className="gm-qscore-chevron" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </span>
          </button>
          <div className="gm-qscore-body">
            <div className="gm-qscore-row gm-qscore-row--head" aria-hidden="true">
              <span className="gm-qscore-label" />
              <span className="gm-qscore-team">Die Adler</span>
              <span className="gm-qscore-team">Quizfüchse</span>
            </div>
            <ul className="gm-qscore-list">
              <li className="gm-qscore-row">
                <span className="gm-qscore-label">
                  <span className="gm-qscore-label-text">Frage 1</span>
                </span>
                <span className="gm-qscore-cell">
                  <span className="gm-qscore-value positive">+5</span>
                </span>
                <span className="gm-qscore-cell">
                  <span className="gm-qscore-value negative">−5</span>
                </span>
              </li>
              <li className="gm-qscore-row gm-qscore-row--empty">
                <span className="gm-qscore-label">
                  <span className="gm-qscore-label-text">Frage 2</span>
                  <span className="gm-qscore-label-note">keine Wertung</span>
                </span>
                <span className="gm-qscore-cell">
                  <span className="gm-qscore-value gm-qscore-value--empty">—</span>
                </span>
                <span className="gm-qscore-cell">
                  <span className="gm-qscore-value gm-qscore-value--empty">—</span>
                </span>
              </li>
              <li className="gm-qscore-row">
                <span className="gm-qscore-label">
                  <span className="gm-qscore-label-text">Frage 3</span>
                </span>
                <span className="gm-qscore-cell">
                  <span className="gm-qscore-value">0<span className="gm-qscore-repeat">2×</span></span>
                </span>
                <span className="gm-qscore-cell">
                  <span className="gm-qscore-value gm-qscore-value--empty">—</span>
                </span>
              </li>
              <li className="gm-qscore-row">
                <span className="gm-qscore-label">
                  <span className="gm-qscore-label-text">Frage 4</span>
                </span>
                <span className="gm-qscore-cell">
                  <button type="button" className="gm-btn gm-qscore-btn">−</button>
                  <span className="gm-qscore-value">1</span>
                  <button type="button" className="gm-btn gm-qscore-btn">+</button>
                </span>
                <span className="gm-qscore-cell">
                  <button type="button" className="gm-btn gm-qscore-btn" disabled>−</button>
                  <span className="gm-qscore-value gm-qscore-value--empty">—</span>
                  <button type="button" className="gm-btn gm-qscore-btn">+</button>
                </span>
              </li>
            </ul>
          </div>
        </div>
      </Section>

      <Section title="Gamemaster Pause-Hold + Joker-Bestätigung">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <button type="button" className="gm-hold-toggle gm-hold-toggle--active">Pause beenden</button>
          <div className="show-hold-card" style={{ border: '1px solid rgba(var(--glass-rgb), 0.2)', borderRadius: 16, background: 'rgba(var(--glass-rgb), 0.08)' }}>
            <div className="show-hold-icon" aria-hidden="true">⏸</div>
            <div className="show-hold-title">Gleich geht&apos;s weiter</div>
            <div className="show-hold-message">Kurze Pause — wir machen gleich weiter.</div>
          </div>
          <div className="gm-joker-confirm">
            <span className="gm-joker-confirm-team">Die Adler</span>
            <span className="gm-joker-confirm-name">Telefonjoker</span>
            <span className="gm-joker-confirm-desc">Team ruft eine Person an. Antwortet sie nicht, entscheidet der GM, ob der Joker verbraucht ist.</span>
          </div>
        </div>
      </Section>

      <Section title="Gamemaster Correct-Answers Tracker">
        <div className="gm-correct-panel">
          <div className="gm-correct-team">
            <div className="gm-correct-label">Team 1</div>
            <div className="gm-correct-members">Anna, Ben, Carla</div>
            <div className="gm-correct-row">
              <button className="gm-btn gm-correct-btn">−</button>
              <div className="gm-correct-count">5</div>
              <button className="gm-btn gm-correct-btn">+</button>
            </div>
          </div>
          <div className="gm-correct-team">
            <div className="gm-correct-label">Team 2</div>
            <div className="gm-correct-members">Dora, Eric, Finn</div>
            <div className="gm-correct-row">
              <button className="gm-btn gm-correct-btn" disabled>−</button>
              <div className="gm-correct-count">0</div>
              <button className="gm-btn gm-correct-btn">+</button>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Award Points (Auswahl)">
        <GlassCard>
          <h2 style={{ fontSize: '1.6em', marginBottom: 4 }}>Punkte vergeben</h2>
          <p className="award-points-hint">Team 1 hat gewonnen</p>
          <div className="award-teams">
            <button type="button" className="award-team-card is-selected" aria-pressed={true} style={{ animation: 'none' }}>
              <span className="award-team-card-name">
                Team 1
                <span className="award-double-badge" title="Aufholjoker: Punkte zählen doppelt">×2 Aufholjoker</span>
              </span>
              <span className="award-team-card-points">+6 Punkte</span>
              <span className="award-team-card-count">3 richtige Antworten</span>
            </button>
            <button type="button" className="award-team-card" aria-pressed={false} style={{ animation: 'none' }}>
              <span className="award-team-card-name">Team 2</span>
              <span className="award-team-card-points">0 Punkte</span>
              <span className="award-team-card-count">2 richtige Antworten</span>
            </button>
          </div>
          <button className="quiz-button award-confirm">Punkte vergeben &amp; weiter</button>
        </GlassCard>
      </Section>

      <Section title="Award Points (nichts ausgewählt)">
        <GlassCard>
          <h2 style={{ fontSize: '1.6em', marginBottom: 4 }}>Punkte vergeben</h2>
          <p className="award-points-hint">Welches Team hat gewonnen?</p>
          <div className="award-teams">
            <button type="button" className="award-team-card" aria-pressed={false} style={{ animation: 'none' }}>
              <span className="award-team-card-name">Team 1</span>
            </button>
            <button type="button" className="award-team-card" aria-pressed={false} style={{ animation: 'none' }}>
              <span className="award-team-card-name">Team 2</span>
            </button>
          </div>
          <button className="quiz-button award-confirm" disabled>Punkte vergeben &amp; weiter</button>
        </GlassCard>
      </Section>

      <Section title="Award Points (4 Teams, Unentschieden)">
        <GlassCard>
          <h2 style={{ fontSize: '1.6em', marginBottom: 4 }}>Punkte vergeben</h2>
          <p className="award-points-hint">Unentschieden — Team 1 und Team 3 erhalten Punkte</p>
          <div className="award-teams" data-team-count={4}>
            {(['Team 1', 'Team 2', 'Team 3', 'Team 4'] as const).map((name, i) => {
              const won = i === 0 || i === 2;
              return (
                <button
                  key={name}
                  type="button"
                  className={`award-team-card${won ? ' is-selected' : ''}`}
                  data-team={`team${i + 1}`}
                  aria-pressed={won}
                  style={{ animation: 'none' }}
                >
                  <span className="award-team-card-name">{name}</span>
                  <span className="award-team-card-points">{won ? '+6 Punkte' : '0 Punkte'}</span>
                  <span className="award-team-card-count">{[3, 2, 3, 1][i]} richtige Antworten</span>
                </button>
              );
            })}
          </div>
          <button className="quiz-button award-confirm">Punkte vergeben &amp; weiter</button>
        </GlassCard>
      </Section>

      <Section title="Award Points (1 Punkt pro richtiger Antwort)">
        <GlassCard>
          <h2 style={{ fontSize: '1.6em', marginBottom: 4 }}>Punkte vergeben</h2>
          <p className="award-points-hint">Jede richtige Antwort zählt 1 Punkt</p>
          {/* Read-only: the tally already decided the outcome, so the cards are
              divs — no toggle, no aria-pressed, and every card shows its points
              right away. See specs/point-system.md. */}
          <div className="award-teams">
            <div className="award-team-card is-selected is-readonly" style={{ animation: 'none' }}>
              <span className="award-team-card-name">Team 1</span>
              <span className="award-team-card-points">+4 Punkte</span>
              <span className="award-team-card-count">4 richtige Antworten</span>
            </div>
            <div className="award-team-card is-selected is-readonly" style={{ animation: 'none' }}>
              <span className="award-team-card-name">Team 2</span>
              <span className="award-team-card-points">+2 Punkte</span>
              <span className="award-team-card-count">2 richtige Antworten</span>
            </div>
          </div>
          <button className="quiz-button award-confirm">Punkte vergeben &amp; weiter</button>
        </GlassCard>
      </Section>

      <Section title="Guessing Game Tipps">
        <GlassCard>
          <div className="guess-form">
            <div className="guess-fields">
              <div className="guess-field">
                <label htmlFor="showcaseGuess1">Tipp Team 1:</label>
                <input type="number" id="showcaseGuess1" defaultValue={42} />
              </div>
              <div className="guess-field">
                <label htmlFor="showcaseGuess2">Tipp Team 2:</label>
                <input type="number" id="showcaseGuess2" defaultValue={50} />
              </div>
            </div>
            <button type="button" className="quiz-button">Tipp Abgeben</button>
          </div>
        </GlassCard>
      </Section>

      <Section title="Guessing Game Results">
        <GlassCard>
          <div className="guess-result">
            <div className="guess-result-answer" style={{ animation: 'none' }}>
              <span className="guess-result-label">Richtige Antwort</span>
              <span className="guess-result-value">45</span>
            </div>
            <div className="guess-result-teams">
              <div className="guess-result-team is-winner" style={{ animation: 'none' }}>
                <span className="guess-result-team-name">Team 1</span>
                <span className="guess-result-guess">42</span>
                <span className="guess-result-diff">Differenz: 3</span>
                <span className="guess-result-badge">Näher dran!</span>
              </div>
              <div className="guess-result-team" style={{ animation: 'none' }}>
                <span className="guess-result-team-name">Team 2</span>
                <span className="guess-result-guess">56</span>
                <span className="guess-result-diff">Differenz: 11</span>
              </div>
            </div>
          </div>
        </GlassCard>
        <GlassCard>
          <div className="guess-result">
            <div className="guess-result-answer" style={{ animation: 'none' }}>
              <span className="guess-result-label">Richtige Antwort</span>
              <span className="guess-result-value">45</span>
            </div>
            <div className="guess-result-teams">
              <div className="guess-result-team is-winner" style={{ animation: 'none' }}>
                <span className="guess-result-team-name">Team 1</span>
                <span className="guess-result-guess">42</span>
                <span className="guess-result-diff">Differenz: 3</span>
                <span className="guess-result-badge is-tie">Gleichstand!</span>
              </div>
              <div className="guess-result-team is-winner" style={{ animation: 'none' }}>
                <span className="guess-result-team-name">Team 2</span>
                <span className="guess-result-guess">48</span>
                <span className="guess-result-diff">Differenz: 3</span>
                <span className="guess-result-badge is-tie">Gleichstand!</span>
              </div>
            </div>
          </div>
        </GlassCard>
      </Section>

      <Section title="Bandle Tracks">
        <div className="bandle-tracks" style={{ margin: 0 }}>
          <div className="bandle-track hidden">
            <div className="bandle-track-number">Stufe 1</div>
            <div className="bandle-track-label">???</div>
          </div>
          <div className="bandle-track revealed">
            <div className="bandle-track-number">Stufe 2</div>
            <div className="bandle-track-label">Gitarre</div>
          </div>
          <div className="bandle-track revealed active" style={{ animation: 'none' }}>
            <div className="bandle-track-number">Stufe 3</div>
            <div className="bandle-track-label">Gesang</div>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <div className="bandle-tracks" style={{ margin: 0, maxWidth: 300 }}>
            <div className="bandle-track bandle-track-answer hidden" style={{ minHeight: 'auto', padding: 12 }}>Antwort aufdecken</div>
            <div className="bandle-track bandle-track-answer revealed" style={{ minHeight: 'auto', padding: 12 }}>Bohemian Rhapsody</div>
          </div>
        </div>
        <div className="bandle-meta" style={{ marginTop: 12 }}>
          <span className="bandle-meta-item"><span className="bandle-meta-label">Kuenstler: </span>Queen</span>
          <span className="bandle-meta-item"><span className="bandle-meta-label">Jahr: </span>1975</span>
        </div>
        <div className="bandle-player" style={{ marginTop: 12 }}>
          <div className="bandle-progress" style={{ padding: 0, height: 6 }}>
            <div className="bandle-progress-fill" style={{ width: '45%' }} />
          </div>
        </div>
      </Section>

      <Section title="Statement cards (Q1 / Four Statements)">
        <div className="statements-container" style={{ maxWidth: 500, margin: '0 auto' }}>
          <div className="statement">Ich war schon einmal in Japan</div>
          <div className="statement" style={{ background: 'rgba(var(--glass-rgb), 0.2)' }}>Ich kann Klavier spielen (hover)</div>
          <div className="statement" style={{ background: 'rgba(74, 222, 128, 0.3)', borderColor: 'rgba(74, 222, 128, 0.6)' }}>Wahre Aussage (Q1 grün)</div>
          <div className="statement" style={{ background: 'rgba(255, 59, 48, 0.3)', borderColor: 'rgba(255, 59, 48, 0.6)' }}>Falsche Aussage (Q1 rot)</div>
          <div className="statement" style={{ background: 'rgba(var(--card-success-rgb, var(--success-rgb)), 0.2)', borderColor: 'rgba(var(--card-success-rgb, var(--success-rgb)), 0.7)', borderWidth: 2, color: 'var(--card-success, var(--success))', fontSize: '1.5em', fontWeight: 700, textAlign: 'center' }}>Lösung (Four Statements)</div>
        </div>
      </Section>

      <Section title="Ranking rows (ordered-answer reveal)">
        <div className="quiz-question" style={{ textAlign: 'center' }}>Top 5 umsatzstärkste Filme 2023 – in absteigender Reihenfolge</div>
        <div className="ranking-topic">Optionaler Untertitel</div>
        <div className="statements-container" style={{ maxWidth: 500, margin: '0 auto' }}>
          <div className="statement ranking-row">
            <span className="ranking-rank">1.</span>
            <span className="ranking-text">Barbie</span>
          </div>
          <div className="statement ranking-row">
            <span className="ranking-rank">2.</span>
            <span className="ranking-text">The Super Mario Bros. Movie</span>
          </div>
          <div className="statement ranking-row ranking-row--last">
            <span className="ranking-rank">3.</span>
            <span className="ranking-text">Oppenheimer</span>
          </div>
        </div>
      </Section>

      <Section title="Ranking item pool (items – guessing phase)">
        <div className="quiz-question" style={{ textAlign: 'center' }}>Ordne diese Länder nach ihrer Fläche – das größte zuerst</div>
        <div className="ranking-pool-label">Diese Elemente in die richtige Reihenfolge bringen:</div>
        <div className="statements-container" style={{ maxWidth: 500, margin: '0 auto' }}>
          <div className="statement ranking-row ranking-pool-row">
            <span className="ranking-rank ranking-pool-bullet" aria-hidden="true">•</span>
            <span className="ranking-text">China</span>
          </div>
          <div className="statement ranking-row ranking-pool-row">
            <span className="ranking-rank ranking-pool-bullet" aria-hidden="true">•</span>
            <span className="ranking-text">Russland</span>
          </div>
          <div className="statement ranking-row ranking-pool-row">
            <span className="ranking-rank ranking-pool-bullet" aria-hidden="true">•</span>
            <span className="ranking-text">Kanada</span>
          </div>
        </div>
      </Section>

      <Section title="Quizjagd Labels">
        <GlassCard>
          <p className="quizjagd-team-label">Team 1 ist dran</p>
          <p className="quizjagd-difficulty">Schwierigkeit: Mittel</p>
        </GlassCard>
      </Section>

      <Section title="Color Swatches">
        <div className="color-swatches">
          <div className="color-swatch" style={{ background: '#e63946' }} />
          <div className="color-swatch" style={{ background: '#457b9d' }} />
          <div className="color-swatch" style={{ background: '#2a9d8f' }} />
          <div className="color-swatch" style={{ background: '#e9c46a' }} />
        </div>
      </Section>

      <Section title="Image Guess">
        <GlassCard>
          <div className="image-guess-step">Aufloesung: 25%</div>
          <div className="image-guess-container" style={{ maxWidth: 300, margin: '0 auto' }}>
            <img className="image-guess-image" src={PLACEHOLDER_IMG} alt="Platzhalter" style={{ imageRendering: 'pixelated', filter: 'blur(6px)' }} />
          </div>
        </GlassCard>
      </Section>

      <Section title="Color Guess (Pie Chart)">
        <GlassCard>
          <div style={{ display: 'flex', justifyContent: 'center', maxWidth: 320, margin: '0 auto' }}>
            <ColorPie
              colors={[
                { hex: '#1E90FF', percent: 52 },
                { hex: '#34A853', percent: 28 },
                { hex: '#FBBC05', percent: 14 },
                { hex: '#EA4335', percent: 6 },
              ]}
              highlightIdx={null}
              onHighlight={() => {}}
            />
          </div>
          <div className="color-guess-tooltip">Hover über ein Segment für den Farbcode</div>
        </GlassCard>
      </Section>

      <Section title="City Compass (Kompass-Rose)">
        <GlassCard>
          <div className="city-compass-stage">
            <CompassRose
              center={{ name: 'Wien', lat: 48.2085, lon: 16.3721, country: 'AT' }}
              neighbors={[
                { name: 'Prag', lat: 50.088, lon: 14.4208, country: 'CZ' },
                { name: 'Budapest', lat: 47.4984, lon: 19.0404, country: 'HU' },
                { name: 'Berlin', lat: 52.5244, lon: 13.4105, country: 'DE' },
                { name: 'Rom', lat: 41.8919, lon: 12.5113, country: 'IT' },
                { name: 'Krems an der Donau', lat: 48.4092, lon: 15.6142, country: 'AT' },
              ]}
              showDistances
            />
            <div className="city-compass-progress">5 von 5 Städten</div>
          </div>
        </GlassCard>
        <GlassCard>
          {/* The solved centre, because that is where the rose has to hold a second
              colour: the answer pill carries the success token on top of the drawing. */}
          <div className="city-compass-stage">
            <CompassRose
              center={{ name: 'Wien', lat: 48.2085, lon: 16.3721, country: 'AT' }}
              neighbors={[
                { name: 'Prag', lat: 50.088, lon: 14.4208, country: 'CZ' },
                { name: 'Budapest', lat: 47.4984, lon: 19.0404, country: 'HU' },
                { name: 'München', lat: 48.1374, lon: 11.5755, country: 'DE' },
                { name: 'Zagreb', lat: 45.8144, lon: 15.978, country: 'HR' },
              ]}
              solved
            />
          </div>
        </GlassCard>
      </Section>

      {/* Film stripe ("Filmstreifen"): the stripe as a film opens. The
          colours are the stripe's own content, so the theme only shows in the frame
          around it and in the notice for a film without a stripe.
          See specs/games/film-stripe.md. */}
      <Section title="Filmstreifen (Farbstreifen)">
        <GlassCard>
          <div className="film-stripe-stage">
            <FilmStripeBar colors={SHOWCASE_FILM_STRIPE} />
          </div>
        </GlassCard>
        <GlassCard>
          <div className="film-stripe-stage">
            <div className="film-stripe-missing">Für diesen Film wurde noch kein Farbstreifen berechnet.</div>
          </div>
        </GlassCard>
        {/* The large hover preview (own hover or the gamemaster's), shown in place
            here instead of as a fixed overlay. No cached frames in the showcase. */}
        <GlassCard>
          <FilmStripeStagePreview path="showcase.m4v" stripe={SHOWCASE_FILM_STRIPE_STATUS} index={60} inline />
        </GlassCard>
      </Section>

      {/* Venn ("Schnittmenge"): the open puzzle with a long category name, and the
          solved three-circle state — the hint circle carries the gold token, the
          answer pill the success token. See specs/games/venn.md. */}
      <Section title="Schnittmenge (Venn-Diagramm)">
        <GlassCard>
          <div className="venn-stage">
            <VennDiagram sets={['Programmiersprache', 'Stadt im Burgenland']} />
          </div>
        </GlassCard>
        <GlassCard>
          <div className="venn-stage">
            <VennDiagram sets={['Planet', 'Schokoriegel', 'Römischer Gott']} solved answer="Mars" />
          </div>
        </GlassCard>
      </Section>

      {/* The hidden draw before "Teams zuweisen": alphabetical name grid (the ✕
          shows on hover), add field, reveal button. See specs/team-management.md
          ("Verdeckte Auslosung"). */}
      <Section title="Verdeckte Auslosung (vor „Teams zuweisen“)">
        <div className="draw-setup">
          {/* Nicknames; a surname prefix only where a nickname occurs twice
              ("Michi H." / "Michi P."). See specs/players.md. */}
          <p className="draw-pool-count">8 Spieler · die Teams werden gleich ausgelost</p>
          {/* Few players → large chips (HomeScreen: DRAW_POOL_LARGE_MAX). */}
          <ul className="draw-pool" aria-label="Spieler" data-size="large">
            {['Alex', 'Andi', 'Bianca', 'Isabella', 'Johannes Ka.', 'Johannes Ko.', 'Michi H.', 'Michi P.'].map(name => (
              <li key={name} className="draw-pool-name">
                <span className="draw-pool-label">{name}</span>
                <button type="button" className="draw-pool-remove" aria-label={`${name} entfernen`}><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" /></svg></button>
              </li>
            ))}
          </ul>
          {/* The add field's autocomplete, open: registry players not in the draw
              yet, with full name and nickname. See specs/players.md. */}
          <form className="name-form draw-add-form" onSubmit={e => e.preventDefault()} style={{ marginBottom: 96 }}>
            <span className="suggest-wrap">
              <input placeholder="Name" aria-label="Name hinzufügen" defaultValue="mi" readOnly />
              <span className="suggest-list" role="listbox">
                <button type="button" role="option" aria-selected="true" className="suggest-item is-active">Michael „Michi“ Huber</button>
                <button type="button" role="option" aria-selected="false" className="suggest-item">Michaela „Michi“ Pichler</button>
              </span>
            </span>
            <button type="submit">Hinzufügen</button>
          </form>
          <p className="draw-add-feedback" role="status">„Anna Müller“ ist schon dabei.</p>
          <button type="button" className="draw-reveal-button">Teams zuweisen</button>
        </div>
      </Section>

      {/* More than DRAW_POOL_LARGE_MAX players: the grid keeps the compact chips. */}
      <Section title="Verdeckte Auslosung mit vielen Spielern">
        <div className="draw-setup">
          <p className="draw-pool-count">19 Spieler · die Teams werden gleich ausgelost</p>
          <ul className="draw-pool" aria-label="Spieler">
            {['Andi', 'Anita', 'Conzi', 'Fabi', 'Flo', 'Ines', 'Jo', 'Kerstin', 'Luki', 'Maxi', 'Péter', 'Phillip', 'Raphi', 'Ricky', 'Seifi', 'Steffi', 'Theresa', 'Thomas', 'Vroni'].map(name => (
              <li key={name} className="draw-pool-name">
                <span className="draw-pool-label">{name}</span>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* A long roster after the reveal: the members share a column grid
          (measured by rosterFit.ts → data-columns) so the card stays on a 1080p screen. */}
      <Section title="Zwei Teams mit vielen Spielern">
        <div id="teams" data-team-count={2} style={{ marginTop: 0 }}>
          {[
            ['Jo', 'Kathi', 'Michi H.', 'David', 'Phillip L.', 'Kerstin', 'Steffi', 'Julia', 'Péter', 'Mike', 'Manuel', 'Tom'],
            ['Obi', 'Gerhard', 'Ines', 'Andi', 'Maxi', 'Rainer', 'Theresa', 'Ricky', 'Thomas', 'Martin', 'Sebi', 'Michael M.'],
          ].map((members, i) => (
            <div className="team" data-team={`team${i + 1}`} key={i}>
              <TeamCardName team={`team${i + 1}` as TeamKey} name={`Team ${i + 1}`} />
              <ul className="team-members team-members-editable" data-columns={2}>
                {members.map(m => (
                  <li className="team-member-row" key={m}>
                    <input className="team-member-input" defaultValue={m} readOnly />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Team-Name bearbeiten (Klick auf Überschrift)">
        <div className="team" style={{ minWidth: 220 }}>
          <TeamCardName team="team1" name="Die Unbesiegbaren Adler" />
        </div>
        <div className="team" style={{ minWidth: 220, marginTop: 12 }}>
          <input className="team-name-edit-input" defaultValue="Die Unbesiegbaren Adler" readOnly />
          <p className="team-name-hint" role="status">{teamNameLongHint(3)}</p>
        </div>
      </Section>

      {/* Four cards in the setup screen's own `#teams[data-team-count=4]`
          grid: every heading gets ONE full-size line of height, and a name too
          long for it is fitted into that same height at a smaller size by
          `useFitTeamName` instead of being cut off (specs/team-management.md).
          The member names use the wider 3-4 team scale. */}
      <Section title="Vier Teams: lange Überschrift + Roster">
        <div id="teams" data-team-count={4} style={{ marginTop: 0 }}>
          {[
            { name: 'Die absolut unbesiegbaren Adler vom Nordhang', members: ['Maxi', 'Mitch', 'Thomas'] },
            { name: 'Donaudampfschifffahrtsgesellschaftskapitäne', members: ['Péter', 'Gerhard', 'Kathi'] },
            { name: 'Isi allein zu Haus', members: ['Maus', 'Anna Huber', 'Carina'] },
            { name: 'Team 4', members: ['Anna Hubert.', 'Isabella', 'Bianca'] },
          ].map(({ name, members }, i) => (
            <div className="team" data-team={`team${i + 1}`} key={name}>
              <TeamCardName team={`team${i + 1}` as TeamKey} name={name} />
              <ul className="team-members team-members-editable">
                {members.map(m => (
                  <li className="team-member-row" key={m}>
                    <input className="team-member-input" defaultValue={m} readOnly />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Team-Roster bearbeiten (inline)">
        <div className="team" style={{ minWidth: 260 }}>
          <TeamCardName team="team1" name="Team 1" />
          <ul className="team-members team-members-editable">
            <li className="team-member-row">
              <input className="team-member-input" defaultValue="Anna" readOnly />
            </li>
            <li className="team-member-row">
              <input className="team-member-input" defaultValue="Ben" readOnly />
            </li>
            <li className="team-member-row">
              <input className="team-member-input" placeholder="+ Spieler hinzufügen" readOnly />
            </li>
          </ul>
        </div>
      </Section>

      {/* All FOUR cards carry `data-team`, because that is what the accent ring
          hangs off: it resolves --team-color per team from the operator's colour,
          else the theme's --team1-house … --team4-house. With only two cards here,
          a theme's teams 3/4 accents were unverifiable. The panels of the theme
          grid reset --teamN-color, so THIS section always shows the theme's own
          house colours. See specs/themes.md and specs/team-colors.md. */}
      <Section title="Team Cards (Haus-Akzente, 4 Teams)">
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {[
            { key: 'team1', name: 'Team 1', members: 'Anna, Ben, Clara', points: '12 Punkte' },
            { key: 'team2', name: 'Team 2', members: 'David, Eva, Finn', points: '9 Punkte' },
            { key: 'team3', name: 'Team 3', members: 'Greta, Hans, Ida', points: '7 Punkte' },
            { key: 'team4', name: 'Team 4', members: 'Jonas, Klara, Lena', points: '4 Punkte' },
          ].map(team => (
            <div key={team.key} id={team.key} data-team={team.key} className="team" style={{ flex: 1, minWidth: 180 }}>
              <h2 style={{ fontSize: '1.2em' }}>{team.name}</h2>
              <p style={{ color: 'rgba(var(--text-rgb), max(0.7, var(--text-fade-floor, 0)))' }}>{team.members}</p>
              <p style={{ fontSize: '1.5em', fontWeight: 700, marginTop: 8 }}>{team.points}</p>
            </div>
          ))}
        </div>
      </Section>

      {/* Per-team colours. The colours are hardcoded and the wrapper carries
          `.team-colors-on`, so the section renders the same in every theme and in
          a screenshot regardless of whether the operator has the feature on.
          Team 3 deliberately has NO colour, so the fallback to the theme's own
          --team3-house (and to nothing, in a theme without one) is visible here
          too. See specs/team-colors.md. */}
      <Section title="Team-Farben (Akzent + Punkt)">
        <div
          className="team-colors-on"
          style={{
            '--team1-color': '#ff5d6c',
            '--team2-color': '#4f8af0',
            // `initial` (the guaranteed-invalid value), not "omitted": the
            // operator's own --team3-color on <html> would otherwise inherit in
            // and hide the theme-fallback case this row exists to show.
            '--team3-color': 'initial',
            '--team4-color': '#e0c918',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          } as CSSProperties}
        >
          <header style={{ position: 'relative', animation: 'none' }}>
            <div className="team-header-cell team-header-left" data-team="team1">
              <span className="team-header-label">
                <TeamDot team="team1" />
                <span className="team-header-name">Team 1</span>
                <span className="team-header-score">: <span>12</span> Punkte</span>
              </span>
            </div>
            <div id="gameNumber">Spiel 3 von 8</div>
            <div className="team-header-cell team-header-right" data-team="team2">
              <span className="team-header-label">
                <TeamDot team="team2" />
                <span className="team-header-name">Team 2</span>
                <span className="team-header-score">: <span>9</span> Punkte</span>
              </span>
            </div>
          </header>
          <div className="award-teams" data-team-count={4}>
            {(['team1', 'team2', 'team3', 'team4'] as const).map((key, i) => (
              <div
                key={key}
                data-team={key}
                className={`award-team-card${i === 0 ? ' is-selected' : ''}`}
              >
                <span className="award-team-card-name">
                  <TeamDot team={key} />
                  Team {i + 1}
                </span>
                <span className="award-team-card-points">{i === 0 ? '+4 Punkte' : '0 Punkte'}</span>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {(['team1', 'team2', 'team3', 'team4'] as const).map((key, i) => (
              <div key={key} data-team={key} className="gm-joker-team" style={{ flex: 1, minWidth: 150 }}>
                <div className="gm-joker-team-label">
                  <span><TeamDot team={key} />Team {i + 1}</span>
                  <span className="gm-joker-team-remaining">{i} / 3</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Rules Container">
        <div className="rules-container" style={{ width: '100%', margin: 0, animation: 'none' }}>
          <h1 style={{ fontSize: '1.4em', textShadow: 'none', marginTop: 0 }}>Spielregeln</h1>
          <ul style={{ textAlign: 'left', listStyleType: 'disc', paddingLeft: 24, marginBottom: 0 }}>
            <li style={{ padding: '6px 0', border: 'none' }}>Jedes Team beantwortet abwechselnd</li>
            <li style={{ padding: '6px 0', border: 'none' }}>Pro richtige Antwort gibt es Punkte</li>
          </ul>
          {/* Generic joker explanation block, shown when the active gameshow has
              jokers enabled — see specs/jokers.md + GlobalRulesScreen. */}
          <ul
            className="rules-joker-list rules-joker-list--divided"
            style={{ textAlign: 'left', listStyleType: 'disc', paddingLeft: 24, marginTop: 24, marginBottom: 0 }}
          >
            {GENERIC_JOKER_RULES.map((rule, i) => (
              <li key={i} style={{ padding: '6px 0', border: 'none' }}>{rule}</li>
            ))}
          </ul>
        </div>
      </Section>

      <Section title="Siegerbildschirm mit großem Team">
        {/* The real card is fixed and viewport-centred; here it is placed in the
            flow so the theme is verifiable. Nine names show the balanced roster
            grid (`memberColumns` → data-columns) — see specs/team-management.md. */}
        <div
          className="winner-announcement"
          style={{ position: 'static', transform: 'none', animation: 'none', width: '100%', minWidth: 0, maxWidth: '100%' }}
        >
          <h1 style={{ fontSize: '2em', animation: 'none' }}>Die Rasenden Reporter hat gewonnen!</h1>
          <ul className="winner-members" data-columns={3}>
            {['Anna', 'Bernd', 'Christina', 'Dominik', 'Elena', 'Franz', 'Gabriele', 'Hannes', 'Isabella'].map(name => (
              <li key={name} style={{ animation: 'none', opacity: 1 }}>{name}</li>
            ))}
          </ul>
        </div>
      </Section>

      <Section title="Loading Spinner">
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <div className="video-loading-spinner" />
        </div>
      </Section>

      <Section title="Header Jokers">
        <HeaderJokersShowcase />
      </Section>
    </div>
  );
}

function HeaderJokersShowcase() {
  const sampleIds = JOKER_CATALOG.slice(0, 4).map(j => j.id);
  const firstId = JOKER_CATALOG[0]?.id ?? '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <HeaderJokersRowPreview
        heading="Normal — 4 verfügbar, 1 verbraucht (Team 1)"
        enabled={sampleIds}
        team1Used={[firstId]}
        team2Used={[]}
        isLastGame={false}
      />
      <HeaderJokersRowPreview
        heading="Letztes Spiel ohne Freigabe — komplett ausgeblendet"
        enabled={sampleIds}
        team1Used={[firstId]}
        team2Used={[]}
        isLastGame
      />
      <HeaderJokersRowPreview
        heading="Aufholjoker — gesperrt für das führende Team (Team 1), verfügbar für das zurückliegende (Team 2)"
        enabled={[...sampleIds, 'comeback']}
        team1Used={[]}
        team2Used={[]}
        team1Locked={['comeback']}
        isLastGame={false}
      />
      <HeaderJokersRowPreview
        heading="Keine Joker aktiviert — gar nichts rendert"
        enabled={[]}
        team1Used={[]}
        team2Used={[]}
        isLastGame={false}
      />
    </div>
  );
}

interface HeaderJokersRowPreviewProps {
  heading: string;
  enabled: string[];
  team1Used: string[];
  team2Used: string[];
  isLastGame: boolean;
  team1Locked?: string[];
  team2Locked?: string[];
}

function HeaderJokersRowPreview({ heading, enabled, team1Used, team2Used, isLastGame, team1Locked, team2Locked }: HeaderJokersRowPreviewProps) {
  // Empty-state: nothing renders either when no jokers are enabled, or in the
  // last game when the gameshow doesn't allow jokers there (default).
  if (enabled.length === 0 || isLastGame) {
    const note = isLastGame
      ? '(Im letzten Spiel werden alle Joker komplett ausgeblendet, sofern nicht freigegeben.)'
      : '(Nichts wird gerendert, wenn keine Joker aktiviert sind.)';
    return (
      <div>
        <div style={{ fontSize: '0.85em', color: 'rgba(var(--text-rgb), max(0.6, var(--text-fade-floor, 0)))', marginBottom: 8 }}>
          {heading}
        </div>
        <div style={{ fontStyle: 'italic', color: 'rgba(var(--text-rgb), max(0.5, var(--text-fade-floor, 0)))' }}>
          {note}
        </div>
      </div>
    );
  }
  return (
    <div>
      <div style={{ fontSize: '0.85em', color: 'rgba(var(--text-rgb), max(0.6, var(--text-fade-floor, 0)))', marginBottom: 8 }}>
        {heading}
      </div>
      <header style={{ position: 'relative', animation: 'none' }}>
        <div className="team-header-cell team-header-left">
          <span className="team-header-label">
            <span className="team-header-name">Team 1</span>
            <span className="team-header-score">: <span>7</span> Punkte</span>
          </span>
          <HeaderJokersPreviewRow side="left" enabled={enabled} used={team1Used} lockedIds={team1Locked} />
        </div>
        <div id="gameNumber">Spiel 3 von 8</div>
        <div className="team-header-cell team-header-right">
          <HeaderJokersPreviewRow side="right" enabled={enabled} used={team2Used} lockedIds={team2Locked} />
          <span className="team-header-label">
            <span className="team-header-name">Team 2</span>
            <span className="team-header-score">: <span>5</span> Punkte</span>
          </span>
        </div>
      </header>
    </div>
  );
}

interface HeaderJokersPreviewRowProps {
  /** Which header half the cell sits in — drives the separator side + tooltip
      direction, exactly as in `TeamJokers`. */
  side: 'left' | 'right';
  enabled: string[];
  used: string[];
  lockedIds?: string[];
}

function HeaderJokersPreviewRow({ side, enabled, used, lockedIds = [] }: HeaderJokersPreviewRowProps) {
  return (
    <div className={`header-jokers header-jokers-${side}`} role="group" aria-label="Joker (Vorschau)">
      {enabled.map(id => {
        const def = getJoker(id);
        if (!def) return null;
        const isUsed = used.includes(id);
        const locked = lockedIds.includes(id) && !isUsed;
        const tooltip = `${def.name} — ${def.description}`;
        return (
          <button
            key={id}
            type="button"
            className={`header-joker${isUsed ? ' header-joker-used' : ''}${locked ? ' header-joker-locked' : ''}`}
            aria-label={tooltip}
            aria-pressed={isUsed}
            data-tooltip={tooltip}
          >
            <span className="header-joker-svg" aria-hidden="true">
              <JokerIcon id={id} size={18} />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function JobRowShowcase() {
  const now = Date.now();
  const jobs: UnifiedJob[] = [
    {
      key: 'demo-yt',
      source: 'yt',
      dl: { id: 'yt-1', title: 'Bohemian Rhapsody (Official Video)', phase: 'downloading', percent: 47, playlistTotal: 12, playlistDone: 3, elapsed: 42 },
    },
    {
      key: 'demo-yt-resolving',
      source: 'yt',
      dl: { id: 'yt-2', title: 'Playlist: Top 100 Songs', phase: 'resolving', percent: 0, elapsed: 3 },
    },
    {
      key: 'demo-video-running',
      source: 'bgTask',
      task: {
        id: 'demo-1', type: 'compressed-warmup', status: 'running',
        label: 'Compressed-Warmup: the-matrix-1999.mp4',
        detail: '68 %', elapsed: 42, queuedAt: now - 120_000, runningAt: now - 42_000,
        meta: { video: 'films/the-matrix-1999.mp4', start: 900, end: 940, kind: 'compressed' },
      },
    },
    {
      key: 'demo-whisper',
      source: 'whisper',
      job: { video: 'interviews/elon-musk.mp4', language: 'en', status: 'running', phase: 'transcribing', percent: 23, elapsed: 180 },
    },
    {
      key: 'demo-nas',
      source: 'bgTask',
      task: { id: 'demo-2', type: 'nas-sync', status: 'running', label: 'NAS Sync: upload images/poster.png', elapsed: 3, queuedAt: now - 3_000, runningAt: now - 3_000 },
    },
    {
      key: 'demo-video-queued-1',
      source: 'bgTask',
      task: {
        id: 'demo-3', type: 'sdr-warmup', status: 'queued',
        label: 'SDR-Warmup: dune-2021.m4v',
        detail: '120s–160s', elapsed: 0, queuedAt: now - 5_000,
        meta: { video: 'films/dune-2021.m4v', start: 120, end: 160, kind: 'sdr' },
      },
    },
    {
      key: 'demo-video-queued-2',
      source: 'bgTask',
      task: {
        id: 'demo-4', type: 'compressed-warmup', status: 'queued',
        label: 'Compressed-Warmup: interstellar.mp4',
        detail: '45s–80s', elapsed: 0, queuedAt: now - 3_000,
        meta: { video: 'films/interstellar.mp4', start: 45, end: 80, kind: 'compressed' },
      },
    },
    {
      key: 'demo-whisper-pending',
      source: 'whisper',
      job: { video: 'podcasts/episode-42.mp4', language: 'de', status: 'pending', percent: 0, elapsed: 0 },
    },
    {
      key: 'demo-poster',
      source: 'bgTask',
      task: { id: 'demo-5', type: 'poster-fetch', status: 'done', label: 'Poster: inception.jpg', elapsed: 2, queuedAt: now - 2_000, runningAt: now - 2_000 },
    },
    {
      key: 'demo-error',
      source: 'bgTask',
      task: { id: 'demo-6', type: 'faststart', status: 'error', label: 'Faststart-Remux: clip.mp4', detail: 'ffmpeg exit 1: codec unsupported', elapsed: 8, queuedAt: now - 8_000, runningAt: now - 8_000 },
    },
  ];
  return <>{jobs.map(j => <JobRow key={j.key} job={j} />)}</>;
}

const DEMO_PRESETS: RulesPreset[] = [
  {
    id: 'demo-a',
    name: 'Gleichzeitig schriftlich',
    rules: ['Jede Frage wird beiden Teams gleichzeitig gestellt.', 'Die Teams schreiben ihre Antwort auf.'],
    rulesSolo: ['Die Antwort wird aufgeschrieben.'],
    rulesMulti: ['Jede Frage wird allen Teams gleichzeitig gestellt.', 'Die Teams schreiben ihre Antwort auf.'],
  },
  {
    id: 'demo-b',
    name: 'Abwechselnd',
    rules: ['Die Teams raten abwechselnd.', 'Antwortet ein Team falsch oder nicht, darf das andere Team antworten.'],
    rulesSolo: ['Pro Frage darf einmal geraten werden.'],
    rulesMulti: ['Die Teams raten abwechselnd.', 'Antwortet ein Team falsch oder nicht, darf das nächste Team antworten.'],
  },
  {
    id: 'demo-c',
    name: 'Gleichzeitig (erste richtige gewinnt)',
    rules: ['Beide Teams raten gleichzeitig.', 'Die erste richtige Antwort gewinnt.', 'Die Teams dürfen beliebig oft raten.'],
    rulesSolo: ['Es darf beliebig oft geraten werden.'],
    rulesMulti: ['Alle Teams raten gleichzeitig.', 'Die erste richtige Antwort gewinnt.', 'Die Teams dürfen beliebig oft raten.'],
  },
];

/** Team counts the showcase steps through, so every preset band is visible. */
const DEMO_TEAM_COUNTS = [1, 2, 4];

function LiveRulesEditorDemo() {
  const [rules, setRules] = useState<string[]>([
    'Es muss die Firma anhand des Logos erraten werden.',
    'Eigene Regel A.',
    'Eigene Regel B.',
    'Eigene Regel C.',
  ]);
  const [activePresetId, setActivePresetId] = useState<string | undefined>(undefined);
  const [randomize, setRandomize] = useState(false);
  const [limit, setLimit] = useState<string>('');
  // Preset rules are team-count-sensitive (specs/rules-presets.md); switching the count
  // here shows the locked rows and the band note in all three bands.
  const [teamCount, setTeamCount] = useState(2);
  return (
    <>
    <div className="be-preset-buttons" style={{ marginBottom: 8 }}>
      {DEMO_TEAM_COUNTS.map(n => (
        <button
          key={n}
          type="button"
          className={`be-icon-btn${teamCount === n ? ' is-active' : ''}`}
          onClick={() => setTeamCount(n)}
        >
          {n} {n === 1 ? 'Team' : 'Teams'}
        </button>
      ))}
    </div>
    <RulesEditor
      rules={rules}
      onChange={setRules}
      taskLine
      presets={DEMO_PRESETS}
      activePresetId={activePresetId}
      onPresetChange={setActivePresetId}
      teamCount={teamCount}
      extraCenter={
        <label className="be-toggle">
          <input type="checkbox" checked={randomize} onChange={e => setRandomize(e.target.checked)} />
          <span className="be-toggle-track" />
          <span className="be-toggle-label">Fragen zufällig anordnen</span>
        </label>
      }
      extra={
        <label className="be-toggle" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="be-toggle-label">Fragen limitieren auf</span>
          <input
            type="number"
            min={1}
            className="be-input"
            style={{ width: 70 }}
            value={limit}
            placeholder="–"
            onChange={e => setLimit(e.target.value)}
          />
        </label>
      }
    />
    </>
  );
}

const SHOWCASE_NAS_CONFLICTS: NasSyncConflictEntry[] = [
  { rel: 'images/Tiere/Fuchs.jpg', action: 'delete-local', folder: 'images', reason: 'loss-ratio-veto', lossRatio: 0.123, runId: 'demo', detectedAt: 0, lastSeenAt: 0 },
  { rel: 'images/Tiere/Dachs.jpg', action: 'delete-local', folder: 'images', reason: 'loss-ratio-veto', lossRatio: 0.123, runId: 'demo', detectedAt: 0, lastSeenAt: 0 },
  { rel: 'audio/Intro.mp3', action: 'delete-nas', folder: 'audio', reason: 'bulk-cap', runId: 'demo', detectedAt: 0, lastSeenAt: 0 },
];

function AdminShowcase() {
  return (
    <div>
      <Section title="Page Title">
        <h2 className="tab-title">Konfiguration</h2>
        <span className="section-title">Gameshows</span>
      </Section>

      <Section title="Team-Farben (Farbwähler)">
        <div className="backend-card">
          <h3>Team-Farben</h3>
          <p className="be-hint" style={{ marginTop: 0, marginBottom: 12 }}>
            Leeres Feld = Farbe des aktiven Themes.
          </p>
          <div className="config-team-colors">
            {[
              { label: 'Farbe Team 1', value: '#ff5d6c' },
              { label: 'Farbe Team 2', value: '#4f8af0' },
              { label: 'Farbe Team 3 (leer)', value: '' },
              { label: 'Farbe Team 4 (ungültig)', value: '#zzz' },
            ].map(field => (
              <div key={field.label}>
                <label className="be-label">{field.label}</label>
                <ColorPickerField
                  allowEmpty
                  value={field.value}
                  placeholder="#rrggbb"
                  aria-label={field.label}
                  onChange={() => {}}
                  onError={() => {}}
                  onRemove={() => {}}
                  removeTitle="Farbe entfernen (Farbe des Themes verwenden)"
                />
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Cards & Forms">
        <div className="backend-card">
          <h3>Globale Einstellungen</h3>
          <label className="be-label">Spielname</label>
          <input className="be-input" defaultValue="Allgemeinwissen" readOnly />
          <label className="be-label">Team 1 Name (optional)</label>
          <input className="be-input" defaultValue="Die Unbesiegbaren Adler" readOnly />
          <p className="be-field-hint" role="status">{teamNameLongHint(3)}</p>
          <label className="be-label">Beschreibung</label>
          <textarea className="be-textarea" defaultValue="Ein kurzes Quiz..." readOnly style={{ minHeight: 50 }} />
          <label className="be-label">Spieltyp</label>
          <select className="be-select" defaultValue="simple-quiz">
            <option>simple-quiz</option>
            <option>guessing-game</option>
          </select>
          <label className="be-checkbox-row" style={{ marginTop: 10 }}>
            <input type="checkbox" defaultChecked readOnly />
            Punktesystem aktiviert
          </label>
          <label className="be-checkbox-row">
            <input type="checkbox" readOnly />
            Team-Randomisierung aktiviert
          </label>
          <label className="be-hint">games/allgemeinwissen.json</label>
        </div>
      </Section>

      <Section title="Toggle">
        <label className="be-toggle">
          <input type="checkbox" defaultChecked readOnly />
          <span className="be-toggle-track" />
          <span className="be-toggle-label">Instanz-Modus</span>
        </label>
      </Section>

      <Section title="Buttons">
        <div className="backend-card">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button className="be-icon-btn">+ Hinzufügen</button>
            <button className="be-icon-btn danger">Löschen</button>
            <button className="be-btn-primary">Speichern</button>
            <button className="be-delete-btn">x</button>
            <span className="drag-handle">&#x2807;</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <button className="admin-button primary" style={{ flex: 'none', minWidth: 'auto' }}>Primary</button>
            <button className="admin-button danger" style={{ flex: 'none', minWidth: 'auto' }}>Danger</button>
            <button className="admin-button secondary" style={{ flex: 'none', minWidth: 'auto' }}>Secondary</button>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            <button type="button" className="install-button install-button--admin">
              <span aria-hidden="true" className="install-button-icon">⤓</span>
              <span>Admin installieren</span>
            </button>
          </div>
        </div>
      </Section>

      <Section title="System tab — NAS-Sync-Konflikte">
        <NasSyncConflictsCard
          conflicts={SHOWCASE_NAS_CONFLICTS}
          nasReachable
          onResolve={() => Promise.resolve()}
        />
      </Section>

      <Section title="Spiele tab — empty state (Beispiele erstellen)">
        <div className="backend-card">
          <div className="be-empty" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
            <p style={{ margin: 0 }}>Noch keine Spiele vorhanden.</p>
            <button className="admin-button primary">Beispiele erstellen</button>
            <p style={{ margin: 0, fontSize: 'clamp(0.8rem, 1.6vw, 0.9rem)', opacity: 0.7, maxWidth: 420, textAlign: 'center' }}>
              Legt für jede Spielart ein Beispielspiel mit echten Fragen an – inklusive selbst erzeugter, lizenzfreier Bilder und Musik.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Rules editor (per-game)">
        <div className="backend-card">
          <label className="be-label">Regeln (mit Vorlage — Vorlagen-Buttons ausgeklappt)</label>
          <div className="be-list-row be-task-row">
            <span className="be-aufgabe-badge">Aufgabe</span>
            <input className="be-input" defaultValue="Es muss die Firma anhand des Logos erraten werden." readOnly />
            <span className="be-delete-btn-spacer" aria-hidden="true" />
          </div>
          <div className="be-rules-divider" />
          <div className="be-list-row be-rule-locked">
            <span className="drag-handle be-drag-disabled" aria-hidden="true">⠿</span>
            <div className="be-input be-rule-locked-text">Die Teams raten abwechselnd.</div>
            <span className="be-delete-btn-spacer" aria-hidden="true" />
          </div>
          <div className="be-list-row be-rule-locked">
            <span className="drag-handle be-drag-disabled" aria-hidden="true">⠿</span>
            <div className="be-input be-rule-locked-text">Antwortet ein Team falsch oder nicht, darf das andere Team antworten.</div>
            <span className="be-delete-btn-spacer" aria-hidden="true" />
          </div>
          <div className="be-rules-bottom-row">
            <div className="be-rules-bottom-left">
              <button className="be-icon-btn" type="button" disabled>+ Hinzufügen</button>
              <button type="button" className="be-icon-btn be-presets-toggle is-active">
                <span>Vorlage</span>
                <span className="be-presets-toggle-arrow" aria-hidden="true">▾</span>
              </button>
            </div>
            <div className="be-rules-bottom-center">
              <label className="be-toggle">
                <input type="checkbox" readOnly />
                <span className="be-toggle-track" />
                <span className="be-toggle-label">Fragen zufällig anordnen</span>
              </label>
            </div>
            <div className="be-rules-bottom-right">
              <label className="be-toggle" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="be-toggle-label">Fragen limitieren auf</span>
                <input type="number" className="be-input" style={{ width: 70 }} placeholder="–" readOnly />
              </label>
            </div>
          </div>
          <div className="be-preset-buttons">
            <button type="button" className="be-icon-btn">Gleichzeitig schriftlich</button>
            <button type="button" className="be-icon-btn is-active">Abwechselnd</button>
            <button type="button" className="be-icon-btn">Gleichzeitig (erste richtige gewinnt)</button>
          </div>

          <label className="be-label" style={{ marginTop: 20 }}>Regeln (ohne Vorlage — Vorlagen-Buttons eingeklappt)</label>
          <div className="be-list-row be-task-row">
            <span className="be-aufgabe-badge">Aufgabe</span>
            <input className="be-input" defaultValue="Beschreibe die Aufgabe der Runde." readOnly />
            <span className="be-delete-btn-spacer" aria-hidden="true" />
          </div>
          <div className="be-rules-divider" />
          <div className="be-list-row">
            <span className="drag-handle">⠿</span>
            <input className="be-input" defaultValue="Beide Teams raten gleichzeitig." readOnly />
            <button className="be-delete-btn" type="button">🗑</button>
          </div>
          <div className="be-rules-bottom-row">
            <div className="be-rules-bottom-left">
              <button className="be-icon-btn" type="button">+ Hinzufügen</button>
              <button type="button" className="be-icon-btn be-presets-toggle">
                <span>Vorlage</span>
                <span className="be-presets-toggle-arrow" aria-hidden="true">▾</span>
              </button>
            </div>
            <div className="be-rules-bottom-center">
              <label className="be-toggle">
                <input type="checkbox" readOnly />
                <span className="be-toggle-track" />
                <span className="be-toggle-label">Fragen zufällig anordnen</span>
              </label>
            </div>
            <div className="be-rules-bottom-right">
              <label className="be-toggle" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="be-toggle-label">Fragen limitieren auf</span>
                <input type="number" className="be-input" style={{ width: 70 }} placeholder="–" readOnly />
              </label>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Rules editor (interactive — click presets to verify layout stability)">
        <div className="backend-card">
          <LiveRulesEditorDemo />
        </div>
      </Section>

      <Section title="Rechtschreibprüfung">
        <div className="lektorat-master">
          <div className="lektorat-master-text">
            <span className="lektorat-master-title">Rechtschreibprüfung</span>
            <span className="lektorat-master-sub">Prüft alle Fragen, Antworten und Regeln auf deutsche Rechtschreib- und Grammatikfehler. Standardmäßig deaktiviert.</span>
          </div>
          <label className="be-toggle">
            <input type="checkbox" defaultChecked readOnly />
            <span className="be-toggle-track" />
            <span className="be-toggle-label">Aktiv</span>
          </label>
        </div>
        <div className="lt-server" style={{ marginTop: 12 }}>
          <div className="lt-server-head">
            <span className="lt-server-title">Lokaler LanguageTool-Server</span>
            <span className="lektorat-health lektorat-health--ok">Lokaler Server läuft</span>
            <button type="button" className="be-icon-btn danger">Server stoppen</button>
          </div>
          <span className="lt-server-hint">Lokaler Server = sofortige, unbegrenzte Prüfung (kein Ratenlimit). Der erste Start lädt einmalig ein ~500 MB Docker-Image.</span>
        </div>
        <div className="lt-server" style={{ marginTop: 12 }}>
          <div className="lt-server-head">
            <span className="lt-server-title">Lokaler LanguageTool-Server</span>
            <span className="lektorat-health lektorat-health--muted">Gestoppt</span>
            <button type="button" className="be-btn-primary">Server starten</button>
          </div>
          <span className="lt-server-hint">Lokaler Server = sofortige, unbegrenzte Prüfung (kein Ratenlimit). Der erste Start lädt einmalig ein ~500 MB Docker-Image.</span>
        </div>
        <div className="lt-server" style={{ marginTop: 12 }}>
          <div className="lt-server-head">
            <span className="lt-server-title">Lokaler LanguageTool-Server</span>
            <span className="lektorat-health lektorat-health--info">Image wird geladen…</span>
            <button type="button" className="be-icon-btn danger">Abbrechen</button>
          </div>
          <div className="lt-server-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={62}>
            <div className="lt-server-progress-fill" style={{ width: '62%' }} />
          </div>
          <span className="lt-server-hint">Image wird geladen… (5/8 Layer)</span>
        </div>
        <div className="backend-card" style={{ marginTop: 12 }}>
          <h3>Rechtschreibung &amp; Grammatik</h3>
          <SpellCheckPanel groups={SPELL_DEMO_GROUPS} onApply={() => {}} onAllowWord={() => {}} onIgnore={() => {}} />
        </div>
        <div className="backend-card" style={{ marginTop: 12 }}>
          <h3>Inline-Unterstreichungen (im Editor)</h3>
          <SpellCheckProvider value={SPELL_DEMO_CTX}>
            <label className="be-label">Antwort (Rechtschreibung – rot)</label>
            <SpellField segKey="demoSpelling" className="be-input" value="Die Hauptstdat ist schön" onChange={() => {}} readOnly />
            <label className="be-label" style={{ marginTop: 10 }}>Frage (Grammatik – blau)</label>
            <SpellField segKey="demoGrammar" className="be-input" value="Wem gab er dem Buch?" onChange={() => {}} readOnly />
          </SpellCheckProvider>
          <p className="be-hint" style={{ marginTop: 8 }}>Klick auf ein markiertes Wort öffnet das Korrektur-Popover:</p>
          <div style={{ position: 'relative', height: 170 }}>
            <div className="spell-popover" style={{ position: 'static' }} role="dialog">
              <div className="spell-popover-msg" title="Deutsche Rechtschreibprüfung: unbekanntes Wort – meist ein Eigenname.">Unbekanntes oder möglicherweise falsch geschriebenes Wort.</div>
              <div className="spell-popover-actions">
                <button type="button" className="be-btn-primary spell-popover-fix">„Hauptstadt“</button>
                <button type="button" className="be-icon-btn">Erlauben</button>
                <button type="button" className="be-icon-btn">Ignorieren</button>
                <button type="button" className="be-icon-btn">Schließen</button>
              </div>
              <div className="spell-popover-custom">
                <input className="be-input spell-popover-custom-input" defaultValue="Hauptstdat" aria-label="Eigene Korrektur" readOnly />
                <button type="button" className="be-icon-btn">Übernehmen</button>
              </div>
            </div>
          </div>
        </div>
        <div className="backend-card" style={{ marginTop: 12 }}>
          <h3>Wörterbuch</h3>
          <div className="spell-dict">
            <div className="spell-dict-option">
              <div className="spell-dict-option-text">
                <span className="spell-dict-option-title">Namen nicht prüfen</span>
                <span className="spell-dict-option-sub">Großgeschriebene Wörter ohne nahe Korrektur (Namen, Bands, Orte, Titel) werden nicht als Fehler markiert.</span>
              </div>
              <label className="be-toggle">
                <input type="checkbox" defaultChecked readOnly />
                <span className="be-toggle-track" />
                <span className="be-toggle-label">Aktiv</span>
              </label>
            </div>
            <section className="spell-dict-section">
              <h3 className="spell-dict-section-title">Erlaubte Wörter</h3>
              <p className="spell-dict-section-hint">Wörter, die nie als Rechtschreibfehler markiert werden.</p>
              <div className="spell-dict-add">
                <input className="be-input" placeholder="Wort hinzufügen…" readOnly />
                <button type="button" className="be-btn-primary">Hinzufügen</button>
              </div>
              <ul className="spell-dict-list">
                <li className="spell-dict-row">
                  <span className="spell-dict-word">Inception</span>
                  <span className="spell-dict-row-actions">
                    <button type="button" className="be-icon-btn">Bearbeiten</button>
                    <button type="button" className="be-icon-btn spell-dict-del" title="Entfernen">×</button>
                  </span>
                </li>
              </ul>
            </section>
            <section className="spell-dict-section">
              <h3 className="spell-dict-section-title">Ignorierte Hinweise</h3>
              <p className="spell-dict-section-hint">Einzelne Grammatik-/Stilhinweise, die unterdrückt werden (per Fingerprint).</p>
              <ul className="spell-dict-list">
                <li className="spell-dict-row">
                  <span className="spell-dict-fp">
                    <span className="spell-dict-word">voulez vous</span>
                    <code className="spell-dict-rule" title="Grammatik-/Stilregel von LanguageTool (PRONOMS_PERSONNELS_MINUSCULE): wird ausgelöst, wenn ein bestimmtes sprachliches Muster erkannt wird.">PRONOMS_PERSONNELS_MINUSCULE</code>
                  </span>
                  <span className="spell-dict-row-actions">
                    <button type="button" className="be-icon-btn spell-dict-del" title="Entfernen">×</button>
                  </span>
                </li>
              </ul>
            </section>
          </div>
        </div>
      </Section>

      <Section title="Messages">
        <div className="message success" style={{ marginTop: 0 }}>Erfolgreich gespeichert!</div>
        <div className="message error">Fehler beim Speichern.</div>
      </Section>

      <Section title="Gamemaster QR modal (Antworten tab → QR-Code)">
        <div className="qr-modal-box" style={{ position: 'relative' }}>
          <button className="qr-modal-close" aria-label="Schließen">×</button>
          <h3 className="qr-modal-title">Gamemaster auf anderem Gerät öffnen</h3>
          <p className="qr-modal-hint">
            QR-Code mit dem Handy scannen, um die Gamemaster-Ansicht direkt zu öffnen.
            Das Gerät muss im selben WLAN sein.
          </p>
          <div className="qr-code-frame">
            <QRCodeSVG value="http://192.168.0.42:3000/gamemaster/" size={240} marginSize={2} />
          </div>
          <div className="qr-ip-pills" role="group">
            <button className="qr-ip-pill is-active">en0 — 192.168.0.42</button>
            <button className="qr-ip-pill">en1 — 10.0.0.7</button>
          </div>
          <div className="qr-modal-url-row">
            <code className="qr-modal-url">http://192.168.0.42:3000/gamemaster/</code>
            <button className="answers-tab-fullscreen qr-modal-copy">Kopieren</button>
          </div>
        </div>
      </Section>

      <Section title="YouTube-Suche (DAM → YouTube → „Suchen“-Tab)">
        <div className="yt-modal-tabs" style={{ maxWidth: 320, marginBottom: 12 }}>
          <button type="button" className="yt-modal-tab is-active">🔍 Suchen</button>
          <button type="button" className="yt-modal-tab">🔗 URL</button>
        </div>
        <div className="replace-candidate-grid yt-candidate-grid">
          {[
            { title: 'Never Gonna Give You Up — Official Video', channel: 'Rick Astley', dur: '3:33', views: '1,6 Mrd', sel: true, bg: 'linear-gradient(135deg, #8b5cf6, #ec4899)' },
            { title: 'Bohemian Rhapsody (Live Aid 1985)', channel: 'Queen Official', dur: '5:59', views: '412 Mio', sel: false, bg: 'linear-gradient(135deg, #f59e0b, #ef4444)' },
            { title: 'A very long video title that should clamp to two lines in the card layout', channel: 'Some Channel', dur: '12:04', views: '12 Tsd', sel: false, bg: 'linear-gradient(135deg, #06b6d4, #3b82f6)' },
          ].map((v, i) => (
            <button key={i} type="button" className={`yt-candidate${v.sel ? ' is-selected' : ''}`}>
              <span className="yt-candidate-thumb">
                <span style={{ position: 'absolute', inset: 0, background: v.bg }} />
                <span className="yt-candidate-views">{v.views}</span>
                <span className="yt-candidate-duration">{v.dur}</span>
              </span>
              <span className="yt-candidate-title">{v.title}</span>
              <span className="yt-candidate-channel">{v.channel}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="YouTube im Asset-Picker (Audio/Video-Feld → ▶ YouTube)">
        <div style={{ display: 'flex', flexDirection: 'column', maxWidth: 720 }}>
          <div className="picker-mode-toggle" style={{ marginBottom: 8 }}>
            <button type="button" className="be-icon-btn">DAM</button>
            <button type="button" className="be-icon-btn asset-select-toggle-active">▶ YouTube</button>
          </div>
          <form className="picker-yt-url" onSubmit={e => e.preventDefault()}>
            <label htmlFor="showcase-yt-url">URL einfügen:</label>
            <input id="showcase-yt-url" type="url" className="replace-search-input" defaultValue="youtu.be/kein-video" />
            <button type="submit" className="be-btn-secondary">Vorschau</button>
            <span className="picker-yt-url-error">Keine gültige YouTube-URL</span>
          </form>
          {/* Static placeholder instead of the real iframe, so the showcase makes no network calls. */}
          <div className="replace-compare replace-compare--single yt-preview">
            <div className="replace-compare-pane">
              <div className="yt-preview-head">
                <div className="replace-compare-label">Vorschau</div>
                <button type="button" className="be-icon-btn yt-preview-close" aria-label="Vorschau schließen">✕</button>
              </div>
              <div className="yt-preview-frame">
                <div className="yt-preview-placeholder" style={{ background: 'linear-gradient(135deg, #8b5cf6, #ec4899)' }} />
              </div>
              <div className="replace-compare-meta yt-preview-meta">
                <span className="yt-preview-title">Never Gonna Give You Up — Official Video</span>
                <span>Rick Astley · 3:33</span>
                <a href="#" onClick={e => e.preventDefault()}>Auf YouTube öffnen ↗</a>
              </div>
            </div>
          </div>
          <div className="replace-error">Download abgebrochen</div>
          <div className="picker-footer">
            <button type="button" className="be-btn-primary">✓ Herunterladen</button>
          </div>
        </div>
      </Section>

      <Section title="Progress overlays">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'flex-start' }}>
          {/* One job — the row opens expanded, no group header */}
          <div className="upload-progress-box progress-group">
            <div className="progress-group-rows">
              <div className="progress-row">
                <div className="progress-row-head">
                  <button type="button" className="progress-row-toggle">
                    <span className="progress-row-chevron">▾</span>
                    <span className="progress-row-label">YouTube: Interstellar — Main Theme</span>
                    <span className="progress-row-detail">42 %</span>
                  </button>
                  <button type="button" className="upload-progress-minimize-btn">▬</button>
                  <button type="button" className="progress-row-cancel">✕</button>
                </div>
                <div className="upload-progress-track progress-row-track">
                  <div className="upload-progress-fill" style={{ width: '42%' }} />
                </div>
                <div className="progress-row-detail-block">
                  <div className="upload-progress-phase">Audio wird von YouTube heruntergeladen…</div>
                </div>
              </div>
            </div>
          </div>

          {/* Three jobs — grouped, one row expanded, one failed */}
          <div className="upload-progress-box progress-group">
            <div className="progress-group-header">
              <div className="progress-group-header-row">
                <span className="progress-group-title">Aktivität · 3</span>
                <span className="progress-group-summary">2 aktiv · 58 %</span>
                <button type="button" className="upload-progress-minimize-btn">▬</button>
              </div>
              <div className="upload-progress-track">
                <div className="upload-progress-fill" style={{ width: '58%' }} />
              </div>
            </div>
            <div className="progress-group-rows">
              <div className="progress-row">
                <div className="progress-row-head">
                  <button type="button" className="progress-row-toggle">
                    <span className="progress-row-chevron">▸</span>
                    <span className="progress-row-label">Upload: soundtrack-collection-2024.mp3</span>
                    <span className="progress-row-detail">3 / 12</span>
                  </button>
                  <button type="button" className="progress-row-cancel">✕</button>
                </div>
                <div className="upload-progress-track progress-row-track">
                  <div className="upload-progress-fill" style={{ width: '25%' }} />
                </div>
              </div>
              <div className="progress-row">
                <div className="progress-row-head">
                  <button type="button" className="progress-row-toggle">
                    <span className="progress-row-chevron">▾</span>
                    <span className="progress-row-label">YouTube Playlist: Best of 80s</span>
                    <span className="progress-row-detail">4 / 12</span>
                  </button>
                  <button type="button" className="progress-row-cancel">✕</button>
                </div>
                <div className="upload-progress-track progress-row-track">
                  <div className="upload-progress-fill upload-progress-processing" style={{ width: '33%' }} />
                </div>
                <div className="progress-row-detail-block">
                  <div className="progress-track-list">
                    {[
                      { n: '5', name: 'Take On Me — a-ha', w: '78%', cls: '' },
                      { n: '6', name: 'Africa — Toto', w: '40%', cls: '' },
                      { n: '~', name: 'Sweet Dreams — Eurythmics', w: '100%', cls: ' upload-progress-processing' },
                    ].map((t, i) => (
                      <div key={i} className="progress-track-row">
                        <div className="progress-track-index">{t.n}</div>
                        <div className="progress-track-body">
                          <div className="progress-track-name">{t.name}</div>
                          <div className="upload-progress-track progress-track-bar">
                            <div className={`upload-progress-fill${t.cls}`} style={{ width: t.w }} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <div className="progress-row">
                <div className="progress-row-head">
                  <button type="button" className="progress-row-toggle">
                    <span className="progress-row-chevron">▾</span>
                    <span className="progress-row-label">YouTube: Ein privates Video</span>
                    <span className="progress-row-detail">✕</span>
                  </button>
                  <button type="button" className="progress-row-cancel">✕</button>
                </div>
                <div className="upload-progress-track progress-row-track">
                  <div className="upload-progress-fill upload-progress-error" style={{ width: '100%' }} />
                </div>
                <div className="progress-row-detail-block">
                  <div className="progress-row-note progress-row-note--error">Video ist privat oder wurde entfernt</div>
                </div>
              </div>
            </div>
          </div>

          {/* Eight jobs — the row list scrolls instead of growing the panel */}
          <div className="upload-progress-box progress-group">
            <div className="progress-group-header">
              <div className="progress-group-header-row">
                <span className="progress-group-title">Aktivität · 8</span>
                <span className="progress-group-summary">7 aktiv · 46 %</span>
                <button type="button" className="upload-progress-minimize-btn">▬</button>
              </div>
              <div className="upload-progress-track">
                <div className="upload-progress-fill" style={{ width: '46%' }} />
              </div>
            </div>
            <div className="progress-group-rows">
              {[
                { name: 'Arrival — On the Nature of Daylight', d: '✓', w: '100%', cls: ' upload-progress-done' },
                { name: 'Interstellar — Main Theme', d: '42 %', w: '42%', cls: '' },
                { name: 'Dune — Paul’s Dream', d: '71 %', w: '71%', cls: '' },
                { name: 'Blade Runner 2049 — Sea Wall', d: '', w: '100%', cls: ' upload-progress-resolving' },
                { name: 'Inception — Time', d: '18 %', w: '18%', cls: '' },
                { name: 'The Grand Budapest Hotel — Mr. Moustafa', d: '55 %', w: '55%', cls: '' },
                { name: 'Gladiator — Now We Are Free', d: '', w: '100%', cls: ' upload-progress-processing' },
                { name: 'Amélie — Comptine d’un autre été', d: '9 %', w: '9%', cls: '' },
              ].map((r, i) => (
                <div key={i} className="progress-row">
                  <div className="progress-row-head">
                    <button type="button" className="progress-row-toggle">
                      <span className="progress-row-chevron">▸</span>
                      <span className="progress-row-label">YouTube: {r.name}</span>
                      <span className="progress-row-detail">{r.d}</span>
                    </button>
                    <button type="button" className="progress-row-cancel">✕</button>
                  </div>
                  <div className="upload-progress-track progress-row-track">
                    <div className={`upload-progress-fill${r.cls}`} style={{ width: r.w }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Whole group collapsed */}
          <div className="upload-progress-minimized" style={{ pointerEvents: 'none' }}>
            <div className="upload-progress-minimized-row">
              <span className="upload-progress-minimized-label">Aktivität</span>
              <span className="upload-progress-minimized-detail">3 aktiv · 58 %</span>
            </div>
            <div className="upload-progress-track">
              <div className="upload-progress-fill" style={{ width: '58%' }} />
            </div>
          </div>
          <div className="upload-progress-minimized" style={{ pointerEvents: 'none' }}>
            <div className="upload-progress-minimized-row">
              <span className="upload-progress-minimized-label">Aktivität</span>
              <span className="upload-progress-minimized-detail">✓ 4 fertig</span>
            </div>
            <div className="upload-progress-track">
              <div className="upload-progress-fill upload-progress-done" style={{ width: '100%' }} />
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12, color: 'rgba(var(--text-rgb), max(0.55, var(--text-fade-floor, 0)))' }}>Minimize button:</span>
            <button type="button" className="upload-progress-minimize-btn">▬</button>
          </div>
        </div>
      </Section>

      <Section title="States">
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <div className="be-loading" style={{ padding: 12 }}>Lade Daten...</div>
          <div className="be-empty" style={{ padding: 12 }}>Keine Eintraege vorhanden</div>
        </div>
      </Section>

      <Section title="Text Hierarchy">
        <div className="backend-card">
          <h3>Card Title</h3>
          <label className="be-label">Label</label>
          <span className="be-hint">Hint text — monospace path</span>
          <p style={{ color: 'rgba(var(--text-rgb), 0.87)', fontSize: 14, marginTop: 8 }}>Body text — 87% opacity</p>
          <p style={{ color: 'rgba(var(--text-rgb), max(0.55, var(--text-fade-floor, 0)))', fontSize: 14 }}>Secondary — 55% opacity</p>
          <p style={{ color: 'rgba(var(--text-rgb), max(0.35, var(--text-fade-floor, 0)))', fontSize: 14 }}>Tertiary — 35% opacity</p>
        </div>
      </Section>

      <Section title="Navigation">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 200, background: 'var(--admin-sidebar-bg)', borderRadius: 6, padding: '8px 0' }}>
          <button className="admin-nav-item active" style={{ width: '100%' }}>
            <span className="admin-nav-icon"><NavIcon name="config" /></span>
            <span>Config</span>
          </button>
          <button className="admin-nav-item" style={{ width: '100%' }}>
            <span className="admin-nav-icon"><NavIcon name="gameshows" /></span>
            <span>Gameshows</span>
          </button>
          <button className="admin-nav-item" style={{ width: '100%' }}>
            <span className="admin-nav-icon"><NavIcon name="games" /></span>
            <span>Spiele</span>
          </button>
          <button className="admin-nav-item" style={{ width: '100%' }}>
            <span className="admin-nav-icon"><NavIcon name="assets" /></span>
            <span>Assets</span>
          </button>
        </div>
      </Section>

      <Section title="Assets / Folders">
        <div className="backend-card" style={{ padding: 8 }}>
          <div className="asset-folder" style={{ marginBottom: 6 }}>
            <div className="asset-folder-header">
              <span className="asset-folder-chevron open">▶</span>
              <span className="asset-folder-name">Themes</span>
              <span className="asset-folder-count" style={{ flex: 1 }}>3 Ordner</span>
            </div>
          </div>
          <div className="asset-folder">
            <div className="asset-folder-header asset-folder-header--selected">
              <span className="asset-folder-chevron">▶</span>
              <span className="asset-folder-name">Retro</span>
              <span className="asset-folder-count" style={{ flex: 1 }}>12 Dateien · ausgewählt</span>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Video Reference Badges">
        <div className="backend-card" style={{ padding: 8 }}>
          <div className="asset-file-item" style={{ marginBottom: 6 }}>
            <span className="asset-file-icon">🎬</span>
            <span className="asset-file-name">Matrix.mp4</span>
            <span className="asset-ref-badge asset-ref-badge--online" title="Referenz → /Volumes/NAS/Movies/Matrix.mp4">🔗 Ref</span>
          </div>
          <div className="asset-file-item asset-file-item--offline">
            <span className="asset-file-icon">🎬</span>
            <span className="asset-file-name">Inception.mkv</span>
            <span className="asset-ref-badge asset-ref-badge--offline" title="Quelle nicht erreichbar">⚠ Offline</span>
          </div>
        </div>
      </Section>

      <Section title="Video-Guess Lock">
        <div className="backend-card">
          <div style={{ marginBottom: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="be-icon-btn"
              style={{ background: 'rgba(251, 146, 60, 0.2)', border: '1px solid rgba(251, 146, 60, 0.55)', color: 'var(--warning, #fb923c)', fontWeight: 600 }}
            >
              🔒 Gesperrt
            </button>
            <span style={{ fontSize: 11, color: 'var(--warning, rgba(251, 146, 60, 0.9))' }}>Cache wird bei Saves nicht mehr verworfen.</span>
          </div>
          <div style={{ padding: '10px 12px', background: 'rgba(251, 146, 60, 0.12)', borderLeft: '4px solid rgba(251, 146, 60, 0.85)', borderRadius: 4, fontSize: 13 }}>
            Diese Instanz ist gesperrt. Entsperren, um zu bearbeiten.
          </div>
          <div style={{ marginTop: 8 }}>
            <button className="be-icon-btn">🔓 Sperren</button>
          </div>
        </div>
      </Section>

      <Section title="Storage / Info">
        <div className="storage-viewer" style={{ maxHeight: 'none' }}>
          <div className="storage-item">
            <span className="storage-item-key">team1</span>
            <span className="storage-item-value">["Anna","Ben"]</span>
          </div>
          <div className="storage-item">
            <span className="storage-item-key">team1Points</span>
            <span className="storage-item-value">12</span>
          </div>
        </div>
      </Section>

      <Section title="Progress Bar">
        <div className="backend-card">
          <div className="upload-progress-track" style={{ height: 6, background: 'rgba(var(--glass-rgb), 0.1)', borderRadius: 3, overflow: 'hidden' }}>
            <div className="upload-progress-fill" style={{ height: '100%', width: '65%', background: 'var(--admin-accent)', borderRadius: 3 }} />
          </div>
        </div>
      </Section>

      <Section title="Aktive Prozesse (unified job list)">
        <div className="backend-card">
          <h3>Aktive Prozesse</h3>
          <JobRowShowcase />
        </div>
      </Section>

      <Section title="Confirm Dialog (replaces native window.confirm)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="confirm-modal-box" style={{ position: 'relative', margin: 0, animation: 'none' }}>
            <h3 className="confirm-modal-title">Frage löschen?</h3>
            <div className="confirm-modal-actions">
              <button className="be-icon-btn">Abbrechen</button>
              <button className="be-icon-btn confirm-modal-confirm-danger">Löschen</button>
            </div>
          </div>
          <div className="confirm-modal-box" style={{ position: 'relative', margin: 0, animation: 'none' }}>
            <h3 className="confirm-modal-title">⚠️ Wirklich ALLE LocalStorage-Daten löschen?</h3>
            <p className="confirm-modal-description">Dieser Vorgang kann nicht rückgängig gemacht werden!</p>
            <div className="confirm-modal-actions">
              <button className="be-icon-btn">Abbrechen</button>
              <button className="be-icon-btn confirm-modal-confirm-danger">Löschen</button>
            </div>
          </div>
          <div className="confirm-modal-box" style={{ position: 'relative', margin: 0, animation: 'none' }}>
            <h3 className="confirm-modal-title">Regel entfernen?</h3>
            <div className="confirm-modal-actions">
              <button className="be-icon-btn">Abbrechen</button>
              <button className="be-icon-btn folder-prompt-confirm">Entfernen</button>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Planung — Overlap-Badges (abgeleitet aus Gameshow-Zugehörigkeit)">
        <div className="backend-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span className="overlap-badge overlap-fresh" title="Noch nie in einer früheren Gameshow gespielt">Neu</span>
          <span className="overlap-badge overlap-none" title="Früher gespielt, aber mit anderen Spielern">Ungespielt</span>
          <span className="overlap-badge overlap-planned" title="In einer folgenden Gameshow mit gemeinsamen Spielern eingeplant">Eingeplant</span>
          <span className="overlap-badge overlap-partial" title="Manche der aktuellen Spieler kennen das Spiel schon">Teilweise</span>
          <span className="overlap-badge overlap-full" title="Alle aktuellen Spieler kennen das Spiel bereits">Gespielt</span>
        </div>
        <div className="backend-card" style={{ marginTop: 8 }}>
          <div className="planning-row">
            <div className="planning-row-main">
              <span className="overlap-badge overlap-planned">Eingeplant</span>
              <span className="planning-title">Musik der 90er</span>
              <span className="planning-instance">v1</span>
              <button className="be-icon-btn planning-add-btn">+</button>
            </div>
            <div className="planning-sessions">
              <span className="planning-session planned">
                <span className="planning-session-label">Eingeplant · Pub Quiz Juni</span>: <span className="session-player matched">Ju</span>
              </span>
            </div>
          </div>
        </div>
      </Section>

      <Section title="Instanz: „Bereits gespielt von“ (im Spiel-Editor, schreibgeschützt)">
        <div className="backend-card">
          <div className="instance-usage">
            <div className="instance-usage-row">
              <span className="instance-usage-label">Bereits gespielt</span>
              <span className="instance-usage-show">Gameshow 3: Anita, Konsti, Lisa, Thomas</span>
            </div>
            <div className="instance-usage-row">
              <span className="instance-usage-label planned">Eingeplant</span>
              <span className="instance-usage-show planned">Vivid Gameshow 1: Steffi, Denise</span>
            </div>
          </div>
        </div>
      </Section>

      {/* Game-editor image lightbox header: the file name renames on click.
          See specs/dam-image-replace.md "Ersetzen aus dem Frage-Editor". */}
      <Section title="Bild-Lightbox im Spiel-Editor: Dateiname umbenennen">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {(['idle', 'editing', 'error'] as const).map(state => (
            <div key={state} className="image-lightbox" style={{ position: 'static', maxWidth: '100%', width: 'auto' }}>
              <div className="image-lightbox-header">
                <span className="image-lightbox-name image-lightbox-name--media">
                  <span className="image-lightbox-icon">🖼</span>
                  {state === 'idle'
                    ? <span className="image-lightbox-filename"><span className="asset-file-name-text" role="button" tabIndex={0}>711cUTN0+gL._AC_UF894,1000_QL80_.jpg</span></span>
                    : <input className="be-input asset-folder-rename-input" defaultValue={state === 'error' ? 'Kim Possible' : 'Monopoly Man'} aria-label="Dateiname" aria-invalid={state === 'error' || undefined} />}
                </span>
                {state === 'error' && <span className="image-lightbox-rename-error" role="alert" title='Der Name "Kim Possible.jpg" ist bereits vergeben'>Der Name "Kim Possible.jpg" ist bereits vergeben</span>}
                <span className="image-lightbox-dims">673 × 1000px</span>
                <button className="be-icon-btn" style={{ fontSize: 'var(--admin-sz-11, 11px)' }}>↻ Ersetzen</button>
                <button className="be-icon-btn" aria-label="Schließen">✕</button>
              </div>
            </div>
          ))}
        </div>
      </Section>

      {/* Gameshow player combobox: registry players as chips, an unknown id in
          red, and "neu anlegen" with its first/last-name form. See specs/players.md. */}
      <Section title="Spieler-Auswahl (Gameshow)">
        <div className="gs-roster-group" style={{ minWidth: 0 }}>
          <label className="gs-players-label">Spieler</label>
          <div className="players-combobox-wrap">
            <div className="players-combobox">
              {['Michael „Michi“ Huber', 'Michaela „Michi“ Pichler', 'Anna Müller'].map(name => (
                <span key={name} className="player-tag">
                  <button type="button" className="player-tag-name">{name}</button>
                  <button type="button" className="player-tag-remove">×</button>
                </span>
              ))}
              <span className="player-tag unknown">
                <button type="button" className="player-tag-name">raphi-w (unbekannt)</button>
                <button type="button" className="player-tag-remove">×</button>
              </span>
              <div className="players-input-wrap" style={{ position: 'relative' }}>
                <input className="players-combobox-input" defaultValue="Jo" readOnly />
                <div className="players-combobox-dropdown" style={{ position: 'static', marginTop: 4 }}>
                  <button type="button" className="players-combobox-item highlighted">Johanna Berger</button>
                  <button type="button" className="players-combobox-item">Johannes „Jo“ Kaiser</button>
                  <button type="button" className="players-combobox-item">Jo Wagner<span className="players-combobox-binned"> · aus dem Papierkorb</span></button>
                  <button type="button" className="players-combobox-item players-combobox-create">+ „Jo“ neu anlegen</button>
                </div>
              </div>
            </div>
            <form className="player-create-form" onSubmit={e => e.preventDefault()}>
              <input className="be-input" placeholder="Vorname" defaultValue="Jo" readOnly />
              <input className="be-input" placeholder="Nachname" readOnly />
              <input className="be-input" placeholder="Spitzname (Jo)" readOnly />
              <button type="submit" className="admin-button">Anlegen</button>
              <button type="button" className="admin-button secondary">Abbrechen</button>
              <p className="be-field-hint be-field-error" role="alert">Vorname oder Spitzname angeben.</p>
            </form>
          </div>
        </div>
      </Section>

      {/* Gameshow game picker: each entry selects the game, its ↗ opens it in the
          editor on the instance the row would use. See specs/admin-gameshows-tab.md. */}
      <Section title="Spiel-Auswahl (Gameshow)">
        <div className="game-combobox" style={{ maxWidth: 360 }}>
          <input className="be-input" defaultValue="Allg" readOnly />
          <div className="game-combobox-dropdown" style={{ position: 'static', marginTop: 4 }}>
            {[
              { title: 'Allgemeinwissen', file: 'allgemeinwissen', inst: 'v1', cls: 'selected' },
              { title: 'Allgemeinwissen Kinder', file: 'allgemeinwissen-kinder', inst: 'v2', cls: 'highlighted' },
              { title: 'Allgemeinbildung Bilder', file: 'allgemeinbildung-bilder', inst: '', cls: '' },
            ].map(g => (
              <div key={g.file} className={`game-combobox-row ${g.cls}`}>
                <button type="button" className="game-combobox-item">
                  <span className="game-combobox-title">{g.title}</span>
                  <span className="game-combobox-file">{g.file}</span>
                </button>
                <a className="game-combobox-open" href="#" onClick={e => e.preventDefault()} title={`„${g.title}${g.inst ? ` (${g.inst})` : ''}“ im Editor öffnen`}>↗</a>
              </div>
            ))}
          </div>
        </div>
      </Section>

      {/* The Spieler tab: whole names, read-only; editing happens in the popup below. */}
      <Section title="Spieler-Tab (Registry)">
        <div className="backend-card" style={{ margin: 0 }}>
          <div className="players-table-toolbar">
            <h3>6 Spieler</h3>
            <div className="players-table-actions">
              <input className="be-input players-table-search" type="search" placeholder="Suchen…" readOnly />
              <button type="button" className="admin-button">+ Spieler</button>
            </div>
          </div>
          <ul className="players-list" aria-label="Spieler">
            {([['Alexander', 'Kaufmann', 'Alex', 1], ['Anna', 'Müller', null, 2], ['Michael', 'Huber', 'Michi', 5], ['Karin', 'Kainhofer-Rohrmoser', null, 0]] as const).map(([first, last, nick, count]) => (
              <li className="players-list-row" key={`${first} ${last}`}>
                <button type="button" className="players-list-name">
                  {first}{nick && <span className="players-list-nick"> „{nick}“</span>} {last}
                </button>
                <span className="players-list-count">{count}</span>
                <button type="button" className="be-icon-btn danger" aria-label="Löschen">✕</button>
              </li>
            ))}
            {/* Disabled: dimmed, no longer suggested. */}
            <li className="players-list-row is-disabled">
              <button type="button" className="players-list-name">
                Johanna Berger<span className="players-list-missing">Deaktiviert</span>
              </button>
              <span className="players-list-count">3</span>
              <button type="button" className="be-icon-btn danger" aria-label="Löschen">✕</button>
            </li>
            {/* Added during the show: only the nickname until someone completes it. */}
            <li className="players-list-row">
              <button type="button" className="players-list-name">
                Maus<span className="players-list-missing">Name fehlt</span>
              </button>
              <span className="players-list-count">1</span>
              <button type="button" className="be-icon-btn danger" aria-label="Löschen">✕</button>
            </li>
          </ul>
        </div>
      </Section>

      {/* The player lightbox: names (editable) + statistics, opened by any player
          name in the admin, over the open tab. See specs/players.md. */}
      <Section title="Spieler-Lightbox (Name + Statistik)">
        <div className="player-lightbox" role="dialog" aria-label="Spieler" style={{ animation: 'none', maxHeight: 'none' }}>
          <div className="player-lightbox-header">
            <h2 className="player-lightbox-name">Julia „Ju“ Brandner</h2>
            <button type="button" className="be-icon-btn" aria-label="Schließen">✕</button>
          </div>
          <form className="player-lightbox-names" onSubmit={e => e.preventDefault()}>
            <label className="player-edit-field">
              <span className="be-label">Vorname</span>
              <input className="be-input" defaultValue="Julia" readOnly />
            </label>
            <label className="player-edit-field">
              <span className="be-label">Nachname</span>
              <input className="be-input" defaultValue="Brandner" readOnly />
            </label>
            <label className="player-edit-field">
              <span className="be-label">Spitzname</span>
              <input className="be-input" defaultValue="Ju" placeholder="Julia" readOnly />
            </label>
            <div className="player-lightbox-actions">
              <label className="be-toggle player-lightbox-active">
                <input type="checkbox" checked={false} readOnly />
                <span className="be-toggle-track" />
                <span className="be-toggle-label">Aktiv</span>
              </label>
              <button type="button" className="be-icon-btn danger">Löschen</button>
            </div>
            <p className="be-field-hint player-lightbox-disabled-hint">
              Deaktiviert: bleibt in seinen Gameshows, wird aber nicht mehr vorgeschlagen – nur, wenn ein Name vollständig eingetippt wird.
            </p>
          </form>
          <p className="be-field-hint be-field-error" role="alert">„Anna Müller“ gibt es schon.</p>
          <h3 className="player-lightbox-section">Statistik</h3>
          <div className="player-stats">
            <p className="player-stats-summary">4 gespielte Spiele in 3 verschiedenen Spielen · 2 Gameshows · 1 eingeplant</p>
            <div className="player-stats-breakdown">
              <button type="button" className="player-stats-type-row is-active">
                <span className="player-stats-type-label">Klassisches Quiz</span>
                <span className="player-stats-type-bar"><span className="player-stats-type-fill" style={{ width: '100%' }} /></span>
                <span className="player-stats-type-count">2</span>
              </button>
              <button type="button" className="player-stats-type-row">
                <span className="player-stats-type-label">Musikraten</span>
                <span className="player-stats-type-bar"><span className="player-stats-type-fill" style={{ width: '50%' }} /></span>
                <span className="player-stats-type-count">1</span>
              </button>
              <button type="button" className="player-stats-type-row">
                <span className="player-stats-type-label">Bandle</span>
                <span className="player-stats-type-bar"><span className="player-stats-type-fill" style={{ width: '50%' }} /></span>
                <span className="player-stats-type-count">1</span>
              </button>
            </div>
            <div className="player-stats-groups">
              <div className="player-stats-group">
                <div className="player-stats-group-header">
                  <button type="button" className="player-stats-group-toggle"><span className="player-stats-group-chevron open" aria-hidden="true">▶</span></button>
                  <button type="button" className="player-stats-group-title is-link">Pub Quiz Mai</button>
                  <span className="player-stats-group-count">2</span>
                </div>
                <div className="player-stats-list">
                  <div className="player-stats-entry">
                    <button type="button" className="player-stats-entry-main is-link">
                      <span className="planning-title">Allgemeinwissen</span>
                      <span className="planning-instance">v2</span>
                      <span className="player-stats-entry-type">Klassisches Quiz</span>
                    </button>
                  </div>
                  <div className="player-stats-entry">
                    <button type="button" className="player-stats-entry-main is-link">
                      <span className="planning-title">Musik der 90er</span>
                      <span className="planning-instance">v1</span>
                      <span className="player-stats-entry-type">Musikraten</span>
                    </button>
                  </div>
                </div>
              </div>
              <div className="player-stats-group is-planned">
                <div className="player-stats-group-header">
                  <button type="button" className="player-stats-group-toggle"><span className="player-stats-group-chevron" aria-hidden="true">▶</span></button>
                  <button type="button" className="player-stats-group-title is-link">Pub Quiz Juni</button>
                  <span className="overlap-badge overlap-planned">Eingeplant</span>
                  <span className="player-stats-group-count">1</span>
                </div>
                {/* collapsed — list hidden */}
              </div>
            </div>
          </div>
        </div>
        <div className="player-lightbox" style={{ animation: 'none', marginTop: 16 }}>
          <div className="player-lightbox-header">
            <h2 className="player-lightbox-name">Neuer Spieler</h2>
            <button type="button" className="be-icon-btn" aria-label="Schließen">✕</button>
          </div>
          <h3 className="player-lightbox-section">Statistik</h3>
          <div className="player-stats">
            <p className="player-stats-empty">Noch keine Gameshow mit Neuer Spieler.</p>
          </div>
        </div>
      </Section>

      <Section title="Spieler hinzufügen (Popup)">
        <form className="folder-prompt-box player-edit-dialog" style={{ animation: 'none' }} onSubmit={e => e.preventDefault()}>
          <h3 className="folder-prompt-title">Spieler hinzufügen</h3>
          <label className="player-edit-field">
            <span className="be-label">Vorname</span>
            <input className="be-input" defaultValue="Constanze" readOnly />
          </label>
          <label className="player-edit-field">
            <span className="be-label">Nachname</span>
            <input className="be-input" readOnly />
          </label>
          <label className="player-edit-field">
            <span className="be-label">Spitzname</span>
            <input className="be-input" defaultValue="Conzi" placeholder="Constanze" readOnly />
          </label>
          <p className="be-field-hint be-field-error" role="alert">Vorname oder Spitzname angeben.</p>
          <div className="folder-prompt-actions">
            <button type="button" className="be-icon-btn">Abbrechen</button>
            <button type="submit" className="be-icon-btn folder-prompt-confirm">Hinzufügen</button>
          </div>
        </form>
      </Section>


      <Section title="Delete Confirmation">
        <div className="modal-box delete-confirm-box" style={{ position: 'relative', margin: 0 }}>
          <h3 className="delete-confirm-title">Löschen bestätigen</h3>
          <p className="delete-confirm-subtitle">
            Folgende Elemente werden gelöscht <span className="delete-confirm-total">(47 Dateien · 1.2 GB)</span>:
          </p>
          <ul className="delete-confirm-list">
            <li className="delete-confirm-item delete-confirm-folder">
              <div className="delete-confirm-item-row">
                <span className="delete-confirm-icon" aria-hidden>📁</span>
                <span className="delete-confirm-name">Linkin Park/</span>
                <span className="delete-confirm-meta">42 Dateien · 3 Unterordner · 1.1 GB</span>
              </div>
              <div className="delete-confirm-sample">→ in-the-end.mp3, numb.mp3, crawling.mp3, … (+39)</div>
            </li>
            <li className="delete-confirm-item delete-confirm-file">
              <div className="delete-confirm-item-row">
                <span className="delete-confirm-icon" aria-hidden>🎵</span>
                <span className="delete-confirm-name">bohemian-rhapsody.mp3</span>
                <span className="delete-confirm-meta">6.4 MB</span>
              </div>
              <div className="delete-confirm-usage">⚠ Wird in 2 Spielen verwendet</div>
            </li>
            <li className="delete-confirm-item delete-confirm-file">
              <div className="delete-confirm-item-row">
                <span className="delete-confirm-icon" aria-hidden>🖼</span>
                <span className="delete-confirm-name">cover.jpg</span>
                <span className="delete-confirm-meta">180 kB</span>
              </div>
            </li>
          </ul>
          <div className="delete-confirm-note delete-confirm-note-muted">
            ℹ Dateien innerhalb von Ordnern werden nicht auf Spiel-Verwendung geprüft.
          </div>
          <label className="delete-confirm-ack">
            <input type="checkbox" readOnly />
            <span>Ich weiß, dass die betroffenen Spiele dadurch kaputtgehen können.</span>
          </label>
          <div className="delete-confirm-actions">
            <button className="be-icon-btn">Abbrechen</button>
            <button className="be-icon-btn delete-confirm-submit" disabled>Löschen</button>
          </div>
        </div>
      </Section>

      <Section title="Toast with Undo Action">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
          <div className="be-toast be-toast-success" style={{ position: 'static', animation: 'none' }}>
            <span className="be-toast-text">🗑️ &bdquo;3 Dateien + 1 Ordner&ldquo; gelöscht</span>
            <button className="be-toast-action">Rückgängig</button>
          </div>
          <div className="be-toast be-toast-error" style={{ position: 'static', animation: 'none' }}>
            <span className="be-toast-text">❌ 1 Fehler: file.mp3: File not found</span>
            <button className="be-toast-action">Rückgängig</button>
          </div>
        </div>
      </Section>

      <Section title="Conflict Banner (Cross-Tab Live Sync)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <ConflictBanner what="Dieses Spiel" onReload={() => {}} onDismiss={() => {}} />
          <ConflictBanner what="Die Konfiguration" onReload={() => {}} onDismiss={() => {}} />
        </div>
      </Section>

      <Section title="Speicher-Status (Admin-Shell)">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-end' }}>
          <SaveStatusToast variant="saving" text="Speichern…" />
          <SaveStatusToast variant="saved" text="✅ Gespeichert!" />
          <SaveStatusToast
            variant="offline"
            text="Offline – Änderungen werden gespeichert, sobald die Verbindung zurück ist"
          />
          <SaveStatusToast
            variant="retrying"
            text="Speichern fehlgeschlagen – erneuter Versuch in 4 s"
            action={{ label: 'Jetzt versuchen', onClick: () => {} }}
          />
          <SaveStatusToast
            variant="error"
            text="❌ Speichern fehlgeschlagen: invalid-config"
            action={{ label: 'Erneut versuchen', onClick: () => {} }}
          />
        </div>
      </Section>

      <Section title="Replace Image — AI Upscale Tab">
        <div className="replace-modal" style={{ position: 'relative', margin: 0, width: '100%', maxWidth: '100%' }}>
          <div className="replace-modal-header">
            <span className="replace-modal-title">Bild ersetzen</span>
            <span className="replace-modal-subtitle">matthew-mercer.jpg · 480 × 360px · 42 KB</span>
            <button className="be-icon-btn" aria-label="Schließen">✕</button>
          </div>
          <div className="replace-modal-tabs" role="tablist">
            <button role="tab" className="replace-modal-tab">Suchen</button>
            <button role="tab" className="replace-modal-tab">URL einfügen</button>
            <button role="tab" className="replace-modal-tab">Datei / Einfügen</button>
            <button role="tab" aria-selected className="replace-modal-tab is-active">AI hochskalieren</button>
          </div>
          <div className="replace-modal-body">
            <div className="replace-ai">
              <div className="replace-warning">
                Text und Logos können durch AI-Upscaling verschlechtert werden. Vorschau prüfen.
              </div>
              <div className="replace-ai-controls">
                <label className="replace-ai-field">
                  Modell
                  <select defaultValue="ultramix_balanced">
                    <option value="ultramix_balanced">Ultramix Balanced — Fotos, Personen, gemischt (empfohlen)</option>
                    <option value="ultrasharp">Ultrasharp — sehr scharf, schlecht bei Text & Logos</option>
                    <option value="digital_art">Digital Art — Illustrationen, Cover, Comics</option>
                  </select>
                </label>
                <label className="replace-ai-field">
                  Skalierung
                  <select defaultValue="auto">
                    <option value="auto">Auto — optimal für alle Spiele (empfohlen)</option>
                    <option value={1.5}>1,5×</option>
                    <option value={2}>2×</option>
                    <option value={3}>3×</option>
                    <option value={4}>4× — volle AI-Auflösung</option>
                  </select>
                </label>
              </div>
              <div className="replace-ai-prediction">
                Aktuell: 480×360px → vorhergesagt: 1920×1440px (4×)
              </div>
              <button type="button" className="be-btn-primary" disabled>Wird hochskaliert…</button>
              <div className="replace-ai-progress">
                <progress className="replace-ai-progress-bar" value={42} max={100} />
                <span className="replace-ai-progress-pct">42%</span>
              </div>
              <div className="replace-paste-hint">AI-Upscaling läuft lokal und dauert 3-8 Sek.</div>
            </div>
          </div>
          <div className="replace-modal-actions">
            <button className="be-btn-secondary">Abbrechen</button>
            <button className="be-btn-primary" disabled>✓ Ersetzen</button>
          </div>
        </div>
      </Section>

      <Section title="Asset Merge (Deduplication)">
        <div className="modal-box asset-merge-modal" style={{ position: 'relative', margin: 0, width: '100%', maxWidth: '100%' }}>
          <h2>Assets zusammenführen</h2>
          <p className="asset-merge-intro">
            Wähle, welche Datei erhalten bleiben soll. Die andere wird gelöscht und alle
            Spiel-Referenzen werden auf die erhaltene Datei umgeschrieben.
          </p>
          <div className="asset-merge-panes">
            <div className="asset-merge-pane asset-merge-pane--keep">
              <div className="asset-merge-pane-label">✓ Behalten</div>
              <div className="asset-merge-pane-preview" style={{ background: 'rgba(99,102,241,0.2)', minHeight: 120 }} />
              <div className="asset-merge-pane-meta">
                <div className="asset-merge-pane-name">in-the-end.jpg</div>
                <div className="asset-merge-pane-stats">142 KB · 600 × 600px · 18.04.2026</div>
                <div className="asset-merge-pane-usage">
                  <div>Verwendet in 3 Spielen:</div>
                  <div className="asset-merge-pane-usage-tags">
                    <span className="asset-usage-tag">Bandle · v1</span>
                    <span className="asset-usage-tag">Audio Guess</span>
                    <span className="asset-usage-tag">Songtexte vervollständigen</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="asset-merge-pane">
              <div className="asset-merge-pane-label">Verwerfen</div>
              <div className="asset-merge-pane-preview" style={{ background: 'rgba(99,102,241,0.12)', minHeight: 120 }} />
              <div className="asset-merge-pane-meta">
                <div className="asset-merge-pane-name">in-the-end-linkin-park.jpg</div>
                <div className="asset-merge-pane-stats">98 KB · 512 × 512px · 02.03.2026</div>
                <div className="asset-merge-pane-usage">
                  <div>Verwendet in 1 Spiel:</div>
                  <div className="asset-merge-pane-usage-tags">
                    <span className="asset-usage-tag">Image Guess · v2</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="asset-merge-summary">
            <strong>Behalten:</strong> <code>in-the-end.jpg</code><br />
            <strong>Löschen:</strong> <code>in-the-end-linkin-park.jpg</code>
          </div>
          <div className="yt-modal-actions">
            <button className="be-btn-primary">Zusammenführen</button>
            <button className="be-btn-secondary">Abbrechen</button>
          </div>
        </div>
      </Section>

      {/* Filmstreifen preview strip in the question form: hover it for the frame a
          colour came from. No cached frames here, so the popover shows the empty frame box,
          the colour swatch and the "neu berechnen" hint of a stripe from before the
          thumbnails existed. The
          second strip keeps its popover open, so every theme shows it without a hover.
          See specs/games/film-stripe.md. */}
      <Section title="Filmstreifen — Bild beim Überfahren">
        <div style={{ paddingTop: 12 }}>
          <FilmStripeBar
            colors={SHOWCASE_FILM_STRIPE}
            className="film-stripe-bar--fit"
            renderPreview={index => <FilmFramePreview path="showcase.m4v" stripe={SHOWCASE_FILM_STRIPE_STATUS} index={index} />}
          />
        </div>
        <div className="film-stripe-hover" style={{ marginTop: 'clamp(200px, 40vw, 340px)' }}>
          <div className="film-stripe-bar film-stripe-bar--fit" style={{ background: `linear-gradient(90deg, ${SHOWCASE_FILM_STRIPE.filter((_, i) => i % 16 === 0).join(', ')})` }}>
            <div className="film-stripe-bar__marker film-stripe-bar__marker--hover" style={{ left: '30%' }} />
          </div>
          <div className="film-stripe-hover__popover film-stripe-hover__popover--above" style={{ position: 'absolute', bottom: 'calc(100% + 6px)', zIndex: 1, left: '30%', transform: 'translateX(-30%)', width: 'min(480px, 100%)' }}>
            <FilmFramePreview path="showcase.m4v" stripe={SHOWCASE_FILM_STRIPE_STATUS} index={48} />
          </div>
        </div>
      </Section>

      <Section title="Zufallsbild — Offline-Standbilder">
        <div className="random-frame-prerender-bar" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: 12, borderRadius: 8, border: '1px solid rgba(var(--glass-rgb), 0.12)', background: 'rgba(var(--glass-rgb), 0.05)' }}>
          <button type="button" className="be-btn-primary" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
            Bilder herunterladen
          </button>
          <div style={{ flex: 1, minWidth: 120, height: 8, borderRadius: 4, background: 'rgba(var(--glass-rgb), 0.15)', overflow: 'hidden' }}>
            <div style={{ width: '60%', height: '100%', background: 'rgba(34,197,94,0.7)' }} />
          </div>
          <span style={{ fontSize: 'var(--admin-sz-13, 13px)', color: 'rgba(var(--text-rgb), 0.6)' }}>2/5 Fragen vorbereitet</span>
        </div>
        <div style={{ display: 'flex', gap: 16, marginTop: 10, alignItems: 'center' }}>
          <button type="button" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 8px', borderRadius: 5, border: '1px solid rgba(34,197,94,0.35)', background: 'rgba(34,197,94,0.1)', fontSize: 'var(--admin-sz-12, 12px)', color: 'rgba(34,197,94,0.9)', cursor: 'pointer' }}>✓ 3 Bilder</button>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 'var(--admin-sz-12, 12px)', color: 'rgba(var(--text-rgb), 0.45)' }}>— keine Offline-Bilder</span>
        </div>
        {/* Preview/select modal (click a ✓ badge) — pick which downloaded frame shows first; reload individual frames. */}
        <div className="modal-box" style={{ position: 'relative', margin: '14px 0 0', width: '100%', maxWidth: 'min(1100px, 94vw)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 6 }}>
            <h2 style={{ margin: 0, fontSize: 'var(--admin-sz-18, 18px)' }}>Heruntergeladene Bilder</h2>
            <button className="be-icon-btn" aria-label="Schließen">✕</button>
          </div>
          <p style={{ margin: '0 0 14px', fontSize: 'var(--admin-sz-13, 13px)', color: 'rgba(var(--text-rgb), 0.65)' }}>Das mit „✓ Zuerst" markierte Bild wird offline zuerst gezeigt. Auf ein anderes klicken, um es zu markieren.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 440px), 1fr))', gap: 16 }}>
            {[0, 1, 2].map(v => (
              <div key={v} style={{ border: `2px solid ${v === 1 ? 'rgba(34,197,94,0.7)' : 'rgba(var(--glass-rgb), 0.15)'}`, borderRadius: 10, overflow: 'hidden', background: 'rgba(var(--glass-rgb), 0.05)' }}>
                <div style={{ width: '100%', aspectRatio: '16 / 9', background: `rgba(99,102,241,${0.25 - v * 0.05})` }} />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 10px' }}>
                  <span style={{ fontSize: 'var(--admin-sz-13, 13px)', fontWeight: v === 1 ? 600 : 400, color: v === 1 ? 'rgba(34,197,94,0.95)' : 'rgba(var(--text-rgb), 0.55)' }}>{v === 1 ? '✓ Zuerst' : `Variante ${v + 1}`}</span>
                  <button className="be-btn-secondary" style={{ padding: '3px 10px', fontSize: 'var(--admin-sz-12, 12px)' }}>↻ Neu laden</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Section>
    </div>
  );
}

export default function ThemeShowcase() {
  const { theme: globalTheme, adminTheme: globalAdminTheme, setGameThemeOverride } = useTheme();
  const [previewTheme, setPreviewThemeState] = useState<ThemeId>(globalTheme);
  const [previewAdminTheme, setPreviewAdminTheme] = useState<ThemeId>(globalAdminTheme);

  // Sync preview theme to <html> so page-level decorations match
  const setPreviewTheme = (id: ThemeId) => {
    setPreviewThemeState(id);
    setGameThemeOverride(id, true);
  };

  // Clear override when leaving the showcase
  useEffect(() => () => { setGameThemeOverride(null, true); }, [setGameThemeOverride]);

  return (
    <div style={{
      position: 'fixed', inset: 0, overflow: 'auto',
      background: '#111', zIndex: 2,
      fontSize: 14, textAlign: 'left',
    }}>
      <div style={{ padding: '24px max(20px, calc((100% - 1400px) / 2))', maxWidth: '100%' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', alignItems: 'center', marginBottom: 24 }}>
          <a href="/admin#config" style={{ color: '#93c5fd', textDecoration: 'none', fontSize: 14, justifySelf: 'start' }}>← Zurück zum Admin</a>
          <h2 style={{ margin: 0, fontSize: 26, fontWeight: 600, color: '#e2e8f0', textAlign: 'center' }}>Theme Showcase</h2>
          <div />
        </div>

        {/* ── Frontend section — fully self-contained theme scope ── */}
        {/* font-size comes from a CSS rule on .theme-preview-panel[data-theme=...]
            in themes.css so per-theme overrides (e.g. Retro's VT323 bump) apply
            here too. Inline styles here would defeat that. */}
        <div className="theme-preview-panel theme-preview-panel-frontend" data-theme={previewTheme} style={{
          background: 'linear-gradient(135deg, var(--bg-gradient-from), var(--bg-gradient-to))',
          borderRadius: 12,
          padding: 'clamp(20px, 3vw, 40px)',
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-primary)',
          textAlign: 'center',
          marginBottom: 32,
          isolation: 'isolate',
          overflow: 'hidden',
        }}>
          <div style={{ textAlign: 'left', marginBottom: 20 }}>
            <h2 style={{ fontSize: '0.7em', fontWeight: 700, marginBottom: 10, color: 'rgba(var(--text-rgb), max(0.5, var(--text-fade-floor, 0)))', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Frontend / Gameshow</h2>
            <ThemeRow value={previewTheme} onChange={setPreviewTheme} />
          </div>
          <FrontendShowcase />
        </div>

        {/* ── Admin section — fully self-contained theme scope ── */}
        <div className="theme-preview-panel" data-theme={previewAdminTheme} style={{
          background: 'linear-gradient(135deg, var(--bg-gradient-from), var(--bg-gradient-to))',
          borderRadius: 12,
          padding: 'clamp(16px, 2vw, 32px)',
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-primary)',
          textAlign: 'left',
          maxWidth: 900,
          isolation: 'isolate',
          overflow: 'hidden',
        }}>
          <div style={{ marginBottom: 20 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10, color: 'rgba(var(--text-rgb), max(0.5, var(--text-fade-floor, 0)))', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Admin / Backend</h2>
            <ThemeRow value={previewAdminTheme} onChange={setPreviewAdminTheme} themes={ADMIN_THEMES} />
          </div>
          <AdminShowcase />
        </div>
      </div>
    </div>
  );
}
