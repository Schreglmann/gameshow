import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getStableSeed,
  getPlayOrder,
  setPlayOrder,
  getHighWater,
  noteHighWater,
  clearPlaythroughStore,
  hydratePlaythroughStore,
  parseSnapshot,
  setShowPosition,
  noteShowPhase,
  getShowPosition,
  peekBootResume,
  bootResumePhase,
  bootResumeCursor,
  clearBootResume,
  resumeOfferFor,
  peekResumeOffer,
  clearResumeOffer,
  acceptResumeOffer,
  DECK_SESSION_KEY,
} from '@/utils/gamePlaythroughStore';
import { reconcileOrder } from '@/utils/questionOrder';

describe('gamePlaythroughStore', () => {
  beforeEach(() => {
    clearPlaythroughStore();
  });

  it('returns the same seed for the same gameId and only generates once', () => {
    const gen = vi.fn(() => 12345);
    const first = getStableSeed('georgs-quiz/v1', gen);
    const second = getStableSeed('georgs-quiz/v1', () => 99999);
    expect(first).toBe(12345);
    expect(second).toBe(12345); // second gen ignored — stored seed reused
    expect(gen).toHaveBeenCalledTimes(1);
  });

  it('generates independent seeds for different gameIds', () => {
    const a = getStableSeed('game-a', () => 1);
    const b = getStableSeed('game-b', () => 2);
    expect(a).toBe(1);
    expect(b).toBe(2);
  });

  it('clearPlaythroughStore forgets stored seeds', () => {
    getStableSeed('game-a', () => 1);
    clearPlaythroughStore();
    const regen = getStableSeed('game-a', () => 42);
    expect(regen).toBe(42); // regenerated after clear
  });

  describe('play order', () => {
    const questions = [{ question: 'Beispiel' }, { question: 'A' }, { question: 'B' }];

    it('has no order before the first deal', () => {
      expect(getPlayOrder('game-a', () => 1)).toBeNull();
    });

    it('stores and returns the reconciled order', () => {
      const seed = getStableSeed('game-a', () => 1);
      const order = reconcileOrder(null, questions, { seed, randomize: true });
      setPlayOrder('game-a', order);
      expect(getPlayOrder('game-a', () => 1)).toBe(order);
    });

    it('keeps orders independent per gameId', () => {
      const order = reconcileOrder(null, questions, { seed: getStableSeed('game-a', () => 1) });
      setPlayOrder('game-a', order);
      expect(getPlayOrder('game-b', () => 2)).toBeNull();
    });

    it('survives a remount, so back-navigation replays the same deck', () => {
      const seed = getStableSeed('game-a', () => 1);
      const order = reconcileOrder(null, questions, { seed, randomize: true });
      setPlayOrder('game-a', order);
      // A remount re-reads rather than re-dealing.
      expect(getPlayOrder('game-a', () => 999)).toBe(order);
    });

    it('is forgotten on clear', () => {
      setPlayOrder('game-a', reconcileOrder(null, questions, { seed: getStableSeed('game-a', () => 1) }));
      clearPlaythroughStore();
      expect(getPlayOrder('game-a', () => 1)).toBeNull();
    });

    it('ignores a write for a game that was never seeded', () => {
      setPlayOrder('ghost', reconcileOrder(null, questions, { seed: 1 }));
      expect(getPlayOrder('ghost', () => 1)).toBeNull();
    });
  });

  describe('high-water mark', () => {
    it('starts at zero and only ever rises', () => {
      getStableSeed('game-a', () => 1);
      expect(getHighWater('game-a')).toBe(0);
      noteHighWater('game-a', 3);
      noteHighWater('game-a', 1); // back-navigation must not lower it
      expect(getHighWater('game-a')).toBe(3);
    });

    it('reports zero for an unknown game', () => {
      expect(getHighWater('never-played')).toBe(0);
    });
  });

  // sessionStorage persistence + the reload-resume token. See specs/crash-recovery.md.
  describe('persistence across a reload', () => {
    const questions = [{ question: 'Beispiel' }, { question: 'A' }, { question: 'B' }, { question: 'C' }];

    /** Simulates a reload: module state is rebuilt from sessionStorage only. */
    function reload() {
      hydratePlaythroughStore();
    }

    it('restores seed, order, high-water and cursor', () => {
      const seed = getStableSeed('game-a', () => 777);
      const order = reconcileOrder(null, questions, { seed, randomize: true });
      setPlayOrder('game-a', order);
      noteHighWater('game-a', 3);
      noteHighWater('game-a', 2);
      reload();
      expect(getStableSeed('game-a', () => 1)).toBe(777);
      expect(getPlayOrder('game-a', () => 1)).toEqual(order);
      expect(getHighWater('game-a')).toBe(3);
    });

    it('restarts the current game at its title screen, keeping its order', () => {
      const seed = getStableSeed('game-a', () => 777);
      const order = reconcileOrder(null, questions, { seed, randomize: true });
      setPlayOrder('game-a', order);
      getStableSeed('game-b', () => 42);
      noteHighWater('game-b', 3);
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      noteHighWater('game-a', 2);
      reload();
      expect(peekBootResume()).toBeNull();
      expect(getShowPosition()).toEqual({ gameIndex: 4, gameId: 'game-a', phase: 'landing' });
      expect(getHighWater('game-a')).toBe(0);
      expect(getStableSeed('game-a', () => 1)).toBe(777);
      expect(getPlayOrder('game-a', () => 1)).toEqual(order);
      expect(getHighWater('game-b')).toBe(3);
    });

    it('offers the question the reload happened on', () => {
      const seed = getStableSeed('game-a', () => 1);
      setPlayOrder('game-a', reconcileOrder(null, questions, { seed }));
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      noteHighWater('game-a', 3);
      noteHighWater('game-a', 2);
      reload();
      expect(resumeOfferFor(4)).toEqual({ gameIndex: 4, gameId: 'game-a', phase: 'game', cursor: 2, highWater: 3 });
      expect(resumeOfferFor(5)).toBeNull();
    });

    it('offers the award screen', () => {
      getStableSeed('game-a', () => 1);
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'points');
      reload();
      expect(resumeOfferFor(4)).toMatchObject({ phase: 'points', cursor: null });
    });

    it('has no cursor for a game without a question order', () => {
      setShowPosition(4, 'quizjagd');
      noteShowPhase(4, 'game');
      reload();
      expect(resumeOfferFor(4)).toMatchObject({ phase: 'game', cursor: null });
    });

    it('makes no offer for a reload on the title or rules screen', () => {
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'rules');
      reload();
      expect(peekResumeOffer()).toBeNull();
      expect(getShowPosition()?.phase).toBe('landing');
    });

    it('keeps the offer across a second reload on the title screen', () => {
      const seed = getStableSeed('game-a', () => 1);
      setPlayOrder('game-a', reconcileOrder(null, questions, { seed }));
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      noteHighWater('game-a', 2);
      reload();
      reload();
      expect(resumeOfferFor(4)).toMatchObject({ phase: 'game', cursor: 2 });
    });

    it('drops the offer once the title screen is left', () => {
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      reload();
      expect(peekResumeOffer()).not.toBeNull();
      noteShowPhase(4, 'rules');
      expect(peekResumeOffer()).toBeNull();
      reload();
      expect(peekResumeOffer()).toBeNull();
    });

    it('drops the offer when the show moves to another game', () => {
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      reload();
      setShowPosition(4, 'game-a'); // live refresh of the same game keeps it
      expect(peekResumeOffer()).not.toBeNull();
      setShowPosition(5, 'game-b');
      expect(peekResumeOffer()).toBeNull();
    });

    it('clearResumeOffer drops it for good', () => {
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      reload();
      clearResumeOffer();
      reload();
      expect(peekResumeOffer()).toBeNull();
    });

    it('accepting the offer arms the resume token and restores the high-water mark', () => {
      const seed = getStableSeed('game-a', () => 1);
      setPlayOrder('game-a', reconcileOrder(null, questions, { seed }));
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      noteHighWater('game-a', 3);
      noteHighWater('game-a', 2);
      reload();
      expect(acceptResumeOffer(5)).toBeNull();
      expect(acceptResumeOffer(4)).toMatchObject({ phase: 'game', cursor: 2 });
      expect(peekResumeOffer()).toBeNull();
      expect(peekBootResume()).toEqual({ gameIndex: 4, gameId: 'game-a', phase: 'game', cursor: 2 });
      expect(bootResumePhase(4)).toBe('game');
      expect(bootResumeCursor('game-a')).toBe(2);
      expect(bootResumeCursor('game-b')).toBeNull();
      expect(getHighWater('game-a')).toBe(3);
      expect(acceptResumeOffer(4)).toBeNull();
    });

    it('has no cursor to resume outside the game phase', () => {
      getStableSeed('game-a', () => 1);
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'points');
      reload();
      acceptResumeOffer(4);
      expect(bootResumePhase(4)).toBe('points');
      expect(bootResumeCursor('game-a')).toBeNull();
    });

    it('clearBootResume drops the token but keeps the saved state', () => {
      setShowPosition(1, 'game-a');
      noteShowPhase(1, 'game');
      reload();
      acceptResumeOffer(1);
      clearBootResume();
      expect(peekBootResume()).toBeNull();
      expect(getShowPosition()).toEqual({ gameIndex: 1, gameId: 'game-a', phase: 'landing' });
    });

    it('a new game starts at landing, the same game keeps its phase', () => {
      setShowPosition(1, 'game-a');
      noteShowPhase(1, 'game');
      setShowPosition(1, 'game-a');
      expect(getShowPosition()?.phase).toBe('game');
      setShowPosition(2, 'game-b');
      expect(getShowPosition()?.phase).toBe('landing');
    });

    it('ignores a phase for a game that is not the current position', () => {
      setShowPosition(1, 'game-a');
      noteShowPhase(2, 'points');
      expect(getShowPosition()?.phase).toBe('landing');
    });

    it('starts empty when there is nothing stored', () => {
      reload();
      expect(peekBootResume()).toBeNull();
      expect(getShowPosition()).toBeNull();
    });

    it('survives corrupt storage', () => {
      sessionStorage.setItem('show:playthrough', '{nope');
      expect(() => reload()).not.toThrow();
      expect(peekBootResume()).toBeNull();
    });

    it('drops malformed entries and positions', () => {
      const snap = parseSnapshot(JSON.stringify({
        entries: [['ok', { seed: 5, order: null, highWater: 2, cursor: 1 }], ['bad', { seed: 'x' }], 'junk'],
        position: { gameIndex: -1, gameId: 'ok', phase: 'game' },
      }));
      expect([...snap.entries.keys()]).toEqual(['ok']);
      expect(snap.position).toBeNull();
      expect(parseSnapshot(JSON.stringify({ position: { gameIndex: 0, gameId: 'ok', phase: 'warp' } })).position).toBeNull();
    });

    it('a cleared localStorage deals new orders on the next reload', () => {
      const seed = getStableSeed('game-a', () => 777);
      setPlayOrder('game-a', reconcileOrder(null, questions, { seed, randomize: true }));
      setShowPosition(4, 'game-a');
      noteShowPhase(4, 'game');
      localStorage.clear();
      reload();
      expect(getStableSeed('game-a', () => 1)).toBe(1);
      expect(getPlayOrder('game-a', () => 1)).toBeNull();
      expect(getShowPosition()).toBeNull();
      expect(peekResumeOffer()).toBeNull();
      expect(localStorage.getItem(DECK_SESSION_KEY)).toBeTruthy();
    });

    it('a snapshot from another deck session is discarded', () => {
      getStableSeed('game-a', () => 777);
      localStorage.setItem(DECK_SESSION_KEY, 'other-session');
      reload();
      expect(getStableSeed('game-a', () => 1)).toBe(1);
    });

    it('a cleared localStorage deals new orders from the next game on, without a reload', () => {
      getStableSeed('game-a', () => 777);
      getStableSeed('game-b', () => 888);
      setShowPosition(1, 'game-a');
      localStorage.clear();
      // The running game is never re-dealt by a live refresh…
      setShowPosition(1, 'game-a');
      expect(getStableSeed('game-a', () => 1)).toBe(777);
      // …but moving to another game starts a new deck session.
      setShowPosition(2, 'game-b');
      expect(getStableSeed('game-b', () => 2)).toBe(2);
      expect(localStorage.getItem(DECK_SESSION_KEY)).toBeTruthy();
      setShowPosition(1, 'game-a');
      expect(getStableSeed('game-a', () => 3)).toBe(3);
    });

    // Regression: in a browser whose localStorage would not keep the token, every
    // reload looked like "localStorage cleared" and discarded the snapshot, so the
    // resume offer never appeared.
    describe('when the token cannot be saved', () => {
      function blockTokenWrites() {
        const real = localStorage.setItem.bind(localStorage);
        return vi.spyOn(localStorage, 'setItem').mockImplementation((k: string, v: string) => {
          if (k === DECK_SESSION_KEY) throw new DOMException('full', 'QuotaExceededError');
          real(k, v);
        });
      }

      it('keeps the snapshot and still offers the question', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const spy = blockTokenWrites();
        try {
          const seed = getStableSeed('game-a', () => 777);
          setPlayOrder('game-a', reconcileOrder(null, questions, { seed }));
          setShowPosition(4, 'game-a');
          noteShowPhase(4, 'game');
          noteHighWater('game-a', 2);
          expect(localStorage.getItem(DECK_SESSION_KEY)).toBeNull();
          reload();
          expect(getStableSeed('game-a', () => 1)).toBe(777);
          expect(resumeOfferFor(4)).toMatchObject({ phase: 'game', cursor: 2 });
          reload();
          expect(resumeOfferFor(4)).toMatchObject({ phase: 'game', cursor: 2 });
          // Moving to another game does not wipe the decks either.
          setShowPosition(5, 'game-b');
          expect(getStableSeed('game-a', () => 1)).toBe(777);
          expect(warn).toHaveBeenCalled();
        } finally {
          spy.mockRestore();
          warn.mockRestore();
        }
      });
    });

    it('clearPlaythroughStore also clears storage', () => {
      setShowPosition(1, 'game-a');
      clearPlaythroughStore();
      reload();
      expect(getShowPosition()).toBeNull();
    });
  });
});
