// Shared steps for the browser tests. Every test signs up its own fresh account (the e2e API's
// database is in memory and thrown away when the run ends).
import { expect } from '@playwright/test';

let seq = 0;
export const PASSWORD = 'e2e test password 1';

export async function signUp(page, name = 'Asha Roy') {
  const email = `e2e-${Date.now()}-${++seq}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  // Phase Z3: the terms + privacy box (age: 18 or older is the default).
  await page.getByLabel('I agree to the terms and the privacy policy').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: `Hi ${name.split(' ')[0]}, what can I help with?` })).toBeVisible();
  return { email, name };
}

// Sends a message and waits until the reply has finished streaming.
export async function send(page, text) {
  const before = await page.getByRole('button', { name: 'Regenerate' }).count();
  await page.getByLabel('Message', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Regenerate' })).toHaveCount(before + 1);
}
