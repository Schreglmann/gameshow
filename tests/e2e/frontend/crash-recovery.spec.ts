import { test, expect, type Page } from '@playwright/test';
import { isolateShowWsState, waitForGameReady } from '../_helpers/setup';

// Spec: specs/crash-recovery.md — "Reload restarts the game", "Resume offer",
// "Fresh question order after \"Alle LocalStorage-Daten löschen\"".
//
// `GET /api/game/0` is mocked with a randomised simple-quiz so the test does not
// depend on the (encrypted) active gameshow. With ten questions the chance that a
// re-shuffle after the reload happens to reproduce the same order is negligible.
const QUESTIONS = [
  { question: 'Beispielfrage', answer: 'Beispiel' },
  ...Array.from({ length: 10 }, (_, i) => ({ question: `Frage ${String.fromCharCode(65 + i)}`, answer: `Antwort ${i + 1}` })),
];

const GAME = {
  gameId: 'e2e-crash-recovery/v1',
  currentIndex: 0,
  totalGames: 1,
  pointSystemEnabled: true,
  config: {
    type: 'simple-quiz',
    title: 'Wiederaufnahme-Test',
    rules: [],
    randomizeQuestions: true,
    questions: QUESTIONS,
  },
};

async function questionText(page: Page): Promise<string> {
  return (await page.locator('.quiz-question').first().innerText()).trim();
}

/** One question forward in simple-quiz: reveal the answer, then the next question. */
async function nextQuestion(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
}

async function playFirstQuestions(page: Page, count: number): Promise<string[]> {
  await page.keyboard.press('ArrowRight'); // landing → game (no rules)
  await expect(page.locator('.quiz-question')).toHaveText('Beispielfrage');
  const seen: string[] = [];
  for (let i = 0; i < count; i++) {
    await nextQuestion(page);
    seen.push(await questionText(page));
  }
  return seen;
}

test.describe('Crash recovery — reload restarts the game', () => {
  test.beforeEach(async ({ page }) => {
    await isolateShowWsState(page);
    await page.route('**/api/game/0', route => route.fulfill({ json: GAME }));
  });

  test('a reload restarts at the title screen and offers the question it was on', async ({ page }) => {
    await page.goto('/show/game?index=0');
    await waitForGameReady(page);
    await expect(page.locator('#landingScreen')).toBeVisible();
    const seen = await playFirstQuestions(page, 4);

    await page.reload();
    await waitForGameReady(page);

    await expect(page.locator('#landingScreen')).toBeVisible();
    const hint = page.getByTestId('resume-offer-hint');
    await expect(hint).toContainText('Seite neu geladen');
    await hint.getByRole('button', { name: 'Zurück zu Frage 4' }).click();

    // Same question, in the same order: stepping back shows the one before it.
    await expect(page.locator('.quiz-question')).toHaveText(seen[3]!);
    await expect(hint).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(250);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(250);
    await expect(page.locator('.quiz-question')).toHaveText(seen[2]!);
  });

  test('without the offer the game replays from the start in the same order', async ({ page }) => {
    await page.goto('/show/game?index=0');
    await waitForGameReady(page);
    const seen = await playFirstQuestions(page, 3);

    await page.reload();
    await waitForGameReady(page);
    await expect(page.getByTestId('resume-offer-hint')).toBeVisible();
    const replay = await playFirstQuestions(page, 3);
    expect(replay).toEqual(seen);
    await expect(page.getByTestId('resume-offer-hint')).toHaveCount(0);
  });

  test('the hint disappears after 10 s', async ({ page }) => {
    await page.goto('/show/game?index=0');
    await waitForGameReady(page);
    await playFirstQuestions(page, 1);
    await page.reload();
    await waitForGameReady(page);
    await expect(page.getByTestId('resume-offer-hint')).toBeVisible();
    await expect(page.getByTestId('resume-offer-hint')).toHaveCount(0, { timeout: 12_000 });
  });

  test('a new deck session (admin reset) deals a new order without an offer', async ({ page }) => {
    await page.goto('/show/game?index=0');
    await waitForGameReady(page);
    const seen = await playFirstQuestions(page, 4);

    // What the admin's "Alle LocalStorage-Daten löschen" does on the server.
    const res = await page.request.post('/api/backend/deck-session/reset');
    expect(res.ok()).toBe(true);
    // The open show remounts the game at its title screen…
    await expect(page.locator('#landingScreen')).toBeVisible();
    await expect(page.getByTestId('resume-offer-hint')).toHaveCount(0);
    // …and a reload does not bring the old deck or an offer back.
    await page.reload();
    await waitForGameReady(page);
    await expect(page.getByTestId('resume-offer-hint')).toHaveCount(0);
    const fresh = await playFirstQuestions(page, 4);
    expect(fresh).not.toEqual(seen);
  });

  test('a reload on the title screen stays on the title screen, without an offer', async ({ page }) => {
    await page.goto('/show/game?index=0');
    await waitForGameReady(page);
    await expect(page.locator('#landingScreen')).toBeVisible();
    await page.reload();
    await waitForGameReady(page);
    await expect(page.locator('#landingScreen')).toBeVisible();
    await expect(page.getByTestId('resume-offer-hint')).toHaveCount(0);
  });
});
