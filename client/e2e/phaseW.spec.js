// Phase W in the browser: kids mode (PIN, bedtime story, locked screens), simple mode for elders,
// exam-day mode (countdown, checklist, revision sheet, banner).
import { test, expect } from '@playwright/test';
import { signUp } from './helpers.js';

const local = (minutes) => {
  const d = new Date(Date.now() + minutes * 60_000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

test('kids mode: a parent PIN, kid starters and a bedtime story; settings hidden; the PIN to leave', async ({ page }) => {
  await signUp(page, 'Mita Das');
  await page.goto('/modes?tab=kids');
  const kids = page.getByRole('region', { name: 'Kids mode' });
  await kids.getByLabel('Choose a PIN').fill('2468');
  await kids.getByLabel('PIN again').fill('2468');
  await kids.getByRole('button', { name: 'Start kids mode' }).click();
  await expect(page.getByLabel('Current mode')).toContainText('🧸 Kids mode');
  await expect(page.getByRole('tab')).toHaveText([/🧸 Kids/, /🌙 Stories/]);

  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Kids mode' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Why is the sky blue? 🌈' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Settings' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Community' })).toHaveCount(0);

  await page.getByRole('status', { name: 'Kids mode' }).getByRole('link', { name: 'Bedtime story' }).click();
  await page.getByLabel('What is it about').fill('a little elephant who is afraid of the dark');
  await page.getByLabel("Child's name").fill('Tutun');
  await page.getByRole('button', { name: '✨ Make the story' }).click();
  const story = page.getByRole('article', { name: 'Story' });
  await expect(story).toContainText('Haathi and the Night Lamp');
  await expect(story).toContainText('Good night, Haathi.');
  await expect(page.getByRole('region', { name: 'My stories' })).toContainText('Haathi and the Night Lamp');

  await page.goto('/modes?tab=kids');
  await page.getByLabel('Parent PIN').fill('1111');
  await page.getByRole('button', { name: 'Leave kids mode' }).click();
  await expect(page.getByRole('region', { name: 'Kids mode' }).getByRole('alert')).toHaveText('Wrong PIN. 4 tries left.');
  await page.getByLabel('Parent PIN').fill('2468');
  await page.getByRole('button', { name: 'Leave kids mode' }).click();
  await expect(page.getByLabel('Current mode')).toContainText('No special mode');
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
});

test('simple mode: big text, a big tap-and-speak button, simple starters; switched off again', async ({ page }) => {
  await signUp(page, 'Nirmala Sen');
  await page.goto('/modes?tab=simple');
  await page.getByRole('button', { name: 'Start simple mode' }).click();
  await expect(page.getByLabel('Current mode')).toContainText('👵 Simple mode');
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Tap and speak' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'How do I make a video call on WhatsApp?' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe('20px');
  expect(await page.evaluate(() => document.documentElement.classList.contains('large-touch'))).toBe(true);
  await page.goto('/modes?tab=simple');
  await page.getByRole('button', { name: 'Switch off simple mode' }).click();
  await expect(page.getByLabel('Current mode')).toContainText('No special mode');
  expect(await page.evaluate(() => document.documentElement.style.fontSize)).toBe('16px');
});

test('exam day: a countdown, a checklist, a revision sheet and the banner in chat', async ({ page }) => {
  await signUp(page, 'Riya Pal');
  await page.goto('/modes?tab=exam');
  await page.getByLabel('Exam name').fill('WBCHSE Physics');
  await page.getByLabel('Starts at').fill(local(125));
  await page.getByLabel('Leave at').fill(local(65));
  await page.getByLabel('Topics').fill('Optics, Current electricity');
  await page.getByRole('button', { name: 'Start exam-day mode' }).click();
  await expect(page.getByRole('region', { name: 'Countdown' })).toContainText(/in 2 h( \d+ min)?/);
  const list = page.getByRole('region', { name: 'Checklist' });
  await expect(list).toContainText('(0/7)');
  await list.getByLabel('Admit card / hall ticket').check();
  await expect(list).toContainText('(1/7)');
  const sheet = page.getByRole('region', { name: 'Revision sheet' });
  await sheet.getByRole('button', { name: 'Make my sheet' }).click();
  await expect(sheet).toContainText("Snell's law");
  await expect(page.getByRole('region', { name: 'Breathe' })).toBeVisible();

  await page.goto('/');
  const banner = page.getByRole('status', { name: 'Exam day' });
  await expect(banner).toContainText(/WBCHSE Physics in 2 h/);
  await expect(banner.getByRole('link', { name: /Checklist 1\/7/ })).toBeVisible();

  await page.goto('/modes?tab=exam');
  await page.getByRole('button', { name: 'Switch off exam-day mode' }).click();
  await expect(page.getByLabel('Current mode')).toContainText('No special mode');
});
