import { test, expect } from '@playwright/test';

// Spec: specs/games/film-stripe.md
test.describe('Game type: film-stripe (Filmstreifen)', () => {
  test.fixme('a film opens with its colour stripe only', async () => {
    // TODO
    expect(true).toBe(true);
  });

  test.fixme('the host advance reveals the film title and the poster', async () => {
    // TODO
  });

  test.fixme('after the reveal, hovering a colour shows its frame large; before it, nothing', async () => {
    // TODO
  });

  test.fixme('a film without a computed stripe shows a notice and can still be revealed', async () => {
    // TODO
  });
});
