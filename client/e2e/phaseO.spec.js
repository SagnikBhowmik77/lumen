import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e admin password 1' };
async function adminToken(request) {
  const reg = await request.post(`${API}/api/auth/register`, { data: { name: 'E2E Admin', ...ADMIN } });
  if (reg.ok()) return (await reg.json()).token;
  return (await (await request.post(`${API}/api/auth/login`, { data: ADMIN })).json()).token;
}
async function asAdmin(page, request, hash = '') {
  const token = await adminToken(request);
  await page.goto('/login');
  await page.evaluate((t) => localStorage.setItem('lumen.token', t), token);
  await page.goto(`/admin${hash}`);
  return token;
}
// Sends the journey steps now (the app also does this every 15 s and when the tab is hidden).
async function flushJourney(page) {
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/me/journey'));
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await sent;
}

test('admin tabs: quota forecast and retention on the overview; playground compares two prompts', async ({ page, request }) => {
  await asAdmin(page, request);
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Quota forecast')).toContainText('Resets in');
  await expect(page.getByLabel('Retention')).toContainText('Day-7 return');
  await page.getByRole('tab', { name: 'Quality & tests' }).click();
  await expect(page).toHaveURL(/#quality$/);
  await page.getByLabel('System prompt B').fill('Answer like a pirate.');
  await page.getByLabel('Test message').fill('Say hello');
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(page.getByLabel('Playground result A')).toContainText('Say hello');
  await expect(page.getByLabel('Playground result B')).toBeVisible();
});

test('A/B test: started in the admin page, a person gets their variant, results count their rating', async ({ page, request, browser }) => {
  const token = await asAdmin(page, request, '#quality');
  // Stop any test left running by an earlier run of this suite.
  const old = await (await request.get(`${API}/api/admin/experiments`, { headers: { authorization: `Bearer ${token}` } })).json();
  for (const x of old.experiments.filter((e) => e.status === 'running')) await request.post(`${API}/api/admin/experiments/${x.id}/stop`, { headers: { authorization: `Bearer ${token}` } });
  await page.reload();
  const name = `Short first ${Date.now()}`;
  await page.getByLabel('Test name').fill(name);
  await page.getByLabel('Variant B label').fill('Short');
  await page.getByLabel('Variant B instruction').fill('Start with a one-line answer.');
  await page.getByRole('button', { name: 'Start test' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Test started.' })).toBeVisible();
  const card = page.getByRole('listitem').filter({ hasText: name });
  await expect(card).toContainText('running');

  const ctx = await browser.newContext();
  const user = await ctx.newPage();
  await signUp(user, 'Tester Das');
  await send(user, `A/B question ${Date.now()}`);
  await user.getByRole('button', { name: 'Good reply' }).last().click();
  await expect(user.getByRole('button', { name: 'Good reply' }).last()).toHaveAttribute('aria-pressed', 'true');
  await ctx.close();

  await card.getByRole('button', { name: 'Results' }).click();
  const results = card.getByLabel('Test results');
  await expect(results).toContainText('100%');
  await expect(results).toContainText('Not enough ratings yet');
  page.once('dialog', (d) => d.accept());
  await card.getByRole('button', { name: 'Stop' }).click();
  await expect(card).toContainText('stopped');
});

test('safety: wrong passwords raise an alert after a scan; the journey shows only pages and button names', async ({ page, request, browser }) => {
  const ctx = await browser.newContext();
  const user = await ctx.newPage();
  const { email } = await signUp(user, 'Journey Sen');
  await send(user, 'My secret plan is to visit Darjeeling');
  await user.getByRole('button', { name: 'Settings' }).click();
  await user.getByRole('tab', { name: 'Appearance' }).click();
  await user.getByRole('button', { name: 'Close settings' }).click();
  await flushJourney(user);
  await ctx.close();
  for (let i = 0; i < 10; i++) await request.post(`${API}/api/auth/login`, { data: { email, password: 'not my password 1' } });

  await asAdmin(page, request, '#abuse');
  await expect(page.getByRole('tab', { name: 'Safety & journeys' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Scan now' }).click();
  const alert = page.getByLabel('Abuse alerts').getByRole('listitem').filter({ hasText: email });
  await expect(alert).toContainText('Wrong passwords');
  await alert.getByRole('button', { name: 'Not a problem' }).click();
  await expect(alert).toHaveCount(0);

  await page.getByLabel('Journey email').fill(email);
  await page.getByRole('button', { name: 'Show' }).click();
  await page.getByRole('button', { name: /Journey Sen/ }).first().click();
  const replay = page.getByLabel('Journey replay');
  await expect(replay).toContainText('pressed “Settings”');
  await expect(replay).toContainText('pressed “Appearance”');
  await expect(replay).not.toContainText('Darjeeling');
  await replay.getByRole('button', { name: 'Replay', exact: true }).click();
  await expect(replay.locator('[aria-current="step"]')).toBeVisible();
});

test('announcements: audience preview, send to chosen emails, the person gets the notification', async ({ page, request, browser }) => {
  const ctx = await browser.newContext();
  const user = await ctx.newPage();
  const { email } = await signUp(user, 'Notice Roy');
  await asAdmin(page, request, '#people');
  const form = page.getByLabel('New announcement');
  const title = `Exam week tips ${Date.now()}`;
  await form.getByLabel('Announcement title').fill(title);
  await form.getByLabel('Announcement message').fill('Try the new study mode.');
  await form.getByLabel('Opens page').fill('/learn');
  await form.getByLabel('Send to').selectOption('emails');
  await form.getByLabel('Emails').fill(email);
  await expect(form.getByLabel('Audience')).toHaveText('1 person');
  page.once('dialog', (d) => d.accept());
  await form.getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByLabel('Announcements').getByRole('status')).toHaveText('Sent to 1 person.');
  await user.reload();
  await user.getByRole('button', { name: /^Notifications/ }).click();
  await expect(user.getByText(`📣 ${title}`)).toBeVisible();
  await ctx.close();
});
