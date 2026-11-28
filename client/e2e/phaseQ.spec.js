import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const call = (page, method, path, body) => page.evaluate(async ([base, m, p, b]) => {
  const r = await fetch(base + p, { method: m, headers: { authorization: `Bearer ${localStorage.getItem('lumen.token')}`, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return r.json();
}, [API, method, path, body]);

test('ask my past chats: find an old question by meaning and write one answer from it', async ({ page }) => {
  await signUp(page, 'Brain Das');
  await send(page, 'resume tips for software developer jobs');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await send(page, 'best biryani recipe kolkata style');
  expect((await call(page, 'POST', '/api/brain/index')).indexed).toBe(2);
  await page.goto('/brain');
  await page.getByPlaceholder('e.g. What did Lumen say about my resume?').fill('What did Lumen say about resume tips for developer jobs?');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const results = page.getByRole('list', { name: 'Past questions' });
  await expect(results.getByRole('listitem')).toHaveCount(1);
  await expect(results).toContainText('resume tips for software developer jobs');
  await expect(results).not.toContainText('biryani');
  await page.getByRole('button', { name: '✨ Write one answer from these' }).click();
  await expect(page.getByRole('region', { name: 'Answer from your chats' })).toContainText('Test reply');
});

test('you asked this before: the old answer shows instead of sending; open it or ask again anyway', async ({ page }) => {
  await signUp(page, 'Repeat Sen');
  await send(page, 'how many bones are in the human body');
  await call(page, 'POST', '/api/brain/index');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  await page.getByLabel('Message', { exact: true }).fill('How many bones are in the human body?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const card = page.getByRole('region', { name: 'You asked this before' });
  await expect(card).toContainText('how many bones are in the human body');
  await expect(card).toContainText('Test reply');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('How many bones are in the human body?');
  await card.getByRole('button', { name: 'Ask again anyway' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Regenerate' })).toHaveCount(1);
  // Switched off in Second brain → Tags & settings: no card.
  await page.goto('/brain?tab=tags');
  await page.getByLabel('Show “You asked this before” for a new chat’s first question').uncheck();
  await expect(page.getByLabel('Show “You asked this before” for a new chat’s first question')).not.toBeChecked();
  await page.goto('/');
  await send(page, 'How many bones are in the human body?');
  await expect(page.getByRole('region', { name: 'You asked this before' })).toHaveCount(0);
});

test('knowledge base: a saved note is used in a reply and named in “Why did it say that?”', async ({ page }) => {
  await signUp(page, 'Notes Roy');
  await page.goto('/brain?tab=knowledge');
  await page.getByLabel('Title', { exact: true }).fill('Office network');
  await page.getByLabel('Text', { exact: true }).fill('office network name LumenNet');
  await page.getByLabel('Tags', { exact: true }).fill('work');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Knowledge items' })).toContainText('Office network');
  await page.goto('/');
  await send(page, 'what is the office network name');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Why did it say that?' }).click();
  await expect(page.getByText('From your knowledge base: Office network')).toBeVisible();
});

test('smart folders and tag colours', async ({ page }) => {
  await signUp(page, 'Folder Ghosh');
  await send(page, 'javascript closures explained simply');
  const chats = await call(page, 'GET', '/api/chats?limit=5');
  await call(page, 'PATCH', `/api/chats/${chats.chats[0].id}`, { tags: ['coding'] });
  await call(page, 'POST', '/api/brain/index');
  await page.goto('/brain?tab=folders');
  await page.getByLabel('Folder name').fill('Coding');
  await page.getByLabel('Chats about').fill('javascript closures');
  await page.getByRole('button', { name: 'Create folder' }).click();
  await expect(page.getByRole('list', { name: 'Chats in Coding' })).toContainText('javascript closures');
  await page.getByRole('tab', { name: '🏷 Tags & settings' }).click();
  await page.getByRole('radiogroup', { name: 'Colour for coding' }).getByRole('radio', { name: 'sky' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Colour for coding' }).getByRole('radio', { name: 'sky' })).toHaveAttribute('aria-checked', 'true');
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Chats' }).getByLabel('#coding')).toHaveClass(/bg-sky-500/);
});
