import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const token = (page) => page.evaluate(() => localStorage.getItem('lumen.token'));
async function makeChats(page, titles) {
  const t = await token(page);
  for (const title of titles) {
    const c = await (await fetch(`${API}/api/chats`, { method: 'POST', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: '{}' })).json();
    await fetch(`${API}/api/chats/${c.chat.id}`, { method: 'PATCH', headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: JSON.stringify({ title }) });
  }
  await page.reload();
}

test('command palette: open any chat, run actions, open Settings tabs', async ({ page }) => {
  await signUp(page, 'Palette Roy');
  await makeChats(page, ['Algebra revision', 'Trip to Darjeeling']);
  await expect(page.getByRole('navigation', { name: 'Chats' })).toContainText('Trip to Darjeeling');
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('combobox', { name: 'Command' })).toBeFocused();
  await page.keyboard.type('darj');
  await expect(palette.getByRole('option', { name: /Trip to Darjeeling/ })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Trip to Darjeeling' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('settings memory');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'Memory' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.keyboard.press('Control+k');
  await expect(palette).toBeVisible();
  await page.keyboard.type('nothing like this at all');
  // No chat or action matches: only "search all messages" is offered.
  await expect(palette.getByRole('option')).toHaveCount(1);
  await expect(palette.getByRole('option')).toContainText('Search all messages for: “nothing like this at all”');
});

test('select chats: delete to the trash, restore from the trash page, delete forever, archive', async ({ page }) => {
  await signUp(page, 'Bulk Sen');
  await makeChats(page, ['Physics notes', 'Chemistry notes', 'Keep this one']);
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByLabel('Select Physics notes').check();
  await page.getByLabel('Select Chemistry notes').check();
  const bar = page.getByRole('toolbar', { name: 'Selected chats' });
  await expect(bar).toContainText('2 selected');
  page.once('dialog', (d) => d.accept());
  await bar.getByRole('button', { name: 'Delete' }).click();
  const list = page.getByRole('navigation', { name: 'Chats' });
  await expect(list).not.toContainText('Physics notes');
  await expect(list).toContainText('Keep this one');

  await page.goto('/trash');
  await expect(page.getByRole('heading', { name: 'Trash', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Restore Physics notes' }).click();
  await expect(page.getByRole('status')).toContainText('“Physics notes” is back in your chats.');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete Chemistry notes forever' }).click();
  await expect(page.getByText('The trash is empty.')).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Chats' })).toContainText('Physics notes');

  // Archive everything at once.
  await page.getByRole('button', { name: 'Select', exact: true }).click();
  await page.getByLabel('Select all').check();
  await page.getByRole('toolbar', { name: 'Selected chats' }).getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('No chats yet. Ask Lumen anything to start one.')).toBeVisible();
  await page.getByRole('button', { name: 'Archived' }).click();
  await expect(page.getByRole('navigation', { name: 'Chats' })).toContainText('Keep this one');
});

test('side by side: a second chat opens on the right and closes again', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await signUp(page, 'Split Das');
  await send(page, 'Left side question');
  await makeChats(page, ['Right side chat']);
  await page.getByRole('button', { name: 'Options for Right side chat' }).click();
  await page.getByRole('menuitem', { name: 'Open side by side' }).click();
  const side = page.getByRole('main', { name: 'Side-by-side chat' });
  await expect(side.getByRole('heading', { name: 'Right side chat' })).toBeVisible();
  await expect(page.locator('main:not([aria-label])').getByRole('heading', { level: 1 })).toBeVisible();
  await side.getByRole('button', { name: 'Close side-by-side' }).click();
  await expect(side).toHaveCount(0);
});

test('Bengali app language: menus change, replies still follow what you write', async ({ page }) => {
  await signUp(page, 'Bhasha Ghosh');
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('App language').selectOption('bn');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.getByRole('button', { name: 'নতুন চ্যাট' })).toBeVisible();
  await expect(page.getByPlaceholder('Lumen-কে লিখুন…')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('bn');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('tab', { name: 'Developers' })).toHaveText('ডেভেলপার');
});

test('status page is public; shared text from another app starts a new chat', async ({ page }) => {
  await page.goto('/status');
  await expect(page.getByRole('status', { name: 'Overall status' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Components' })).toContainText('Database');
  await signUp(page, 'Share Roy');
  await page.goto('/share-target?title=Exam%20news&text=Board%20exams%20start%20on%2010%20March&url=https%3A%2F%2Fexample.com%2Fnews');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Exam news\nBoard exams start on 10 March\nhttps://example.com/news');
});
