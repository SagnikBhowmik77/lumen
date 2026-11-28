import { test, expect } from '@playwright/test';
import { PASSWORD, send, signUp } from './helpers.js';

test('sign-up errors, sign up, log out and log back in', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Name').fill('Ravi');
  await page.getByLabel('Email').fill('ravi@example.com');
  await page.getByLabel('Password').fill('       a'); // 8 characters, but only one that counts
  await page.getByLabel('I agree to the terms and the privacy policy').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText(/at least 8 characters/).first()).toBeVisible();

  const { email } = await signUp(page, 'Ravi Kumar');
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('wrong password');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Email or password is incorrect' })).toBeVisible();
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Hi Ravi, what can I help with?' })).toBeVisible();
});

test('a reply streams in with Markdown, gets an AI title and follow-up chips, and counts on the meter', async ({ page }) => {
  await signUp(page);
  await send(page, 'What is a heap?');
  const reply = page.locator('.md').last();
  await expect(reply.locator('strong')).toHaveText('Test reply');
  await expect(reply).toContainText('What is a heap?');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/About What is a heap/);
  await expect(page.getByRole('navigation', { name: 'Chats' })).toContainText('About What is a heap');
  await expect(page.getByRole('button', { name: 'Tell me more' })).toBeVisible();
  await expect(page.getByText('1 / 50')).toBeVisible();

  // A chip sends itself as the next question.
  await page.getByRole('button', { name: 'Tell me more' }).click();
  await expect(page.locator('.md').last()).toContainText('Tell me more');
});

test('regenerate makes a second version you can switch between', async ({ page }) => {
  await signUp(page);
  await send(page, 'Name a fruit');
  await page.getByRole('button', { name: 'Regenerate' }).click();
  await expect(page.getByText('2/2')).toBeVisible();
  await page.getByRole('button', { name: 'Previous version' }).click();
  await expect(page.getByText('1/2')).toBeVisible();
});

test('category, tags, archive and the filters in the sidebar', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Category', { exact: true }).selectOption('study');
  await send(page, 'Revise optics');
  const nav = page.getByRole('navigation', { name: 'Chats' });
  await expect(nav.getByLabel('Study')).toBeVisible();

  // Tags… asks with a browser prompt.
  page.once('dialog', (d) => d.accept('Exams, physics'));
  await page.getByRole('button', { name: /^Options for / }).click();
  await page.getByRole('menuitem', { name: 'Tags…' }).click();
  await expect(page.getByLabel('Filter by tag')).toContainText('#exams (1)');

  await page.getByLabel('Filter by category').selectOption('professional');
  await expect(nav).toContainText('No chats match this filter.');
  await page.getByLabel('Filter by category').selectOption('study');
  await page.getByLabel('Filter by tag').selectOption('physics');
  await expect(nav.getByRole('listitem')).toHaveCount(1);

  await page.getByRole('button', { name: /^Options for / }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(nav).toContainText('No chats match this filter.');
  await page.getByRole('button', { name: 'Archived' }).click();
  await expect(nav.getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: /^Options for / }).click();
  await expect(page.getByRole('menuitem', { name: 'Unarchive' })).toBeVisible();
});

test('👎 asks what went wrong and saves the comment', async ({ page }) => {
  await signUp(page);
  await send(page, 'Tell me a joke');
  await page.getByRole('button', { name: 'Bad reply' }).click();
  await page.getByLabel('What went wrong?').fill('Not funny');
  await page.getByRole('button', { name: 'Send feedback' }).click();
  await expect(page.getByText('Thanks, sent.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit your feedback' })).toBeVisible();
  // Still there after a reload.
  await page.reload();
  await page.getByRole('navigation', { name: 'Chats' }).getByRole('listitem').first().getByRole('button').first().click();
  await expect(page.getByRole('button', { name: 'Bad reply' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Edit your feedback' }).click();
  await expect(page.getByLabel('What went wrong?')).toHaveValue('Not funny');
});

test('translate a reply and turn a plan into a calendar event', async ({ page }) => {
  await signUp(page);
  await send(page, 'Physics revision on 3 December from 4 pm to 6 pm');

  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Translate', exact: true }).click();
  await page.getByLabel('Translate into').selectOption('hi');
  // The panel's own Translate button (the reply's 🌐 button has the same name and comes first).
  await page.getByRole('button', { name: 'Translate', exact: true }).last().click();
  await expect(page.getByText(/^\[Hindi\] /)).toBeVisible();

  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Add to calendar' }).click();
  await expect(page.getByText('Physics revision', { exact: true })).toBeVisible();
  const href = new URL(await page.getByRole('link', { name: 'Add to Google Calendar' }).getAttribute('href'));
  expect(href.searchParams.get('action')).toBe('TEMPLATE');
  expect(href.searchParams.get('dates')).toBe('20261203T103000Z/20261203T123000Z');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download .ics' }).click();
  expect((await download).suggestedFilename()).toBe('Physics revision.ics');
});
