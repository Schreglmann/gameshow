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
// every zone rendered an empty page. State must stay in memory instead.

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
          payload: { ...state.teams, team1: [{ name: 'Anna' }], team1Points: 7 },
        })}
      >
        set
      </button>
      <button data-testid="reset" onClick={() => dispatch({ type: 'RESET_POINTS' })}>reset</button>
    </div>
  );
}

describe('GameContext — localStorage quota exceeded', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps rendering and holds state in memory when every write throws', async () => {
    const quota = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota; });
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw quota; });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    render(<GameProvider><Consumer /></GameProvider>);

    act(() => { screen.getByTestId('set-state').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('7');
    expect(screen.getByTestId('t1-roster').textContent).toBe('1');

    act(() => { screen.getByTestId('award').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('10');

    act(() => { screen.getByTestId('reset').click(); });
    expect(screen.getByTestId('t1-points').textContent).toBe('0');

    const storageWarnings = warn.mock.calls.filter(c => String(c[0]).includes('[GameContext] localStorage write failed'));
    expect(storageWarnings).toHaveLength(1);
  });
});
