import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const ADMIN = { email: 'e2e-admin@example.com', password: 'e2e admin password 1' };
async function adminToken(request) {
  const reg = await request.post(`${API}/api/auth/register`, { data: { name: 'E2E Admin', ...ADMIN } });
  if (reg.ok()) return (await reg.json()).token;
  return (await (await request.post(`${API}/api/auth/login`, { data: ADMIN })).json()).token;
}
async function openDevelopers(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Developers' }).click();
}

test('prompt gallery: share, another person upvotes and saves it as their own /command', async ({ page, browser }) => {
  await signUp(page, 'Asha Das');
  await page.goto('/community');
  await page.getByRole('button', { name: '+ Share a prompt' }).click();
  const title = `Viva practice ${Date.now()}`;
  await page.getByLabel('Prompt title').fill(title);
  await page.getByLabel('Prompt text').fill('Ask me 5 viva questions on {topic}, one at a time, and grade each answer.');
  await page.getByLabel('Prompt category', { exact: true }).selectOption('study');
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect(page.getByText('Shared with everyone. Thank you!')).toBeVisible();
  // My own prompt cannot be upvoted by me.
  await expect(page.getByRole('button', { name: /votes \(your prompt\)/ }).first()).toBeDisabled();

  const ctx = await browser.newContext();
  const other = await ctx.newPage();
  await signUp(other, 'Ravi Sen');
  await other.goto('/community');
  await other.getByLabel('Search prompts').fill('viva practice');
  const card = other.getByRole('listitem').filter({ hasText: title });
  await card.getByRole('button', { name: `Upvote ${title}` }).click();
  await expect(card.getByRole('button', { name: `Upvote ${title}` })).toHaveAttribute('aria-pressed', 'true');
  await expect(card.getByRole('button', { name: `Upvote ${title}` })).toContainText('1');
  await card.getByRole('button', { name: '💾 Save to my prompts' }).click();
  await expect(other.getByRole('status').filter({ hasText: 'Type /viva-practice-' })).toBeVisible();
  await expect(card).toContainText('used 1×');
  // The saved prompt works as a slash command in a chat.
  await other.goto('/');
  await other.getByPlaceholder(/Message Lumen/).fill('/viva-practice');
  await expect(other.getByRole('option', { name: /viva-practice/ }).first()).toBeVisible();
  await ctx.close();
});

test('badges come from real use; the idea board takes ideas, votes and an admin reply', async ({ page, request }) => {
  await signUp(page, 'Mitali Ghosh');
  await send(page, 'Hello Lumen');
  await page.goto('/community?tab=badges');
  await expect(page.getByRole('status').filter({ hasText: '🎉 New: First words' })).toBeVisible();
  await expect(page.getByRole('listitem', { name: /^First words: earned/ })).toBeVisible();
  await expect(page.getByRole('listitem', { name: 'Chatterbox: not yet earned' })).toBeVisible();

  await page.getByRole('tab', { name: '🗳 Feature ideas' }).click();
  const idea = `Offline mode ${Date.now()}`;
  await page.getByLabel('Idea title').fill(idea);
  await page.getByLabel('Idea details').fill('For train journeys with no network.');
  await page.getByRole('button', { name: 'Suggest' }).click();
  const card = page.getByRole('listitem').filter({ hasText: idea });
  await expect(card.getByRole('button', { name: `Remove my vote for ${idea}` })).toContainText('1');
  await card.getByRole('button', { name: `Remove my vote for ${idea}` }).click();
  await expect(card.getByRole('button', { name: `Vote for ${idea}` })).toContainText('0');
  await card.getByRole('button', { name: `Vote for ${idea}` }).click();
  await expect(card.getByRole('button', { name: `Remove my vote for ${idea}` })).toContainText('1');

  const token = await adminToken(request);
  const list = await (await request.get(`${API}/api/community/ideas?sort=new`, { headers: { authorization: `Bearer ${token}` } })).json();
  const id = list.ideas.find((i) => i.title === idea).id;
  expect((await request.patch(`${API}/api/admin/ideas/${id}`, { headers: { authorization: `Bearer ${token}` }, data: { status: 'planned', adminReply: 'Planned for next month.' } })).ok()).toBe(true);
  await page.reload();
  await expect(card).toContainText('Planned');
  await expect(card).toContainText('Team: Planned for next month.');
  await page.goto('/');
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(page.getByText(`💡 “${idea}” is planned`)).toBeVisible();
});

test('what\'s new: an admin note pops up once for people who have not seen it', async ({ page, request }) => {
  await signUp(page, 'Kabir Paul');
  await expect(page.getByRole('dialog', { name: "What's new in Lumen" })).toHaveCount(0);
  const title = `New: exam countdown ${Date.now()}`;
  const token = await adminToken(request);
  expect((await request.post(`${API}/api/admin/whats-new`, { headers: { authorization: `Bearer ${token}` }, data: { title, body: 'See how many days are left.' } })).ok()).toBe(true);
  await page.reload();
  const dialog = page.getByRole('dialog', { name: "What's new in Lumen" });
  await expect(dialog).toContainText(title);
  await dialog.getByRole('button', { name: 'Got it' }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await expect(page.getByPlaceholder(/Message Lumen/)).toBeVisible();
  await expect(page.getByRole('dialog', { name: "What's new in Lumen" })).toHaveCount(0);
  await page.goto('/community?tab=news');
  await expect(page.getByRole('tabpanel')).toContainText(title);
});

test('developers: an API key works once copied, a Discord webhook gets a chat summary, bridges wait for keys', async ({ page, request }) => {
  await signUp(page, 'Dev Roy');
  await send(page, 'What is a linked list?');
  await openDevelopers(page);
  await page.getByLabel('Key name').fill('My script');
  await page.getByRole('button', { name: 'Create key' }).click();
  const key = await page.getByLabel('New API key').inputValue();
  expect(key).toMatch(/^lmn_[0-9a-f]{8}_/);
  const ask = await request.post(`${API}/api/v1/ask`, { headers: { authorization: `Bearer ${key}` }, data: { question: 'Ping from a script' } });
  expect((await ask.json()).answer).toContain('Ping from a script');
  await page.getByRole('button', { name: 'I saved it' }).click();
  await expect(page.getByLabel('New API key')).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: 'My script' })).toContainText('lmn_');

  // Only Discord/Slack webhook links are accepted.
  await page.getByLabel('Webhook URL').fill('https://example.com/hook');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Paste a Discord webhook' })).toBeVisible();
  await page.getByLabel('Webhook URL').fill('https://discord.com/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz_ABC-123');
  await page.getByLabel('Webhook name').fill('Study server');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('discord.com/…/123456789012')).toBeVisible();
  await page.getByRole('button', { name: 'Send test' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Sent: ok (204)' })).toBeVisible();

  await expect(page.getByLabel('Telegram bridge')).toContainText('Not set up on this server yet');
  await expect(page.getByLabel('WhatsApp bridge')).toContainText('Not set up on this server yet');
  await page.getByRole('button', { name: 'Close settings' }).click();

  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('menuitem', { name: 'Send summary to Discord/Slack…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Send summary' });
  await expect(dialog.getByLabel('Webhook')).toContainText('Discord: Study server');
  await dialog.getByRole('button', { name: 'Summarise and send' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Posted ✓');
});
