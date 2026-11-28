import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e admin password 1' };
async function adminToken(request) {
  const reg = await request.post(`${API}/api/auth/register`, { data: { name: 'E2E Admin', ...ADMIN } });
  if (reg.ok()) return (await reg.json()).token;
  return (await (await request.post(`${API}/api/auth/login`, { data: ADMIN })).json()).token;
}
const me = (page) => page.evaluate(async (base) => (await (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${localStorage.getItem('lumen.token')}` } })).json()).user, API);

async function openEarn(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Earn messages' }).click();
}

test('helpful feedback earns a message; a friend joining with my link earns us both', async ({ page, browser }) => {
  await signUp(page, 'Asha Das');
  await send(page, 'Explain binary search');
  await page.getByRole('button', { name: 'Bad reply' }).last().click();
  await page.getByLabel(/What went wrong/).fill('The example never showed what happens when the item is missing.');
  await page.getByRole('button', { name: 'Send feedback' }).click();
  await expect(page.getByText('Thanks, sent.')).toBeVisible();
  await openEarn(page);
  await expect(page.getByLabel('Earned messages')).toContainText('1');
  const link = await page.getByLabel('Referral link').inputValue();
  expect(link).toMatch(/\/register\?ref=[a-z0-9]{8}$/);
  await expect(page.getByRole('link', { name: 'Share on WhatsApp' })).toHaveAttribute('href', /wa\.me/);

  const ctx = await browser.newContext();
  const friend = await ctx.newPage();
  await friend.goto(link);
  await friend.getByLabel('Name').fill('Ravi Sen');
  await friend.getByLabel('Email').fill(`e2e-ref-${Date.now()}@example.com`);
  await friend.getByLabel('Password').fill('e2e test password 1');
  await friend.getByLabel('I agree to the terms and the privacy policy').check();
  await friend.getByRole('button', { name: 'Create account' }).click();
  await expect(friend.getByRole('heading', { name: 'Hi Ravi, what can I help with?' })).toBeVisible();
  await openEarn(friend);
  await expect(friend.getByLabel('Earned messages')).toContainText('5');
  await ctx.close();

  await page.reload();
  await openEarn(page);
  await expect(page.getByLabel('Earned messages')).toContainText('11');
  await expect(page.getByLabel('Credit history')).toContainText('A friend joined with your link');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await expect(page.getByRole('link', { name: '+11 earned' })).toBeVisible();
});

test('at the daily limit: send it at reset, see it waiting, cancel it', async ({ page, request }) => {
  await signUp(page);
  const user = await me(page);
  const admin = await adminToken(request);
  await request.patch(`${API}/api/admin/users/${user.id}`, { data: { dailyMessageLimit: 1 }, headers: { authorization: `Bearer ${admin}` } });
  await send(page, 'First question');
  await page.getByLabel('Message', { exact: true }).fill('What is a trie?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const offer = page.getByRole('region', { name: 'Send later' });
  await expect(offer).toContainText("You have used today's messages");
  await offer.getByRole('button', { name: 'Send it at reset' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Queued: Lumen will send it' })).toBeVisible();
  const chip = page.getByLabel('Queued questions');
  await expect(chip).toContainText('What is a trie?');
  await page.reload();
  await expect(page.getByLabel('Queued questions')).toContainText('What is a trie?');
  await page.getByRole('button', { name: 'Cancel queued: What is a trie?' }).click();
  await expect(page.getByLabel('Queued questions')).toHaveCount(0);
});

test('low-quota mode and sharing answers are settings', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByLabel('Low-quota mode').selectOption('on');
  await page.getByLabel('Share answers to common questions').uncheck();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  const user = await me(page);
  expect([user.settings.lowQuota, user.settings.shareAnswers]).toEqual(['on', false]);
});
