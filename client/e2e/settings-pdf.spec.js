import { test, expect } from '@playwright/test';
import { makePdf } from '../../server/test/makePdf.js';
import { send, signUp } from './helpers.js';

test('settings: bot name and dark theme are saved and survive a reload', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByLabel('Bot name').fill('Nova');
  await dialog.getByLabel('Theme').selectOption('dark');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Saved')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings' }).click();

  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByLabel('Bot name')).toHaveValue('Nova');
});

test('chat with a PDF: upload, wait until ready, the reply cites the page', async ({ page }) => {
  await signUp(page);
  await send(page, 'Hello');
  const pdf = Buffer.from(makePdf([
    'Moonbeam Cafe handbook. Opening hours: the cafe opens at 8 am and closes at 6 pm every day.',
    'Staff rules. Aprons must be washed every week.',
  ]));
  await page.getByLabel('Choose a file to chat with').setInputFiles({ name: 'moonbeam-handbook.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(page.getByText('moonbeam-handbook.pdf').first()).toBeVisible();
  await expect(page.getByText(/Reading/)).toHaveCount(0, { timeout: 30_000 });

  await send(page, 'When does the cafe close? Opening hours please');
  await expect(page.getByText(/moonbeam-handbook\.pdf, p\. 1/).last()).toBeVisible();
});
