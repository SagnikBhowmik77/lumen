import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const apiCall = (page, method, path, body) => page.evaluate(async ([m, p, b, base]) => {
  const res = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('lumen.token')}` }, body: b ? JSON.stringify(b) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}, [method, path, body, API]);
async function openTab(page, name) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('tab', { name, exact: true }).first().click();
}
const html = (page, key) => page.evaluate((k) => document.documentElement.dataset[k], key);

test('chat & formats: document layout, Ctrl+Enter to send, formats, own chips and quick actions — kept after reload', async ({ page }) => {
  await signUp(page, 'Pref Das');
  await openTab(page, 'Chat & formats');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('radio', { name: 'Document' }).click();
  await dialog.getByRole('radio', { name: 'Compact' }).click();
  await dialog.getByRole('radio', { name: 'Right' }).click();
  await dialog.getByRole('radio', { name: 'Ctrl+Enter (Enter for a new line)' }).click();
  await dialog.getByRole('radio', { name: '100,000' }).click();
  await dialog.getByRole('radio', { name: '24-hour (16:30)' }).click();
  await dialog.getByRole('radio', { name: 'Year-month-day' }).click();
  await expect(dialog.getByLabel('Format preview')).toHaveText('1,250,000 · 2026-03-12 · 16:30');
  await dialog.getByLabel('New chip').fill('Quiz me on today\'s class');
  await dialog.getByRole('button', { name: 'Add chip' }).click();
  await expect(dialog.getByLabel('Your chips')).toContainText('Quiz me on today\'s class');
  await dialog.getByRole('button', { name: 'Learn', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Learn', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('status').last()).toHaveText('Saved');
  await page.getByRole('button', { name: 'Close settings' }).click();

  expect([await html(page, 'layout'), await html(page, 'density'), await html(page, 'sidebar')]).toEqual(['document', 'compact', 'right']);
  await expect(page.getByLabel('Suggestions').getByRole('button')).toHaveText(['Quiz me on today\'s class']);
  await expect(page.getByLabel('Quick actions').getByRole('button', { name: 'Learn' })).toBeVisible();

  // Enter makes a new line; Ctrl+Enter sends.
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('First line');
  await box.press('Enter');
  await box.pressSequentially('second line');
  await expect(box).toHaveValue('First line\nsecond line');
  await box.press('Control+Enter');
  await expect(page.getByRole('button', { name: 'Regenerate' })).toHaveCount(1);

  await page.reload();
  expect(await html(page, 'layout')).toBe('document');
});

test('profile, notifications, voice and Indic font settings', async ({ page }) => {
  await signUp(page, 'Profile Sen');
  await openTab(page, 'Profile');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByLabel('Status line').fill('Studying for boards');
  await dialog.getByRole('button', { name: 'Save profile' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Saved');

  await dialog.getByRole('tab', { name: 'Notifications', exact: true }).first().click();
  await dialog.getByLabel('Community notifications').uncheck();
  await dialog.getByLabel('Quiet hours', { exact: true }).check();
  await expect(dialog.getByLabel('Quiet from')).toBeEnabled();

  await dialog.getByRole('tab', { name: 'Voice', exact: true }).first().click();
  await dialog.getByRole('radio', { name: 'Hold to talk' }).click();
  await dialog.getByRole('radio', { name: 'Send it straight away' }).click();

  await dialog.getByRole('tab', { name: 'Appearance', exact: true }).first().click();
  await dialog.getByRole('radio', { name: "My device's font" }).click();
  await dialog.getByRole('radiogroup', { name: 'Bengali and Hindi letter size' }).getByRole('radio', { name: 'Large', exact: true }).click();
  await expect.poll(() => html(page, 'indicSize')).toBe('lg');
  expect(await html(page, 'indicFont')).toBe('system');
  await page.getByRole('button', { name: 'Close settings' }).click();
  // Hold-to-talk changes the microphone button (when the browser can listen).
  if (await page.evaluate(() => Boolean(window.SpeechRecognition || window.webkitSpeechRecognition))) {
    await expect(page.getByRole('button', { name: 'Hold to talk' })).toBeVisible();
  }

  const me = (await apiCall(page, 'GET', '/api/me')).body.user;
  expect(me.statusLine).toBe('Studying for boards');
  expect(me.settings.notify.topics.community).toBe(false);
  expect(me.settings.notify.quiet.enabled).toBe(true);
  expect([me.settings.voice.inputMode, me.settings.voice.afterSpeech]).toEqual(['hold', 'send']);
});

test('room look: the host sets rules and a welcome; a new member sees the welcome once and the rules', async ({ page, browser }) => {
  await signUp(page, 'Host Paul');
  await send(page, 'Plan our trip');
  const chatId = new URL(page.url()).searchParams.get('chat');
  const invite = await apiCall(page, 'POST', `/api/chats/${chatId}/room/invite`);
  const ctx = await browser.newContext();
  const friend = await ctx.newPage();
  await signUp(friend, 'Guest Mira');
  await friend.goto(`/join/${invite.body.token}`);
  await friend.getByRole('button', { name: 'Join the room' }).click();

  await page.reload();
  await page.getByRole('button', { name: 'Group room', exact: true }).click();
  const rules = page.getByRole('region', { name: 'Room rules' }).or(page.getByLabel('Room rules'));
  await rules.getByLabel('Room rules text').fill('Be kind. No spoilers.');
  await rules.getByLabel('Welcome message').click();
  await expect(rules.getByRole('status')).toHaveText('Saved');
  await rules.getByLabel('Welcome message').fill('Welcome to the trip planning room!');
  await rules.getByLabel('Room icon').click();
  await expect(rules.getByRole('status')).toHaveText('Saved');

  await friend.goto(`/?chat=${chatId}`);
  await expect(friend.getByRole('note', { name: 'Welcome' })).toContainText('Welcome to the trip planning room!');
  await friend.getByRole('button', { name: 'Got it' }).click();
  await expect(friend.getByRole('note', { name: 'Welcome' })).toHaveCount(0);
  await friend.getByLabel('About this room').getByText('Room rules', { exact: true }).click();
  await expect(friend.getByLabel('About this room')).toContainText('Be kind. No spoilers.');
  await friend.reload();
  await expect(friend.getByLabel('About this room')).toBeVisible();
  await expect(friend.getByRole('note', { name: 'Welcome' })).toHaveCount(0);
  await ctx.close();
});
