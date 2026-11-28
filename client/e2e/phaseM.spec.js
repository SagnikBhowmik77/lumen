import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const html = (page, fn) => page.evaluate(fn);
async function openTab(page, name) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name, exact: true }).click();
}
const saved = (page) => expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();

test('appearance: accent, wallpaper, festival theme, text size, readable font, bot picture and greeting — kept after reload', async ({ page }) => {
  await signUp(page);
  await openTab(page, 'Appearance');
  await page.getByRole('radio', { name: 'teal' }).click();
  await saved(page);
  await page.getByRole('radio', { name: 'Kantha stitch' }).click();
  await page.getByLabel('Festival themes').selectOption('diwali');
  await page.getByLabel('Text size').selectOption('lg');
  await page.getByLabel('Easy-reading font').check();
  await page.getByRole('radio', { name: '🦉' }).click();
  await page.getByLabel('Greeting').fill('Kemon acho? Ki jante chao aaj?');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await saved(page);
  await page.getByRole('button', { name: 'Close settings' }).click();

  // Diwali's palette takes over while the festival theme is on; text is larger; Lexend is loaded.
  expect(await html(page, () => [document.documentElement.dataset.accent, document.documentElement.dataset.season, document.documentElement.style.fontSize, document.documentElement.classList.contains('dyslexic'), Boolean(document.getElementById('lumen-readable-font'))]))
    .toEqual(['teal', 'diwali', '18px', true, true]);
  await expect(page.getByLabel('Diwali theme')).toHaveText('🪔 Shubh Deepavali!');
  await expect(page.getByRole('heading', { name: 'Kemon acho? Ki jante chao aaj?' })).toBeVisible();
  await expect(page.locator('[data-wallpaper="kantha"]')).toHaveClass(/wallpaper-kantha/);
  await page.getByLabel('Message', { exact: true }).fill('x');
  // The button eases into its colour (120 ms), so wait for it to settle.
  const sendBg = () => page.getByRole('button', { name: 'Send', exact: true }).evaluate((b) => getComputedStyle(b).backgroundColor);
  await expect.poll(sendBg).toBe('rgb(249, 115, 22)'); // Diwali orange
  await send(page, 'Hello there');
  await expect(page.locator('[data-reply]').last().locator('xpath=../../..').getByText('🦉')).toBeVisible();

  // Festival theme off: the chosen accent shows. The look survives a reload (applied before React).
  await openTab(page, 'Appearance');
  await page.getByLabel('Festival themes').selectOption('off');
  await saved(page);
  await page.reload();
  expect(await html(page, () => [document.documentElement.dataset.accent, document.documentElement.dataset.season ?? null])).toEqual(['teal', null]);
  await page.getByLabel('Message', { exact: true }).fill('x');
  await expect.poll(sendBg).toBe('rgb(20, 184, 166)');
});

test('accessibility: high contrast, reduced motion, large touch targets, replies announced to screen readers', async ({ page }) => {
  await signUp(page);
  await openTab(page, 'Accessibility');
  await page.getByLabel('High contrast').check();
  await page.getByLabel('Reduce motion').selectOption('on');
  await page.getByLabel('Large touch targets').check();
  await page.getByLabel('Screen reader announcements').selectOption('full');
  await saved(page);
  await page.getByRole('button', { name: 'Close settings' }).click();
  expect(await html(page, () => ['hc', 'reduce-motion', 'large-touch'].map((c) => document.documentElement.classList.contains(c)))).toEqual([true, true, true]);
  const h = await page.getByRole('button', { name: 'Settings' }).evaluate((b) => b.getBoundingClientRect().height);
  expect(h).toBeGreaterThanOrEqual(44);
  await send(page, 'Say something short');
  await expect(page.getByLabel('Reply announcements')).toContainText('Lumen replied: Test reply to: Say something short');
});

test('suggestions on a new chat come from my own use: go back to a recent chat', async ({ page }) => {
  await signUp(page);
  await expect(page.getByLabel('Suggestions').getByRole('button')).toHaveCount(4);
  await send(page, 'Explain photosynthesis');
  await page.getByRole('button', { name: 'New chat' }).click();
  const back = page.getByLabel('Suggestions').getByRole('button', { name: /Back to/ });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.locator('.whitespace-pre-wrap', { hasText: 'Explain photosynthesis' })).toBeVisible();
});
