import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

test('rich replies: math, diagram, chart, table downloads, runnable code, tools and live cards', async ({ page }) => {
  await signUp(page);
  await send(page, 'RICHDEMO please');
  const reply = page.locator('[data-reply]').last();

  // Math by KaTeX (inline and display).
  await expect(reply.locator('.katex').first()).toBeVisible();
  await expect(reply.locator('.katex-display')).toHaveCount(1);
  // Mermaid diagram drawn as SVG.
  await expect(reply.getByRole('img', { name: 'Diagram' }).locator('svg')).toBeVisible({ timeout: 20_000 });
  // Diagrams are interactive: zoom and full screen.
  await reply.getByRole('button', { name: 'Zoom in' }).click();
  await expect(reply.getByLabel('Zoom level')).toHaveText('125%');
  await reply.getByRole('button', { name: 'Full screen' }).click();
  await expect(page.getByRole('dialog', { name: 'Diagram, full screen' }).locator('svg').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Diagram, full screen' })).toHaveCount(0);
  // Chart with its numbers.
  await expect(reply.getByRole('img', { name: 'Marks' })).toBeVisible();
  // Table: CSV and Excel downloads.
  const xlsx = page.waitForEvent('download');
  await reply.getByRole('button', { name: 'Download table 1 as Excel' }).click();
  const file = await xlsx;
  expect(file.suggestedFilename()).toBe('table-1.xlsx');
  const bytes = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(bytes).subarray(0, 2).toString()).toBe('PK');
  // JavaScript runs in the browser.
  await reply.getByRole('button', { name: 'Run this javascript code' }).click();
  await expect(reply.getByLabel('Output')).toContainText('42');
  // EMI: 1,00,000 at 12% for 1 year = ₹8,885 a month.
  await expect(reply.getByLabel('Monthly EMI')).toHaveText('₹8,885');
  // Unit converter: 5 km = 5,000 m.
  const conv = reply.getByLabel('Unit converter');
  await conv.getByLabel('Value').fill('5');
  await conv.getByLabel('From unit').selectOption('km');
  await conv.getByLabel('To unit').selectOption('m');
  await expect(conv.getByLabel('Result')).toHaveText('5,000');
  // Checklist ticks are kept on this device.
  await reply.getByLabel('Checklist').getByText('Pen').click();
  await expect(reply.getByLabel('Checklist')).toContainText('1/2 done');
  // Poll: vote, counts.
  const poll = reply.getByLabel('Poll');
  await poll.getByRole('button', { name: /Physics/ }).click();
  await expect(poll.getByRole('button', { name: /Physics/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(poll).toContainText('1 vote');
  // Live cards with real-shaped data and their source.
  await expect(reply.getByLabel('Weather')).toContainText('Kolkata, West Bengal, India');
  await expect(reply.getByLabel('Weather')).toContainText('24°C');
  await expect(reply.getByLabel('Currency')).toContainText('929.2');
  await expect(reply.getByLabel('Currency')).toContainText('Live data from');

  await page.reload();
  await expect(page.locator('[data-reply]').last().getByLabel('Checklist')).toContainText('1/2 done');
});

test('Python code in a reply runs in the browser (Pyodide)', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page);
  await send(page, 'PYDEMO please');
  const reply = page.locator('[data-reply]').last();
  await reply.getByRole('button', { name: 'Run this python code' }).click();
  await expect(reply.getByLabel('Output')).toContainText('45 5', { timeout: 90_000 });
});
