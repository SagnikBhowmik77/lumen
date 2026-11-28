import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

async function openMemory(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Memory' }).click();
}

test('memories: a clash is caught and replaced, an end date is kept, and the timeline shows it all', async ({ page }) => {
  await signUp(page);
  await openMemory(page);
  const box = page.getByLabel('Something to remember');
  await box.fill('I live in Kolkata');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('I live in Kolkata')).toBeVisible();
  await box.fill('I live in Delhi now');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const clash = page.getByRole('alert', { name: 'Memory conflict' });
  await expect(clash).toContainText('“I live in Kolkata” — a different city');
  await clash.getByRole('button', { name: 'Replace it' }).click();
  await expect(page.getByText('I live in Delhi now')).toBeVisible();
  await expect(page.getByText('I live in Kolkata')).toHaveCount(0);
  await box.fill('I have a viva next week');
  await page.getByLabel('Remember for').selectOption('7');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'I have a viva next week' })).toContainText('until');

  await page.goto('/time?tab=timeline');
  const timeline = page.getByLabel('Memory timeline');
  await expect(timeline).toContainText('Replaced');
  await expect(timeline.locator('s', { hasText: 'I live in Kolkata' })).toBeVisible();
  await expect(timeline).toContainText('“I have a viva next week”');
});

test('"remind me…" in a chat: Lumen offers a reminder, booked only after a click', async ({ page }) => {
  await signUp(page);
  await send(page, 'remind me on Friday to revise physics');
  const offer = page.getByRole('region', { name: 'Reminder offer' });
  await expect(offer.getByLabel('Reminder text')).toHaveValue('revise physics');
  await offer.getByRole('button', { name: 'Set reminder' }).click();
  await expect(page.getByRole('status').filter({ hasText: '⏰ Booked: Lumen will message you' })).toBeVisible();
  await page.goto('/time?tab=reminders');
  const list = page.getByLabel('Reminders');
  await expect(list).toContainText('revise physics');
  await list.getByRole('button', { name: 'Cancel revise physics' }).click();
  await expect(page.getByText('Nothing booked.')).toBeVisible();
});

test('a letter to my future self is sealed; the daily digest can be switched on', async ({ page }) => {
  await signUp(page);
  await page.goto('/time?tab=letters');
  await page.getByLabel('Your letter').fill('Dear future me, I hope the internship went well.');
  await page.getByLabel('Open in').selectOption('6');
  await page.getByRole('button', { name: 'Seal and send' }).click();
  const letters = page.getByLabel('Letters');
  await expect(letters).toContainText('opens');
  await expect(letters.getByRole('button', { name: 'Read' })).toHaveCount(0);
  await expect(page.getByText('internship')).toHaveCount(0);

  await page.getByRole('tab', { name: '☀️ Daily digest' }).click();
  await page.getByLabel('Digest hour').selectOption('7');
  await page.getByLabel('Send me a daily digest').check();
  await page.reload();
  await expect(page.getByLabel('Send me a daily digest')).toBeChecked();
  await expect(page.getByLabel('Digest hour')).toHaveValue('7');
  await page.getByRole('button', { name: "Show today's now" }).click();
  await expect(page.getByRole('region').or(page.locator('section')).filter({ hasText: '☀️' }).first()).toBeVisible();
});

test('mood journal: private entries, a month chart, and gentle help after low days', async ({ page }) => {
  await signUp(page);
  await page.goto('/time?tab=journal');
  await expect(page.getByText('never sent to the AI')).toBeVisible();
  for (const [mood, note] of [['Low', 'Exams are stressful'], ['Very low', 'Could not sleep'], ['Low', 'Tired again']]) {
    await page.getByRole('radio', { name: mood, exact: true }).click();
    await page.getByLabel('Journal note').fill(note);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByLabel('Journal entries')).toContainText(note);
  }
  const help = page.getByRole('note', { name: 'Support' });
  await expect(help).toContainText('Tele-MANAS');
  await expect(help.getByRole('link', { name: '14416' })).toHaveAttribute('href', 'tel:14416');
  await expect(page.getByRole('img', { name: 'Mood over the last 30 days' })).toBeVisible();
});
