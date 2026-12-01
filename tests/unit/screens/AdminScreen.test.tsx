import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@/context/ThemeContext';
import { GameProvider } from '@/context/GameContext';
import AdminScreen from '@/components/screens/AdminScreen';

// "Alles löschen" also starts a new deck session on the server (specs/crash-recovery.md).
vi.mock('@/services/backendApi', async () => ({
  ...(await vi.importActual<typeof import('@/services/backendApi')>('@/services/backendApi')),
  resetDeckSession: vi.fn().mockResolvedValue({ id: 'deck-test' }),
}));

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({
    pointSystemEnabled: true,
    teamRandomizationEnabled: true,
    globalRules: [],
  }),
  fetchTheme: vi.fn().mockResolvedValue({ frontend: 'galaxia', admin: 'galaxia' }),
  saveTheme: vi.fn().mockResolvedValue({ frontend: 'galaxia', admin: 'galaxia' }),
}));

function renderAdmin() {
  return render(
    <MemoryRouter>
      <ThemeProvider>
        <GameProvider>
          <AdminScreen />
        </GameProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('AdminScreen', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    window.location.hash = '';
  });

  it('renders team management section', () => {
    renderAdmin();
    expect(screen.getByText(/Team Verwaltung/)).toBeInTheDocument();
  });

  it('renders team name inputs', () => {
    renderAdmin();
    expect(screen.getByPlaceholderText('Anna Müller, Ben Huber, ...')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Clara Weber, Dave Bauer, ...')).toBeInTheDocument();
  });

  it('renders team point inputs', () => {
    renderAdmin();
    const pointInputs = screen.getAllByRole('spinbutton');
    expect(pointInputs).toHaveLength(2);
  });

  it('loads existing data from localStorage on mount', () => {
    localStorage.setItem('team1', '["Alice","Bob"]');
    localStorage.setItem('team2', '["Charlie"]');
    localStorage.setItem('team1Points', '15');
    localStorage.setItem('team2Points', '8');

    renderAdmin();

    const team1Input = screen.getByPlaceholderText('Anna Müller, Ben Huber, ...') as HTMLInputElement;
    expect(team1Input.value).toBe('Alice, Bob');

    const spinbuttons = screen.getAllByRole('spinbutton');
    expect((spinbuttons[0] as HTMLInputElement).value).toBe('15');
    expect((spinbuttons[1] as HTMLInputElement).value).toBe('8');
  });

  it('saves team data to localStorage on blur', async () => {
    renderAdmin();

    const input = screen.getByPlaceholderText('Anna Müller, Ben Huber, ...');
    fireEvent.change(input, { target: { value: 'New Team 1' } });
    fireEvent.blur(input);

    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem('team1') || '[]')).toContainEqual({ firstName: '', lastName: '', nickname: 'New Team 1' });
    });
  });

  it('resets points to zero when Punkte zurücksetzen is clicked', async () => {
    const user = userEvent.setup();
    localStorage.setItem('team1Points', '10');
    localStorage.setItem('team2Points', '20');

    renderAdmin();

    await user.click(screen.getByText(/Punkte zurücksetzen/));

    expect(localStorage.getItem('team1Points')).toBe('0');
    expect(localStorage.getItem('team2Points')).toBe('0');

    await waitFor(() => {
      expect(screen.getByText(/Punkte wurden zurückgesetzt/)).toBeInTheDocument();
    });
  });

  it('shows localStorage items when Anzeigen is clicked', async () => {
    const user = userEvent.setup();
    localStorage.setItem('team1', '["Test"]');
    localStorage.setItem('team1Points', '5');

    renderAdmin();

    await user.click(screen.getByText('Anzeigen'));

    await waitFor(() => {
      expect(screen.getByText('team1:')).toBeInTheDocument();
      expect(screen.getByText('team1Points:')).toBeInTheDocument();
    });
  });

  it('clears all localStorage when Alles löschen is clicked', async () => {
    const user = userEvent.setup();
    localStorage.setItem('team1', '[]');
    localStorage.setItem('team2', '[]');

    renderAdmin();

    await user.click(screen.getByText(/Alles löschen/));

    // Only `teamStateRev` survives — the stale-write counter must stay
    // monotonic or the wipe loses to the server's cached rev and the cleared
    // state comes back. See specs/cross-device-gamemaster.md.
    expect(localStorage.getItem('team1')).toBeNull();
    expect(localStorage.getItem('team2')).toBeNull();
    expect(localStorage.length).toBe(1);
    await waitFor(() => {
      expect(screen.getByText(/Alle LocalStorage-Daten wurden gelöscht/)).toBeInTheDocument();
    });
  });

  it('renders back link to home', () => {
    renderAdmin();
    const link = screen.getByText('← Home');
    expect(link).toBeInTheDocument();
    expect(link.closest('a')).toHaveAttribute('href', '/show/');
  });

  it('renders LocalStorage management section', () => {
    renderAdmin();
    expect(screen.getByText('LocalStorage')).toBeInTheDocument();
  });
});
