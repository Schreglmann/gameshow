import { describe, it, expect, beforeEach } from 'vitest';
import { gameEditorHash, openGame } from '@/components/backend/openGame';

describe('gameEditorHash', () => {
  it('builds the game route with and without an instance', () => {
    expect(gameEditorHash('quiz')).toBe('games/quiz');
    expect(gameEditorHash('quiz', 'v2')).toBe('games/quiz/v2');
  });

  it('encodes characters that would break the hash route', () => {
    expect(gameEditorHash('a#b/c d', 'v 1#')).toBe('games/a%23b%2Fc%20d/v%201%23');
  });
});

describe('openGame', () => {
  beforeEach(() => { window.location.hash = ''; });

  it('sets the hash AdminScreen routes on', () => {
    openGame('quiz', 'v2');
    expect(window.location.hash).toBe('#games/quiz/v2');
  });
});
