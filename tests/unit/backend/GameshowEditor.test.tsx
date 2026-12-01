import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '@/context/ThemeContext';
import GameshowEditor from '@/components/backend/GameshowEditor';
import { onOpenPlayer } from '@/components/backend/openPlayer';
import type { GameshowConfig, GameFileSummary } from '@/types/config';

const mockFetchGames = vi.fn();

vi.mock('@/services/backendApi', () => ({
  fetchGames: (...args: unknown[]) => mockFetchGames(...args),
}));

vi.mock('@/services/api', () => ({
  fetchTheme: vi.fn().mockResolvedValue({ frontend: 'galaxia', admin: 'galaxia' }),
  saveTheme: vi.fn().mockResolvedValue(undefined),
}));

const gs: GameshowConfig = {
  name: 'My Gameshow',
  gameOrder: ['quiz-1/v1', 'audio-game'],
};

const availableGames: GameFileSummary[] = [
  { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['v1', 'v2'], isSingleInstance: false, questionCounts: { v1: 5, v2: 3 } },
  { fileName: 'audio-game', type: 'audio-guess', title: 'Audio Game', instances: [], isSingleInstance: true, questionCount: 4 },
];

function renderEditor(props?: Partial<Parameters<typeof GameshowEditor>[0]>) {
  return render(
    <ThemeProvider>
      <GameshowEditor
        id="gs1"
        gameshow={gs}
        allGameshows={{ gs1: gs }}
        registry={[]}
        onCreatePlayer={vi.fn(() => null)}
        activeGameshow="gs1"
        isActive={false}
        expanded
        onToggleExpand={vi.fn()}
        onSetActive={vi.fn()}
        onChange={vi.fn()}
        onRename={vi.fn()}
        onDelete={vi.fn()}
        onNavigateToGameshow={vi.fn()}
        {...props}
      />
    </ThemeProvider>
  );
}

describe('GameshowEditor', () => {
  beforeEach(() => {
    mockFetchGames.mockResolvedValue(availableGames);
  });

  it('renders the gameshow name as plain text (not an always-on input)', () => {
    renderEditor();
    expect(screen.getByText('My Gameshow')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('My Gameshow')).not.toBeInTheDocument();
  });

  it('turns the name into an input when clicked', async () => {
    const user = userEvent.setup();
    renderEditor();
    await user.click(screen.getByText('My Gameshow'));
    expect(screen.getByDisplayValue('My Gameshow')).toBeInTheDocument();
  });

  // Per-gameshow show-title override — see specs/show-title.md.
  describe('show title override', () => {
    it('inherits the global title as its placeholder while unset', () => {
      renderEditor({ globalShowTitle: 'Sommerfest Quiz' });
      const input = screen.getByLabelText('Titel');
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('placeholder', 'Sommerfest Quiz');
    });

    it('falls back to the built-in default placeholder when there is no global title', () => {
      renderEditor();
      expect(screen.getByLabelText('Titel')).toHaveAttribute('placeholder', 'Game Show');
    });

    it('shows the gameshow override when set', () => {
      renderEditor({ gameshow: { ...gs, showTitle: 'Weihnachtsshow' }, globalShowTitle: 'Sommerfest Quiz' });
      expect(screen.getByLabelText('Titel')).toHaveValue('Weihnachtsshow');
    });

    it('reports an edit as showTitle', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderEditor({ onChange });
      await user.type(screen.getByLabelText('Titel'), 'W');
      expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ showTitle: 'W' }));
    });

    it('stores a cleared field as absent so config.json stays clean', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderEditor({ gameshow: { ...gs, showTitle: 'X' }, onChange });
      await user.clear(screen.getByLabelText('Titel'));
      expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ showTitle: undefined }));
    });
  });

  it('shows "Als aktiv setzen" button when not active', () => {
    renderEditor({ isActive: false });
    expect(screen.getByRole('button', { name: 'Als aktiv setzen' })).toBeInTheDocument();
  });

  it('shows "✓ Aktiv" badge when active', () => {
    renderEditor({ isActive: true });
    expect(screen.getByText('✓ Aktiv')).toBeInTheDocument();
  });

  it('does NOT show "Als aktiv setzen" when active', () => {
    renderEditor({ isActive: true });
    expect(screen.queryByRole('button', { name: 'Als aktiv setzen' })).not.toBeInTheDocument();
  });

  it('calls onSetActive when "Als aktiv setzen" button is clicked', async () => {
    const onSetActive = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onSetActive });
    await user.click(screen.getByRole('button', { name: 'Als aktiv setzen' }));
    expect(onSetActive).toHaveBeenCalledOnce();
  });

  it('renders delete button for the gameshow', () => {
    renderEditor();
    expect(screen.getByTitle('Gameshow löschen')).toBeInTheDocument();
  });

  it('calls onDelete when delete button is clicked and confirmed', async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onDelete });
    await user.click(screen.getByTitle('Gameshow löschen'));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('shows gameshow ID', () => {
    renderEditor();
    expect(screen.getByText('gs1')).toBeInTheDocument();
  });

  it('shows game count', () => {
    renderEditor();
    expect(screen.getByText(/2 Spiele/)).toBeInTheDocument();
  });

  it('shows singular "Spiel" for one game', () => {
    renderEditor({ gameshow: { name: 'Show', gameOrder: ['quiz-1/v1'] } });
    expect(screen.getByText(/1 Spiel\b/)).toBeInTheDocument();
  });

  it('shows the total number of questions across all games', async () => {
    // quiz-1/v1 has 5 questions + audio-game has 4 → 9 total.
    renderEditor();
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText(/9 Fragen/)).toBeInTheDocument());
  });

  it('shows singular "Frage" for a single question', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'solo', type: 'simple-quiz', title: 'Solo', instances: [], isSingleInstance: true, questionCount: 1 },
    ]);
    renderEditor({ gameshow: { name: 'Show', gameOrder: ['solo'] } });
    await waitFor(() => expect(screen.getByText(/1 Frage\b/)).toBeInTheDocument());
  });

  it('shows empty state when no games in order', () => {
    renderEditor({ gameshow: { name: 'Empty Show', gameOrder: [] } });
    expect(screen.getByText(/Keine Spiele/)).toBeInTheDocument();
  });

  it('renders game entries in game order list after loading', async () => {
    renderEditor();
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
  });

  it('renders add-game combobox', () => {
    renderEditor();
    expect(screen.getByPlaceholderText('Spiel hinzufügen...')).toBeInTheDocument();
  });

  it('commits the renamed name via onRename on blur', async () => {
    const onRename = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onRename });
    await user.click(screen.getByText('My Gameshow'));
    const input = screen.getByDisplayValue('My Gameshow');
    await user.clear(input);
    await user.type(input, 'New Name');
    await user.tab(); // blur commits
    expect(onRename).toHaveBeenLastCalledWith('New Name');
  });

  it('commits the renamed name via onRename on Enter', async () => {
    const onRename = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onRename });
    await user.click(screen.getByText('My Gameshow'));
    const input = screen.getByDisplayValue('My Gameshow');
    await user.clear(input);
    await user.type(input, 'Enter Name{Enter}');
    expect(onRename).toHaveBeenLastCalledWith('Enter Name');
  });

  it('cancels the rename on Escape without calling onRename', async () => {
    const onRename = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onRename });
    await user.click(screen.getByText('My Gameshow'));
    const input = screen.getByDisplayValue('My Gameshow');
    await user.clear(input);
    await user.type(input, 'Discarded{Escape}');
    expect(onRename).not.toHaveBeenCalled();
    // Edit mode exits, falling back to the original plain-text name.
    expect(screen.getByText('My Gameshow')).toBeInTheDocument();
  });

  it('renders delete buttons for each game entry', async () => {
    renderEditor();
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
    const deleteButtons = screen.getAllByTitle('Entfernen');
    expect(deleteButtons).toHaveLength(2);
  });

  it('calls onChange removing entry when delete button is clicked and confirmed', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onChange });
    await waitFor(() => {
      expect(screen.getAllByTitle('Entfernen')).toHaveLength(2);
    });
    await user.click(screen.getAllByTitle('Entfernen')[0]);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ gameOrder: ['audio-game'] })
    );
  });

  it('does NOT remove entry when confirm is cancelled', async () => {
    window.confirm = vi.fn(() => false);
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderEditor({ onChange });
    await waitFor(() => {
      expect(screen.getAllByTitle('Entfernen')).toHaveLength(2);
    });
    await user.click(screen.getAllByTitle('Entfernen')[0]);
    expect(onChange).not.toHaveBeenCalled();
    window.confirm = () => true;
  });

  it('shows add-game combobox with placeholder', () => {
    renderEditor();
    expect(screen.getByPlaceholderText('Spiel hinzufügen...')).toBeInTheDocument();
  });

  it('opens combobox dropdown when game search input is focused', async () => {
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
    const addInput = screen.getByPlaceholderText('Spiel hinzufügen...');
    await user.click(addInput);
    await waitFor(() => {
      expect(screen.getByText('Quiz 1')).toBeInTheDocument();
    });
  });

  it('filters combobox by search query', async () => {
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
    const addInput = screen.getByPlaceholderText('Spiel hinzufügen...');
    await user.type(addInput, 'Audio');
    await waitFor(() => {
      expect(screen.getByText('Audio Game')).toBeInTheDocument();
      expect(screen.queryByText('Quiz 1')).not.toBeInTheDocument();
    });
  });

  it('shows "Keine Treffer" when search has no results', async () => {
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
    const addInput = screen.getByPlaceholderText('Spiel hinzufügen...');
    await user.type(addInput, 'zzznomatch');
    await waitFor(() => {
      expect(screen.getByText('Keine Treffer')).toBeInTheDocument();
    });
  });

  it('adds single-instance game to order when selected from combobox', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] }, onChange });
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
    const addInput = screen.getByPlaceholderText('Spiel hinzufügen...');
    await user.click(addInput);
    await waitFor(() => {
      expect(screen.getByText('Audio Game')).toBeInTheDocument();
    });
    // Selecting a game directly adds it to the order
    fireEvent.mouseDown(screen.getByText('audio-game'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ gameOrder: ['audio-game'] })
    );
  });

  it('Enter selects the single matching game without arrow-keying to it', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] }, onChange });
    await waitFor(() => {
      expect(mockFetchGames).toHaveBeenCalled();
    });
    const addInput = screen.getByPlaceholderText('Spiel hinzufügen...');
    // Query that narrows to exactly one result, then Enter — all in one focused session so
    // onFocus (which clears the query) doesn't reset between keystrokes. Enter with nothing
    // highlighted still adds the lone match.
    await user.type(addInput, 'Audio{Enter}');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ gameOrder: ['audio-game'] })
    );
  });

  // ── Overlap badges hidden for played gameshows ────────────────────────────

  it('shows overlap badges for an upcoming/active gameshow', () => {
    renderEditor({ id: 'gs1', allGameshows: { gs1: gs }, activeGameshow: 'gs1' });
    // fresh games always show a "Neu" badge on an upcoming show.
    expect(screen.getAllByText('Neu').length).toBeGreaterThan(0);
  });

  it('hides overlap badges for an already-played gameshow (before the active one)', () => {
    const active: GameshowConfig = { name: 'Active', gameOrder: [], players: [] };
    renderEditor({ id: 'old', gameshow: gs, allGameshows: { old: gs, active }, activeGameshow: 'active' });
    expect(screen.queryByText('Neu')).not.toBeInTheDocument();
    expect(screen.queryByText('Ungespielt')).not.toBeInTheDocument();
  });

  // ── Players combobox (registry ids) — see specs/players.md ────────────────

  describe('↗ editor links in the game dropdowns', () => {
    const linkGames: GameFileSummary[] = [
      { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['v1', 'v2'], isSingleInstance: false },
      { fileName: 'quiz-2', type: 'simple-quiz', title: 'Quiz 2', instances: ['v2', 'v5'], isSingleInstance: false },
      // No v2; template and the disabled v0 are skipped, so the first enabled instance is v1.
      { fileName: 'quiz-3', type: 'simple-quiz', title: 'Quiz 3', instances: ['template', 'v0', 'v1', 'v3'], disabledInstances: ['v0'], isSingleInstance: false },
      { fileName: 'audio-game', type: 'audio-guess', title: 'Audio Game', instances: [], isSingleInstance: true },
    ];
    // Scoped to the open dropdown — the row's own ↗ carries the same name.
    const link = (name: string) =>
      within(document.querySelector<HTMLElement>('.game-combobox-dropdown')!).getByRole('link', { name: `„${name}“ im Editor öffnen` });

    beforeEach(() => {
      mockFetchGames.mockResolvedValue(linkGames);
      window.location.hash = '';
    });

    it('links every game in a row dropdown to the instance the row would use', async () => {
      const user = userEvent.setup();
      renderEditor({ gameshow: { name: 'Show', gameOrder: ['quiz-1/v2'] } });
      await user.click(await screen.findByDisplayValue('Quiz 1'));
      // The row's own game → the row's instance.
      expect(link('Quiz 1 (v2)')).toHaveAttribute('href', '#games/quiz-1/v2');
      // Another game that has the row's instance → that instance.
      expect(link('Quiz 2 (v2)')).toHaveAttribute('href', '#games/quiz-2/v2');
      // Another game without it → its first enabled instance.
      expect(link('Quiz 3 (v1)')).toHaveAttribute('href', '#games/quiz-3/v1');
      // Single-instance game → no instance part.
      expect(link('Audio Game')).toHaveAttribute('href', '#games/audio-game');
    });

    it('links every game in the "Spiel hinzufügen…" picker to its first enabled instance', async () => {
      const user = userEvent.setup();
      renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
      await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
      await user.click(screen.getByPlaceholderText('Spiel hinzufügen...'));
      await screen.findByText('Quiz 1');
      expect(link('Quiz 1 (v1)')).toHaveAttribute('href', '#games/quiz-1/v1');
      expect(link('Quiz 2 (v2)')).toHaveAttribute('href', '#games/quiz-2/v2');
      expect(link('Quiz 3 (v1)')).toHaveAttribute('href', '#games/quiz-3/v1');
      expect(link('Audio Game')).toHaveAttribute('href', '#games/audio-game');
    });

    it('links every entry in the version dropdown to that instance', async () => {
      const user = userEvent.setup();
      renderEditor({ gameshow: { name: 'Show', gameOrder: ['quiz-1/v2'] } });
      await user.click(await screen.findByDisplayValue('v2'));
      expect(link('Quiz 1 (v1)')).toHaveAttribute('href', '#games/quiz-1/v1');
      expect(link('Quiz 1 (v2)')).toHaveAttribute('href', '#games/quiz-1/v2');
    });

    it('puts a ↗ on every row that opens its game on the row\'s instance', async () => {
      renderEditor({ gameshow: { name: 'Show', gameOrder: ['quiz-1/v2', 'quiz-3/', 'audio-game'] } });
      await screen.findByDisplayValue('Quiz 1');
      const rowLinks = document.querySelectorAll('.be-list-row .gs-row-open');
      expect([...rowLinks].map(a => a.getAttribute('href'))).toEqual([
        '#games/quiz-1/v2',
        // No instance picked yet → the first enabled one.
        '#games/quiz-3/v1',
        '#games/audio-game',
      ]);
    });

    it('navigates without changing the row', async () => {
      const onChange = vi.fn();
      const user = userEvent.setup();
      renderEditor({ gameshow: { name: 'Show', gameOrder: ['quiz-1/v2'] }, onChange });
      await user.click(await screen.findByDisplayValue('Quiz 1'));
      await user.click(link('Quiz 3 (v1)'));
      expect(window.location.hash).toBe('#games/quiz-3/v1');
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('players combobox', () => {
    const registry = [
      { id: 'anna-mueller', firstName: 'Anna', lastName: 'Müller' },
      { id: 'michi-huber', firstName: 'Michi', lastName: 'Huber' },
      { id: 'michi-pichler', firstName: 'Michi', lastName: 'Pichler' },
    ];
    const withPlayers = (players: string[]): GameshowConfig => ({ ...gs, players });
    const comboInput = () => screen.getByPlaceholderText('Spieler hinzufügen…');

    it('shows each selected id as the full name from the registry', () => {
      renderEditor({ gameshow: withPlayers(['michi-huber', 'anna-mueller']), registry });
      expect(screen.getByRole('button', { name: 'Michi Huber' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Anna Müller' })).toBeInTheDocument();
    });

    it('marks an id that is not in the registry as unknown', () => {
      renderEditor({ gameshow: withPlayers(['ghost']), registry });
      const chip = screen.getByText('ghost (unbekannt)');
      expect(chip.closest('.player-tag')).toHaveClass('unknown');
    });

    it('suggests registry players by full name and adds the picked id', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderEditor({ gameshow: withPlayers(['anna-mueller']), registry, onChange });
      await user.type(comboInput(), 'pich');
      await user.click(screen.getByRole('button', { name: 'Michi Pichler' }));
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ players: ['anna-mueller', 'michi-pichler'] }));
    });

    it('suggests a disabled player only for a name typed in full, and still shows their chip', async () => {
      const user = userEvent.setup();
      const off = registry.map(p => (p.id === 'michi-pichler' ? { ...p, disabled: true } : p));
      renderEditor({ gameshow: withPlayers([]), registry: off });
      const items = () => Array.from(document.querySelectorAll('.players-combobox-item:not(.players-combobox-create)')).map(el => el.textContent);
      await user.type(comboInput(), 'pich');
      expect(items()).toEqual([]);
      await user.type(comboInput(), 'ler');
      expect(items()).toEqual(['Michi Pichler']);
      await user.clear(comboInput());
      await user.type(comboInput(), 'michi');
      expect(items()).toEqual(['Michi Huber', 'Michi Pichler']);
    });

    it('keeps showing a disabled player who is in the gameshow', () => {
      const off = registry.map(p => (p.id === 'michi-pichler' ? { ...p, disabled: true } : p));
      renderEditor({ gameshow: withPlayers(['michi-pichler']), registry: off });
      expect(screen.getByRole('button', { name: 'Michi Pichler' })).toBeInTheDocument();
    });

    it('does not suggest a player who is already in the gameshow', async () => {
      const user = userEvent.setup();
      renderEditor({ gameshow: withPlayers(['michi-huber']), registry });
      await user.type(comboInput(), 'michi');
      const items = Array.from(document.querySelectorAll('.players-combobox-item:not(.players-combobox-create)')).map(el => el.textContent);
      expect(items).toEqual(['Michi Pichler']);
    });

    it('says so when Enter is pressed on a player already in the gameshow', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderEditor({ gameshow: withPlayers(['anna-mueller']), registry, onChange });
      await user.type(comboInput(), 'anna müller{Enter}');
      expect(screen.getByText('„Anna Müller“ ist bereits in dieser Gameshow.')).toBeInTheDocument();
      expect(onChange).not.toHaveBeenCalled();
    });

    it('offers to create an unknown name with a prefilled first/last-name form', async () => {
      const user = userEvent.setup();
      const onCreatePlayer = vi.fn(() => null);
      renderEditor({ gameshow: withPlayers([]), registry, onCreatePlayer });
      await user.type(comboInput(), 'jo van berg');
      await user.click(screen.getByRole('button', { name: '+ „jo van berg“ neu anlegen' }));
      expect(screen.getByLabelText('Vorname')).toHaveValue('Jo');
      expect(screen.getByLabelText('Nachname')).toHaveValue('Van Berg');
      // The nickname starts empty (it falls back to the first name).
      expect(screen.getByLabelText('Spitzname')).toHaveValue('');
      expect(screen.getByLabelText('Spitzname')).toHaveAttribute('placeholder', 'Spitzname (Jo)');
      await user.clear(screen.getByLabelText('Nachname'));
      await user.type(screen.getByLabelText('Nachname'), 'van Berg');
      await user.type(screen.getByLabelText('Spitzname'), 'Jojo');
      await user.click(screen.getByRole('button', { name: 'Anlegen' }));
      expect(onCreatePlayer).toHaveBeenCalledWith('Jo', 'van Berg', 'Jojo');
      expect(screen.queryByLabelText('Vorname')).not.toBeInTheDocument();
    });

    it('keeps the create form open with the error when creation is refused', async () => {
      const user = userEvent.setup();
      const onCreatePlayer = vi.fn(() => 'Vor- und Nachname sind Pflichtfelder.');
      renderEditor({ gameshow: withPlayers([]), registry, onCreatePlayer });
      await user.type(comboInput(), 'Lena{Enter}');
      expect(screen.getByLabelText('Nachname')).toHaveValue('');
      await user.click(screen.getByRole('button', { name: 'Anlegen' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Vor- und Nachname sind Pflichtfelder.');
      expect(screen.getByLabelText('Vorname')).toBeInTheDocument();
    });

    it('does not offer to create a name the registry already has', async () => {
      const user = userEvent.setup();
      renderEditor({ gameshow: withPlayers([]), registry });
      await user.type(comboInput(), 'Anna Müller');
      expect(screen.queryByText(/neu anlegen/)).not.toBeInTheDocument();
    });

    it('removes the last player on Backspace in the empty input', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      renderEditor({ gameshow: withPlayers(['anna-mueller', 'michi-huber']), registry, onChange });
      await user.click(comboInput());
      await user.keyboard('{Backspace}');
      expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ players: ['anna-mueller'] }));
    });

    it('opens the player lightbox when a chip is clicked', async () => {
      const user = userEvent.setup();
      const opened: string[] = [];
      const stop = onOpenPlayer(id => opened.push(id));
      renderEditor({ gameshow: withPlayers(['michi-huber']), registry, allGameshows: { gs1: withPlayers(['michi-huber']) } });
      await user.click(screen.getByRole('button', { name: 'Michi Huber' }));
      expect(opened).toEqual(['michi-huber']);
      stop();
    });
  });

  // ── Collapse / expand ─────────────────────────────────────────────────────

  it('hides the body when collapsed but keeps the header visible', () => {
    renderEditor({ expanded: false });
    // Header controls stay visible.
    expect(screen.getByText('My Gameshow')).toBeInTheDocument();
    expect(screen.getByTitle('Gameshow löschen')).toBeInTheDocument();
    // Body is hidden: no players row, no add-game combobox, no ID meta line.
    expect(screen.queryByText('Spieler')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Spiel hinzufügen...')).not.toBeInTheDocument();
    expect(screen.queryByText('gs1')).not.toBeInTheDocument();
  });

  it('shows a game-count chip in the header when collapsed', () => {
    renderEditor({ expanded: false });
    expect(screen.getByText(/2 Spiele/)).toBeInTheDocument();
  });

  it('shows the body (players row) when expanded', () => {
    renderEditor({ expanded: true });
    expect(screen.getByText('Spieler')).toBeInTheDocument();
  });

  it('renders an "ausklappen" toggle when collapsed and "einklappen" when expanded', () => {
    const { unmount } = renderEditor({ expanded: false });
    expect(screen.getByRole('button', { name: 'Gameshow ausklappen' })).toBeInTheDocument();
    unmount();
    renderEditor({ expanded: true });
    expect(screen.getByRole('button', { name: 'Gameshow einklappen' })).toBeInTheDocument();
  });

  it('calls onToggleExpand when the disclosure chevron is clicked', async () => {
    const onToggleExpand = vi.fn();
    const user = userEvent.setup();
    renderEditor({ expanded: false, onToggleExpand });
    await user.click(screen.getByRole('button', { name: 'Gameshow ausklappen' }));
    expect(onToggleExpand).toHaveBeenCalledOnce();
  });

  // ── Planning overview: archive instance is always hidden ──────────────────

  it('hides the archive instance row in Planung even when other instances have questions', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['v1', 'archive'], isSingleInstance: false, questionCounts: { v1: 5, archive: 2 } },
    ]);
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: '▼ Planung' }));
    await waitFor(() => expect(screen.getByText('v1')).toBeInTheDocument());
    expect(screen.queryByText('archive')).not.toBeInTheDocument();
  });

  it('hides the archive instance row in Planung even when it is the only instance (fallback case)', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['archive'], isSingleInstance: false, questionCounts: { archive: 2 } },
    ]);
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: '▼ Planung' }));
    await waitFor(() => expect(screen.getByText('Keine Spiele gefunden')).toBeInTheDocument());
  });

  it('still adds a game directly via the "Spiel hinzufügen" picker when archive is its only instance', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['archive'], isSingleInstance: false, questionCounts: { archive: 2 } },
    ]);
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] }, onChange });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    const addInput = screen.getByPlaceholderText('Spiel hinzufügen...');
    await user.click(addInput);
    await waitFor(() => expect(screen.getByText('Quiz 1')).toBeInTheDocument());
    fireEvent.mouseDown(screen.getByText('Quiz 1'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ gameOrder: ['quiz-1/archive'] })
    );
  });

  // ── Disabled games/instances (specs/game-disable.md) ──────────────────────

  it('hides a file-disabled game from the "Spiel hinzufügen" picker', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'good', type: 'simple-quiz', title: 'Good Game', instances: [], isSingleInstance: true, questionCount: 3 },
      { fileName: 'bad', type: 'simple-quiz', title: 'Bad Game', instances: [], isSingleInstance: true, questionCount: 3, disabled: true },
    ]);
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await user.click(screen.getByPlaceholderText('Spiel hinzufügen...'));
    await waitFor(() => expect(screen.getByText('Good Game')).toBeInTheDocument());
    expect(screen.queryByText('Bad Game')).not.toBeInTheDocument();
  });

  it('hides a file-disabled game from the Planung overview', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'good', type: 'simple-quiz', title: 'Good Game', instances: [], isSingleInstance: true, questionCount: 3 },
      { fileName: 'bad', type: 'simple-quiz', title: 'Bad Game', instances: [], isSingleInstance: true, questionCount: 3, disabled: true },
    ]);
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: '▼ Planung' }));
    await waitFor(() => expect(screen.getByText('Good Game')).toBeInTheDocument());
    expect(screen.queryByText('Bad Game')).not.toBeInTheDocument();
  });

  it('hides a disabled instance from Planung but keeps its enabled sibling', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['v1', 'v2'], isSingleInstance: false, questionCounts: { v1: 5, v2: 3 }, disabledInstances: ['v1'] },
    ]);
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] } });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: '▼ Planung' }));
    await waitFor(() => expect(screen.getByText('v2')).toBeInTheDocument());
    expect(screen.queryByText('v1')).not.toBeInTheDocument();
  });

  it('adds the first ENABLED instance when a multi-instance game is picked', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'quiz-1', type: 'simple-quiz', title: 'Quiz 1', instances: ['v1', 'v2'], isSingleInstance: false, questionCounts: { v1: 5, v2: 3 }, disabledInstances: ['v1'] },
    ]);
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderEditor({ gameshow: { name: 'Show', gameOrder: [] }, onChange });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await user.click(screen.getByPlaceholderText('Spiel hinzufügen...'));
    await waitFor(() => expect(screen.getByText('Quiz 1')).toBeInTheDocument());
    fireEvent.mouseDown(screen.getByText('Quiz 1'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ gameOrder: ['quiz-1/v2'] })
    );
  });

  it('still shows a "Deaktiviert" marker on an existing row that references a disabled game', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'bad', type: 'simple-quiz', title: 'Bad Game', instances: [], isSingleInstance: true, questionCount: 3, disabled: true },
    ]);
    renderEditor({ gameshow: { name: 'Show', gameOrder: ['bad'] } });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    // Title still resolves for the referenced-but-disabled game.
    await waitFor(() => expect(screen.getByText('Deaktiviert')).toBeInTheDocument());
    expect(screen.getByDisplayValue('Bad Game')).toBeInTheDocument();
  });

  it('shows "Ohne Wertung" alone, never alongside "Eigene Wertung", for a game unscorable at this team count', async () => {
    // wer-kennt-mehr/count-penalty is head-to-head only (2 teams) — at 4 teams it's
    // already unscorable, so per-correct-answer's "keeps its own scoring" badge
    // would contradict that ("doesn't score" next to "scores its own way"). Only
    // "Ohne Wertung" should show. See specs/point-system.md.
    mockFetchGames.mockResolvedValue([
      {
        fileName: 'wkm', type: 'wer-kennt-mehr', title: 'Wer kennt mehr', instances: ['v1'],
        isSingleInstance: false, questionCounts: { v1: 5 }, scoringModes: { v1: 'count-penalty' },
      },
    ]);
    renderEditor({
      gameshow: { name: 'Show', gameOrder: ['wkm/v1'], teamCount: 4, pointMode: 'per-correct-answer' },
    });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('Ohne Wertung')).toBeInTheDocument());
    expect(screen.queryByText('Eigene Wertung')).not.toBeInTheDocument();
  });

  it('shows "Eigene Wertung" for a no-tally game that IS scorable at this team count', async () => {
    mockFetchGames.mockResolvedValue([
      { fileName: 'bq', type: 'bet-quiz', title: 'Bet Quiz', instances: [], isSingleInstance: true, questionCount: 5 },
    ]);
    renderEditor({
      gameshow: { name: 'Show', gameOrder: ['bq'], teamCount: 2, pointMode: 'per-correct-answer' },
    });
    await waitFor(() => expect(mockFetchGames).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText('Eigene Wertung')).toBeInTheDocument());
    expect(screen.queryByText('Ohne Wertung')).not.toBeInTheDocument();
  });
});

