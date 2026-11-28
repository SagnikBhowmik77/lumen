import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function fromChatMenu(page, item) {
  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('menuitem', { name: item }).click();
  await page.waitForURL(/\/learn\?tab=/);
}

test('flashcards from a chat, then reviewed: show answer, again, got it, all done', async ({ page }) => {
  await signUp(page);
  await send(page, 'Explain the water cycle');
  await fromChatMenu(page, 'Make flashcards');
  const deck = page.getByRole('region', { name: 'Deck Water cycle cards' });
  await expect(deck).toContainText('2 cards · 2 due');
  await expect(deck).toContainText('What is evaporation?');

  await page.getByRole('tab', { name: /Review/ }).click();
  await expect(page.getByRole('tab', { name: /Review/ })).toContainText('2');
  const cardBox = page.getByLabel('Review card');
  await expect(cardBox).toContainText('What is evaporation?');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await expect(cardBox.getByLabel('Answer')).toContainText('Water turning into vapour.');
  await page.getByRole('button', { name: '↺ Again (today)' }).click();
  await expect(cardBox).toContainText('What forms clouds?');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: '✓ Got it' }).click();
  // "Again" came back at the end of the queue.
  await expect(cardBox).toContainText('What is evaporation?');
  await page.getByRole('button', { name: 'Show answer' }).click();
  await page.getByRole('button', { name: '✓ Got it' }).click();
  await expect(page.getByText('🎉 All done: 3 reviewed.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Nothing is due right now.')).toBeVisible();
});

test('quiz me from a chat: pick answers, get a score with explanations', async ({ page }) => {
  await signUp(page);
  await send(page, 'Explain the water cycle');
  await fromChatMenu(page, 'Quiz me on this chat');
  const quiz = page.getByRole('region', { name: 'Quiz Water cycle quiz' });
  await expect(quiz.getByRole('button', { name: 'Check my answers' })).toBeDisabled();
  await quiz.getByRole('radio', { name: 'Condensation' }).check();
  await quiz.getByRole('radio', { name: 'Tides' }).check();
  await quiz.getByRole('button', { name: 'Check my answers' }).click();
  await expect(quiz.getByRole('status')).toHaveText('Score: 1/2');
  await expect(quiz).toContainText('Not quite. Heat turns water to vapour.');
  await quiz.getByRole('button', { name: 'Close quiz' }).click();
  await expect(page.getByText('best 1/2')).toBeVisible();
});

test('notes & to-dos made from a chosen chat; ticking a to-do is saved', async ({ page }) => {
  await signUp(page);
  await send(page, 'Explain the water cycle');
  await page.goto('/learn?tab=notes');
  await page.getByLabel('Make from').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Make', exact: true }).click();
  const note = page.getByRole('listitem', { name: 'Notes Water cycle notes' });
  await expect(note).toContainText('Evaporation');
  await note.getByLabel('To-dos').getByText('Draw the water cycle diagram').click();
  await expect(note).toContainText('1/2 to-dos done');
  await page.reload();
  await expect(page.getByRole('listitem', { name: 'Notes Water cycle notes' })).toContainText('1/2 to-dos done');
});

test('vocabulary: add a word picked in a reply, and one typed in', async ({ page }) => {
  await signUp(page);
  await send(page, 'Say something');
  // Select "Test reply" (bold in the reply) as a person would, then let go of the mouse.
  await page.locator('[data-reply]').last().locator('strong').first().evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Add to vocabulary' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Added "test reply" to your vocabulary' })).toBeVisible();
  await page.goto('/learn?tab=vocab');
  await page.getByLabel('Word').fill('Monsoon');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const words = page.getByLabel('My words');
  await expect(words).toContainText('monsoon');
  await expect(words).toContainText('test reply');
  await expect(words).toContainText('বাংলা অর্থ');
  await page.getByRole('tab', { name: /Review/ }).click();
  await expect(page.getByLabel('Review card')).toContainText(/monsoon|test reply/);
});

test('check my working: a photo of a solution, first mistake shown', async ({ page }) => {
  await signUp(page);
  await page.goto('/learn?tab=check');
  await page.getByLabel('Photo of your working').setInputFiles({ name: 'working.png', mimeType: 'image/png', buffer: PNG });
  await page.getByLabel('The question (optional)').fill('Solve 2x + 3 = 11');
  await page.getByRole('button', { name: 'Check my working' }).click();
  const result = page.getByLabel('Solution check');
  await expect(result).toContainText('← first mistake');
  await expect(result).toContainText('Subtract 3: 2x = 8.');
  await expect(result).toContainText('Correct answer: x = 4');
});

test('focus timer: a finished focus block is saved in today\'s total', async ({ page }) => {
  await page.clock.install();
  await signUp(page);
  await page.goto('/learn?tab=focus');
  await page.getByLabel('Focus minutes').fill('1');
  await page.getByLabel('What are you working on?').fill('Physics');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.clock.runFor(30_000);
  await expect(page.getByLabel('Time left')).toHaveText(/00:(29|30|31)/);
  await page.clock.runFor(31_000);
  await expect(page.getByLabel('Focus stats')).toContainText('Today: 1 min in 1 session');
  await expect(page.getByLabel('Focus stats')).toContainText('Streak: 1 day');
  await expect(page.getByText('☕ Break')).toBeVisible();
});
