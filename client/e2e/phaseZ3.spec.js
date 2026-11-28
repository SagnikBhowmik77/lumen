// Phase Z2 + Z3 in the browser: admin settings and legal pages, consent at sign-up, a parent's
// consent, forgot password, email confirmation, download my data, delete with a grace period.
import fs from 'node:fs';
import { test, expect } from '@playwright/test';
import { PASSWORD, send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e admin password 1' };
const outbox = async (request, to) => (await (await request.get(`${API}/__e2e/outbox?to=${encodeURIComponent(to)}`)).json());
const pathOfLink = (text) => text.match(/https?:\/\/\S+/g).find((u) => u.includes('token=')).replace(/^https?:\/\/[^/]+/, '');
async function asAdmin(page, request) {
  const reg = await request.post(`${API}/api/auth/register`, { data: { name: 'E2E Admin', ...ADMIN } });
  const token = reg.ok() ? (await reg.json()).token : (await (await request.post(`${API}/api/auth/login`, { data: ADMIN })).json()).token;
  await page.goto('/login');
  await page.evaluate((tk) => localStorage.setItem('lumen.token', tk), token);
}

test('sign-up needs the terms box; under 18 asks for a parent, who agrees from the emailed link', async ({ page, request, browser }) => {
  await page.goto('/register');
  await page.getByLabel('Name').fill('Riya Kid');
  await page.getByLabel('Email', { exact: true }).fill(`e2e-kid-${Date.now()}@example.com`);
  await page.getByLabel('Password').fill(PASSWORD);
  // The box is required: the form goes nowhere without it.
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await page.getByLabel('I agree to the terms and the privacy policy').check();
  await page.getByRole('radio', { name: 'I am under 18' }).check();
  await page.getByLabel("A parent or guardian's email").fill('parent-of-riya@example.com');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Waiting for your parent or guardian to agree')).toBeVisible();

  const mail = (await outbox(request, 'parent-of-riya@example.com')).at(-1);
  expect(mail.subject).toBe('Riya would like to use Lumen');
  const ctx = await browser.newContext();
  const parent = await ctx.newPage();
  await parent.goto(pathOfLink(mail.text));
  await expect(parent.getByText('signed up for Lumen')).toBeVisible();
  await parent.getByRole('button', { name: 'I am their parent or guardian, and I agree' }).click();
  await expect(parent.getByRole('status')).toContainText('Riya can use Lumen now');
  await ctx.close();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Hi Riya/ })).toBeVisible();
  await expect(page.getByText('Waiting for your parent or guardian to agree')).toHaveCount(0);
});

test('forgot password: the emailed link sets a new password; email confirmation from its link', async ({ page, request }) => {
  const { email } = await signUp(page, 'Forget Roy');
  await expect(page.getByRole('region', { name: 'Confirm your email' })).toBeVisible();
  const verify = (await outbox(request, email)).find((m) => m.kind === 'verify');
  await page.goto(pathOfLink(verify.text));
  await expect(page.getByRole('status')).toContainText('Your email is confirmed');

  await page.evaluate(() => localStorage.removeItem('lumen.token'));
  await page.goto('/login');
  await page.getByRole('link', { name: 'Forgot password?' }).click();
  await expect(page).toHaveURL(/forgot-password/);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send the link' }).click();
  await expect(page.getByRole('status')).toContainText('we have sent a link');
  const reset = (await outbox(request, email)).find((m) => m.kind === 'reset');
  await page.goto(pathOfLink(reset.text));
  await page.waitForLoadState('networkidle');
  await page.getByLabel('New password').fill('my brand new password 9');
  await page.getByRole('button', { name: 'Save the new password' }).click();
  await expect(page.getByRole('status')).toContainText('Your password has changed');
  await page.getByRole('link', { name: 'Log in with the new password' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('my brand new password 9');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Hi Forget, what can I help with?' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Confirm your email' })).toHaveCount(0);
});

test('your data: download a JSON file; delete in 14 days, and signing in again cancels it', async ({ page }) => {
  const { email } = await signUp(page, 'Data Paul');
  await send(page, 'Remember my exam is on Monday');
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('tab', { name: 'Your data', exact: true }).first().click();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download my data' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^lumen-data-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await fs.promises.readFile(await file.path(), 'utf8'));
  expect(data.chats[0].messages[0].content).toBe('Remember my exam is on Monday');

  await dialog.getByLabel('Password to delete the account').fill(PASSWORD);
  page.once('dialog', (d) => d.accept());
  await dialog.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Welcome back. Your account will not be deleted.')).toBeVisible();
});

test('admin: the app name and the owner\'s details show on the public privacy policy and home page', async ({ page, request, browser }) => {
  await asAdmin(page, request);
  await page.goto('/admin#config');
  await expect(page.getByRole('tab', { name: 'Settings & content' })).toHaveAttribute('aria-selected', 'true');
  const branding = page.getByRole('region', { name: 'Branding' });
  await branding.getByLabel('App name').fill('Diya AI');
  await branding.getByRole('button', { name: 'Save' }).click();
  await expect(branding.getByRole('status')).toHaveText('Saved');
  const legal = page.getByRole('region', { name: 'Legal pages' });
  await legal.getByLabel('Owner name').fill('Sagnik Labs');
  await legal.getByLabel('Contact email').fill('privacy@example.com');
  await legal.getByRole('button', { name: 'Save' }).first().click();
  await expect(legal.getByRole('status').first()).toHaveText('Saved');

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  await visitor.goto('/privacy');
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('Privacy policy');
  await expect(visitor.locator('article')).toContainText('privacy@example.com');
  await expect(visitor.locator('article')).toContainText('Diya AI');
  await visitor.goto('/');
  await expect(visitor.getByLabel('Lumen home').first()).toContainText('Diya AI');
  await ctx.close();

  // Put the name back for the other tests.
  await branding.getByLabel('App name').fill('Lumen');
  await branding.getByRole('button', { name: 'Save' }).click();
  await expect(branding.getByRole('status')).toHaveText('Saved');
});
