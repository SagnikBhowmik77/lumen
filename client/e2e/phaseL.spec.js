import crypto from 'node:crypto';
import { test, expect } from '@playwright/test';
import { PASSWORD, send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e admin password 1' };

// An authenticator app, in the test: TOTP (RFC 6238, SHA-1, 6 digits, 30 s).
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret, step) {
  let bits = 0; let value = 0; const bytes = [];
  for (const ch of secret) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, '0');
}
const step = () => Math.floor(Date.now() / 30_000);

async function openTab(page, name) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name }).click();
}
async function logOut(page) {
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

test('two-factor sign-in: set up with the app, then the code is asked at login', async ({ page }) => {
  const { email } = await signUp(page);
  await openTab(page, 'Security');
  await expect(page.getByLabel('Signed-in devices')).toContainText('this device');
  await page.getByRole('button', { name: 'Set up two-factor sign-in' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  const secret = (await page.getByLabel('Setup key').textContent()).trim();
  await page.getByLabel('Authenticator code').fill(totp(secret, step()));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByRole('note', { name: 'Recovery codes' })).toBeVisible();
  await expect(page.getByLabel('Two-factor sign-in')).toContainText('✓ on');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await logOut(page);

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByText('Enter the 6-digit code from your authenticator app')).toBeVisible();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'That code is not right' })).toBeVisible();
  // The code used to turn it on was spent; the next one works.
  await page.getByLabel('Code').fill(totp(secret, step() + 1));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: /what can I help with/ })).toBeVisible();
});

test('passkeys: add one (virtual authenticator), then sign in with it, no password', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await signUp(page, 'Pasha Key');
  await openTab(page, 'Security');
  await page.getByRole('button', { name: 'Add a passkey' }).click();
  await expect(page.getByLabel('Passkeys')).toContainText('🔑');
  await page.getByRole('button', { name: 'Close settings' }).click();
  await logOut(page);
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByRole('heading', { name: 'Hi Pasha, what can I help with?' })).toBeVisible();
  await openTab(page, 'Security');
  await expect(page.getByLabel('Signed-in devices')).toContainText('with passkey');
  // No Google / GitHub buttons while the server has no keys for them.
  await page.getByRole('button', { name: 'Close settings' }).click();
  await logOut(page);
  await expect(page.getByRole('link', { name: 'Continue with Google' })).toHaveCount(0);
});

test('a parent links a child account, sets the Kids filter; the child reports a reply; admins see it', async ({ page, browser, request }) => {
  await signUp(page, 'Parent Das');
  await openTab(page, 'Family & class');
  await page.getByRole('button', { name: 'Code for my child' }).click();
  const code = (await page.getByLabel('Link code').textContent()).trim().slice(0, 8);

  const ctx = await browser.newContext();
  const child = await ctx.newPage();
  await signUp(child, 'Tuktuki');
  await openTab(child, 'Family & class');
  await child.getByLabel('Code from your parent or teacher').fill(code);
  await child.getByRole('button', { name: 'Link' }).click();
  await expect(child.getByRole('note')).toContainText('managed by Parent Das (parent)');

  await page.getByRole('tab', { name: 'General' }).click();
  await page.getByRole('tab', { name: 'Family & class' }).click();
  await page.getByLabel('Filter for Tuktuki').selectOption('kids');
  await page.reload();
  await openTab(page, 'Family & class');
  await expect(page.getByLabel('Filter for Tuktuki')).toHaveValue('kids');

  await child.reload();
  await child.getByRole('button', { name: 'Settings' }).click();
  await expect(child.getByLabel('Content filter')).toBeDisabled();
  await expect(child.getByLabel('Content filter')).toHaveValue('kids');
  await child.getByRole('button', { name: 'Close settings' }).click();
  await send(child, 'Tell me about volcanoes');
  await child.getByRole('button', { name: 'More actions' }).last().click();
  await child.getByRole('menuitem', { name: 'Report this reply' }).click();
  const form = child.getByRole('region', { name: 'Report this reply' });
  await form.getByLabel('Reason').selectOption('inappropriate');
  await form.getByRole('button', { name: 'Send report' }).click();
  await expect(form.getByRole('status')).toHaveText('Thank you — reported.');
  await ctx.close();

  const reg = await request.post(`${API}/api/auth/register`, { data: { name: 'E2E Admin', ...ADMIN } });
  const admin = reg.ok() ? (await reg.json()).token : (await (await request.post(`${API}/api/auth/login`, { data: ADMIN })).json()).token;
  const reports = await (await request.get(`${API}/api/admin/reports`, { headers: { authorization: `Bearer ${admin}` } })).json();
  expect(reports.reports.some((r) => r.reason === 'inappropriate' && r.reporter.name === 'Tuktuki')).toBe(true);
  await page.reload();
  await openTab(page, 'Family & class');
  await expect(page.getByLabel('Managed accounts')).toContainText('1 msgs');
});
