import { StrictMode, Suspense, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ThemeProvider } from '@/context/ThemeContext';
import { GameProvider, useGameContext } from '@/context/GameContext';
import { MusicProvider, useMusicPlayer } from '@/context/MusicContext';
import { useMusicStateSync, useMusicCommandListener } from '@/hooks/useMusicSync';
import { useShowNavigationCommands } from '@/hooks/useShowNavigationCommands';
import { useShowDocumentTitle } from '@/hooks/useShowDocumentTitle';
import { useShowControlsHidden } from '@/hooks/useShowControlsHidden';
import { AudioCoverMetaProvider } from '@/context/AudioCoverMetaContext';
import Header from '@/components/layout/Header';
import MusicControls from '@/components/layout/MusicControls';
import HomeScreen from '@/components/screens/HomeScreen';
import GlobalRulesScreen from '@/components/screens/GlobalRulesScreen';
import GameScreen from '@/components/screens/GameScreen';
import SummaryScreen from '@/components/screens/SummaryScreen';
import InactiveShowOverlay from '@/components/common/InactiveShowOverlay';
import ShowHoldOverlay from '@/components/common/ShowHoldOverlay';
import ConnectionDot from '@/components/common/ConnectionDot';
import { applyDeckSession, clearBootResume, clearResumeOffer } from '@/utils/gamePlaythroughStore';
import { useWsChannel } from '@/services/useBackendSocket';
import { useShowPresence } from '@/hooks/useShowPresence';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { installHpFlyers } from '@/utils/hpFlyers';
import { installDndCreatures } from '@/utils/dndCreatures';
import { installMaerchenCreatures } from '@/utils/maerchenCreatures';
import '@/index.css';

// A reload restarts the current game (specs/crash-recovery.md). The playthrough
// store already reset itself on import; React Router's history state may still
// carry `resumeAtEnd` from a back-navigation, which would reopen the game at its
// last question, so drop it before the router reads it.
try {
  const st = window.history.state as Record<string, unknown> | null;
  if (st && typeof st === 'object' && st.usr) window.history.replaceState({ ...st, usr: null }, '');
} catch { /* ignore */ }

// Harry Potter theme: drive the randomised easter-egg flyers (self-gates on the active
// theme + reduced-motion + viewport — see src/utils/hpFlyers.ts and specs/themes.md).
installHpFlyers();
// D&D theme: drive the randomised will-o'-wisp + bats (same self-gating — see
// src/utils/dndCreatures.ts and specs/themes.md).
installDndCreatures();
// Halloween theme: drive the will-o'-the-wisps, red eyes, witch + bats (same
// self-gating — see src/utils/maerchenCreatures.ts and specs/themes.md).
installMaerchenCreatures();
// GameScreen and SummaryScreen are loaded eagerly: lazy-loading them delayed
// useGamemasterSync's first emit until the code-split bundle had loaded
// (seconds on a slow LAN) — which the gamemaster view experienced as a long
// window of stale state after every frontend reload.
const ThemeShowcase = lazyWithRetry(() => import('@/components/screens/ThemeShowcase'));

function PageLayout({ children, showGameNumber, showHeader = true }: { children: ReactNode; showGameNumber?: boolean; showHeader?: boolean }) {
  return (
    <>
      {showHeader && <Header showGameNumber={showGameNumber} />}
      <main>{children}</main>
    </>
  );
}

// The music source is a global setting (theme soundtrack vs. default playlist),
// so the player is fed it from GameContext. See specs/background-music.md.
function ShowMusicProvider({ children }: { children: ReactNode }) {
  const { state } = useGameContext();
  return <MusicProvider source={state.settings.backgroundMusicSource}>{children}</MusicProvider>;
}

function AppContent() {
  const musicPlayer = useMusicPlayer();
  const location = useLocation();
  const { isActive, claim } = useShowPresence();

  // Background-music remote control: the active show broadcasts its player
  // state to the gamemaster and obeys the GM's control commands.
  // See specs/gamemaster-music-control.md.
  useMusicStateSync(musicPlayer);
  useMusicCommandListener(musicPlayer);

  // Jump-to-game from the gamemaster's run-of-show panel. Handled here rather
  // than in a screen because no mounted screen owns both `navigate` and a
  // command listener. See specs/gamemaster-run-of-show.md.
  useShowNavigationCommands();

  // Browser tab title follows the operator's show title. See specs/show-title.md.
  useShowDocumentTitle();

  // The GM's "Show-Buttons ausblenden" toggle. The theme showcase keeps every
  // button. See specs/gamemaster-hide-show-controls.md.
  useShowControlsHidden(location.pathname !== '/theme-showcase');

  // A new deck session from the server (admin "Alle LocalStorage-Daten löschen")
  // drops every stored question order. See specs/crash-recovery.md.
  useWsChannel<{ id?: string } | null>('show-deck-session', (data) => {
    if (typeof data?.id === 'string') applyDeckSession(data.id);
  });

  // The "Zurück zu Frage N" offer after a reload belongs to the game the reload
  // happened on (specs/crash-recovery.md). Leaving the game flow (start page,
  // rules, summary) ends it.
  useEffect(() => {
    if (location.pathname !== '/game') {
      clearBootResume();
      clearResumeOffer();
    }
  }, [location.pathname]);

  return (
    <>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<PageLayout showGameNumber={false} showHeader={false}><HomeScreen /></PageLayout>} />
          <Route path="/rules" element={<PageLayout showGameNumber={false} showHeader={false}><GlobalRulesScreen /></PageLayout>} />
          <Route path="/game" element={<PageLayout><GameScreen /></PageLayout>} />
          <Route path="/summary" element={<PageLayout showGameNumber={false}><SummaryScreen /></PageLayout>} />
          <Route path="/theme-showcase" element={<ThemeShowcase />} />
        </Routes>
      </Suspense>
      {location.pathname !== '/theme-showcase' && <MusicControls player={musicPlayer} />}
      {!isActive && location.pathname !== '/theme-showcase' && <InactiveShowOverlay onClaim={claim} />}
      {location.pathname !== '/theme-showcase' && <ShowHoldOverlay />}
      {/* Server unreachable for > 3 s. See specs/crash-recovery.md. */}
      {location.pathname !== '/theme-showcase' && <ConnectionDot />}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename="/show">
      <ThemeProvider>
        <GameProvider>
          <AudioCoverMetaProvider>
            <ShowMusicProvider>
              <AppContent />
            </ShowMusicProvider>
          </AudioCoverMetaProvider>
        </GameProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>
);
