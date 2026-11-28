import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const apiCall = (page, method, path, body) => page.evaluate(async ([m, p, b, base]) => {
  const res = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('lumen.token')}` }, body: b ? JSON.stringify(b) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}, [method, path, body, API]);

async function pickMode(page, label, fill = async () => {}) {
  await page.getByRole('button', { name: 'Chat mode' }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat mode' });
  await dialog.getByRole('radio', { name: new RegExp(label) }).click();
  await fill(dialog);
  await dialog.getByRole('button', { name: 'Use this mode' }).click();
  await expect(dialog).toHaveCount(0);
}

test('exam mode on a new chat: kept when the chat is created and after a reload', async ({ page }) => {
  await signUp(page);
  await pickMode(page, 'Exam prep', async (d) => { await d.getByLabel('Board').selectOption('WBBSE'); await d.getByLabel('Marks').selectOption('10'); });
  await expect(page.getByLabel('Chat mode in use')).toHaveText('📝 Exam prep · WBBSE · 10 marks');
  await send(page, 'Describe the water cycle');
  await page.reload();
  await expect(page.getByLabel('Chat mode in use')).toHaveText('📝 Exam prep · WBBSE · 10 marks');
  // Devil's advocate is per chat and saved.
  await page.getByRole('button', { name: "Devil's advocate" }).click();
  await expect(page.getByRole('button', { name: "Devil's advocate" })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('button', { name: "Devil's advocate" })).toHaveAttribute('aria-pressed', 'true');
});

test('story builder: three choices as buttons; picking one continues the story', async ({ page }) => {
  await signUp(page);
  await pickMode(page, 'Story builder', async (d) => { await d.getByLabel('Genre').fill('mystery'); });
  await send(page, 'Start a story about Mitu');
  const choices = page.getByRole('group', { name: 'What happens next?' }).last();
  await expect(choices.getByRole('button')).toHaveCount(3);
  await choices.getByRole('button', { name: /Open the door/ }).click();
  await expect(page.locator('.whitespace-pre-wrap', { hasText: 'Open the door' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Regenerate' })).toHaveCount(2);
  // Only the latest step's choices can be clicked.
  await expect(page.getByRole('group', { name: 'What happens next?' }).first().getByRole('button').first()).toBeDisabled();
});

test('writing feedback is shown on my own text; a recipe scales to servings', async ({ page }) => {
  await signUp(page);
  await pickMode(page, 'Writing feedback');
  await send(page, 'I has went to the market yesterday and buyed apples.');
  const fb = page.getByLabel('Writing feedback');
  await expect(fb).toContainText('6/10');
  await expect(fb.getByLabel('Your text with comments').locator('mark')).toContainText('I has went');
  await expect(fb).toContainText('Use "I went".');

  await page.getByRole('button', { name: 'New chat' }).click();
  await pickMode(page, 'Recipe helper', async (d) => { await d.getByLabel('Diet').selectOption('veg'); });
  await send(page, 'What can I cook with rice and dal?');
  const recipe = page.getByLabel('Recipe');
  await expect(recipe.getByLabel('Ingredients')).toContainText('200 g rice');
  await expect(recipe.getByLabel('Ingredients')).toContainText('salt (to taste)');
  await recipe.getByRole('button', { name: 'More servings' }).click();
  await expect(recipe.getByLabel('Servings', { exact: true })).toHaveText('3 servings');
  await expect(recipe.getByLabel('Ingredients')).toContainText('300 g rice');
  await expect(recipe.getByLabel('Ingredients')).toContainText('150 g moong dal');
});

test('roleplay practice: End & score shows a score and tips, kept with the chat', async ({ page }) => {
  await signUp(page);
  await pickMode(page, 'Roleplay practice', async (d) => { await d.getByLabel('Situation').selectOption('job_interview'); });
  await send(page, 'Hello, I am ready for the interview.');
  await send(page, 'I built a small expense tracker in Node.');
  await page.getByRole('button', { name: '🏁 End & score' }).click();
  const score = page.getByRole('region', { name: 'Your score' });
  await expect(score).toContainText('7.5/10');
  await expect(score).toContainText('Give one example from a project');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Your score' })).toContainText('7.5/10');
});

test('persona duel: two answers side by side', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Persona duel' }).click();
  const duel = page.getByRole('dialog', { name: 'Persona duel' });
  await expect(duel.getByLabel('First persona')).toHaveValue('builtin:tutor');
  await duel.getByLabel('Duel question').fill('How do I start learning DSA?');
  await duel.getByRole('button', { name: 'Ask both' }).click();
  await expect(duel.getByRole('region', { name: 'Answer from Study Tutor' })).toContainText('Tutor: let us break it into steps.');
  await expect(duel.getByRole('region', { name: 'Answer from Lumen' })).toContainText('Test reply');
});

test('share a persona by link; someone else adds a copy; emoji setting is saved', async ({ page, browser }) => {
  await signUp(page);
  await apiCall(page, 'POST', '/api/personas', { name: 'Physics Didi', emoji: '⚛️', instructions: 'Explain physics with Kolkata examples.' });
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Emoji in replies').selectOption('none');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.getByRole('tab', { name: 'Personas' }).click();
  await page.getByRole('button', { name: 'Share Physics Didi' }).click();
  const link = await page.getByLabel('Share link for Physics Didi').inputValue();
  expect(link).toMatch(/\/persona\/[\w-]{16}$/);

  const other = await browser.newContext();
  const friend = await other.newPage();
  await friend.goto(link);
  await expect(friend.getByLabel('Shared persona')).toContainText('Physics Didi');
  await expect(friend.getByLabel('Shared persona')).toContainText('shared by Asha');
  await expect(friend.getByRole('link', { name: 'Log in' })).toBeVisible();
  await signUp(friend, 'Ravi Sen');
  await friend.goto(link);
  await friend.getByRole('button', { name: 'Add to my personas' }).click();
  await expect(friend.getByRole('status')).toContainText('Added to your personas as ⚛️ Physics Didi');
  await other.close();

  await page.getByRole('button', { name: 'Stop sharing Physics Didi' }).click();
  await expect(page.getByRole('button', { name: 'Share Physics Didi' })).toBeVisible();
  const me = await apiCall(page, 'GET', '/api/me');
  expect(me.body.user.settings.emojiLevel).toBe('none');
});
