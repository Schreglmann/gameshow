import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { GameProvider, useGameContext } from '@/context/GameContext';

vi.mock('@/services/api', () => ({
  fetchSettings: vi.fn().mockResolvedValue({
    pointSystemEnabled: true,
    teamRandomizationEnabled: true,
    globalRules: [],
    enabledJokers: [],
  }),
}));

// A localStorage write can throw (Firefox QuotaExceededError). The reducer
// persists as it goes, and a throw there used to unmount the whole tree —
// every zone rendered an empty page. The value goes to the tab's sessionStorage
// instead; only when that fails too is the state memory-only.
// See specs/crash-recovery.md ("Team state when localStorage is full").

function Consumer() {
  const { state, dispatch, awardPoints } = useGameContext();
  return (
    <div>
      <div data-testid="t1-points">{state.teams.team1Points}</div>
      <div data-testid="t1-roster">{state.teams.team1.length}</div>
      <button data-testid="award" onClick={() => awardPoints('team1', 3)}>award</button>
      <button
        data-testid="set-state"
        onClick={() => dispatch({
          type: 'SET_TEAM_STATE',
          payload: { ...state.teams, team1: [{ firstName: 'Anna', lastName: 'Berger' }], team1Points: 7 },
        })}
      >
        set
      </button>
      <button data-testid="reset" onClick={() => dispatch({ type: 'RESET_POINTS' })}>reset</button>
      <button data-testid="clear" onClick={() => dispatch({ type: 'CLEAR_ALL' })}>clear</button>
    </div>
  );
}

describe('GameContext — localStorage quota exceeded', () => {
  const quota = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  const storageWarnings = (warn: ReturnType<typeof vi.spyOn>) =>
    warn.mock.calls.filter(c => String(c[0]).includes('[GameContext] localStorage write failed'));

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('falls back to sessionStorage: no warning, and a reload restores the state', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota(); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const first = render(<GameProvider><Consumer /></GameProvider>);
    act(() => { screen.getByTestId('set-state').click(); });
    act(() => { screen.getByTestId('award').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('10');
    expect(sessionStorage.getItem('ls-fallback:team1Points')).toBe('10');
    first.unmount();

    // The reload: a fresh provider reads the fallback copy.
    render(<GameProvider><Consumer /></GameProvider>);
    expect(screen.getByTestId('t1-points').textContent).toBe('10');
    expect(screen.getByTestId('t1-roster').textContent).toBe('1');
    expect(storageWarnings(warn)).toHaveLength(0);
  });

  it('prefers the fallback copy over an older localStorage value', () => {
    localStorage.setItem('team1Points', '2');
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota(); });
    const first = render(<GameProvider><Consumer /></GameProvider>);
    expect(screen.getByTestId('t1-points').textContent).toBe('2');
    act(() => { screen.getByTestId('award').click(); });
    first.unmount();
    render(<GameProvider><Consumer /></GameProvider>);
    expect(screen.getByTestId('t1-points').textContent).toBe('5');
  });

  it('clearing all storage removes the fallback copies too, and only those', () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota(); });
    sessionStorage.setItem('show:playthrough', '{}');
    render(<GameProvider><Consumer /></GameProvider>);
    act(() => { screen.getByTestId('award').click(); });
    expect(sessionStorage.getItem('ls-fallback:team1Points')).toBe('3');
    act(() => { screen.getByTestId('clear').click(); });
    expect(sessionStorage.getItem('ls-fallback:team1Points')).toBeNull();
    expect(sessionStorage.getItem('show:playthrough')).toBe('{}');
  });

  it('keeps rendering and holds state in memory when every write throws', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota(); });
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw quota(); });
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => { throw quota(); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    render(<GameProvider><Consumer /></GameProvider>);

    act(() => { screen.getByTestId('set-state').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('7');
    expect(screen.getByTestId('t1-roster').textContent).toBe('1');

    act(() => { screen.getByTestId('award').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('10');

    act(() => { screen.getByTestId('reset').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('0');

    expect(storageWarnings(warn)).toHaveLength(1);
  });
});
