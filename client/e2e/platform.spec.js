import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
// e2e-admin@example.com is an admin on the e2e API (ADMIN_EMAILS).
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e admin password 1' };

async function adminToken(request) {
  const reg = await request.post(`${API}/api/auth/register`, { data: { name: 'E2E Admin', ...ADMIN } });
  if (reg.ok()) return (await reg.json()).token;
  return (await (await request.post(`${API}/api/auth/login`, { data: ADMIN })).json()).token;
}
const setSite = async (request, token, body) => {
  const res = await request.put(`${API}/api/admin/site`, { data: body, headers: { authorization: `Bearer ${token}` } });
  expect(res.ok()).toBeTruthy();
};

test('announcement banner: shown to everyone, closing it keeps it closed', async ({ page, request }) => {
  const token = await adminToken(request);
  await setSite(request, token, { announcement: { text: 'New: translate any reply', level: 'success' } });
  try {
    await signUp(page);
    await expect(page.getByText('New: translate any reply')).toBeVisible();
    await page.getByRole('button', { name: 'Close announcement' }).click();
    await expect(page.getByText('New: translate any reply')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('heading', { name: /what can I help with/ })).toBeVisible();
    await expect(page.getByText('New: translate any reply')).toHaveCount(0);
  } finally {
    await setSite(request, token, { announcement: { text: '' } });
  }
});

test('a feature switched off disappears from the app', async ({ page, request }) => {
  const token = await adminToken(request);
  await setSite(request, token, { flags: { translate: { mode: 'off' }, calendar: { mode: 'off' } } });
  try {
    await signUp(page);
    await send(page, 'Hello');
    await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Translate', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add to calendar' })).toHaveCount(0);
  } finally {
    await setSite(request, token, { flags: { translate: { mode: 'all' }, calendar: { mode: 'all' } } });
  }
});

test('maintenance mode shows the admin\'s message, then the app comes back', async ({ page, request }) => {
  const token = await adminToken(request);
  await signUp(page);
  await setSite(request, token, { maintenance: { on: true, message: 'Upgrading, back at 6 pm' } });
  try {
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Lumen is down for maintenance' })).toBeVisible();
    await expect(page.getByText('Upgrading, back at 6 pm')).toBeVisible();
  } finally {
    await setSite(request, token, { maintenance: { on: false } });
  }
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: /what can I help with/ })).toBeVisible();
});

test('notifications: a test notification lands in the 🔔 inbox live, then is marked read', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Notifications' }).click();
  await page.getByRole('button', { name: 'Send me a test notification' }).click();
  await expect(page.getByText(/Sent to your 🔔 inbox/)).toBeVisible();
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.getByRole('button', { name: 'Notifications, 1 unread' }).click();
  const inbox = page.getByRole('dialog', { name: 'Notifications' });
  await expect(inbox.getByText('Lumen notifications work')).toBeVisible();
  await inbox.getByRole('button', { name: 'Mark all read' }).click();
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
});

test('own Gemini key: saved, shown only by its last 4, lifts the daily limit, can be removed', async ({ page }) => {
  await signUp(page);
  await expect(page.getByText('0 / 50')).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'AI key' }).click();
  await page.getByLabel('Your Gemini API key').fill('AIzaSyE2eTestKey-0123456789abcdWXYZ');
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByText('…WXYZ')).toBeVisible();
  await expect(page.getByLabel('Your Gemini API key')).toHaveValue('');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.reload();
  await expect(page.getByText(/no limit \(your key\)/)).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'AI key' }).click();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText(/Removed\./)).toBeVisible();
});

test('admin: the Site section lists every feature switch and what people use', async ({ page, request }) => {
  const token = await adminToken(request);
  await page.goto('/login');
  await page.evaluate((t) => localStorage.setItem('lumen.token', t), token);
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Site switches' }).click();
  await expect(page.getByRole('heading', { name: 'Site' })).toBeVisible();
  await expect(page.getByLabel('Who has Translate a reply')).toHaveValue('all');
  await expect(page.getByLabel('Who has Push notifications (installable app)')).toBeVisible();
  await expect(page.getByRole('heading', { name: /What people use/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Timed jobs' })).toBeVisible();
});
