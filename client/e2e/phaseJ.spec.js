import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const apiCall = (page, method, path, body) => page.evaluate(async ([m, p, b, base]) => {
  const res = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('lumen.token')}` }, body: b ? JSON.stringify(b) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}, [method, path, body, API]);

// The host starts a chat and invites a friend, who joins through the link; both have it open.
async function room(page, browser) {
  await signUp(page, 'Asha Das');
  await send(page, 'Hello room');
  const chatId = new URL(page.url()).searchParams.get('chat');
  const invite = await apiCall(page, 'POST', `/api/chats/${chatId}/room/invite`);
  const ctx = await browser.newContext();
  const friend = await ctx.newPage();
  await signUp(friend, 'Ravi Sen');
  await friend.goto(`/join/${invite.body.token}`);
  await friend.getByRole('button', { name: 'Join the room' }).click();
  await friend.goto(`/?chat=${chatId}`);
  await expect(friend.locator('.whitespace-pre-wrap', { hasText: 'Hello room' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Room tools')).toBeVisible();
  return { chatId, friend, ctx };
}
async function post(page, text) {
  await page.getByLabel('Message', { exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

test('host rules: Lumen answers only when @mentioned; anonymous questions; everyone sees it live', async ({ page, browser }) => {
  const { friend, ctx } = await room(page, browser);
  await page.getByRole('button', { name: 'Group room', exact: true }).click();
  const rules = page.getByRole('region', { name: 'Room rules' }).or(page.getByLabel('Room rules'));
  await rules.getByLabel('When Lumen answers').selectOption('mention');
  await rules.getByLabel('Allow anonymous questions').check();
  await expect(rules.getByRole('status')).toHaveText('Saved');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(friend.getByLabel('Room tools')).toContainText('Lumen answers only when someone writes @Lumen');

  const before = await friend.getByRole('button', { name: 'Regenerate' }).count();
  await post(friend, 'anyone hungry?');
  await expect(friend.getByRole('status').filter({ hasText: 'Write @Lumen' })).toBeVisible();
  await expect(page.getByText('anyone hungry?', { exact: true })).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Regenerate' })).toHaveCount(before);
  await send(friend, '@Lumen ideas near Park Street?');
  await expect(page.locator('[data-reply]').last()).toContainText('@Lumen ideas near Park Street?');

  await friend.getByLabel('Ask anonymously').check();
  await post(friend, 'is the exam hard? @lumen');
  await expect(page.getByText('Anonymous', { exact: true })).toBeVisible();
  await expect(page.locator('[data-reply]').last()).toContainText('Anonymous: is the exam hard?');
  await ctx.close();
});

test('catch me up, decide with a poll, shared to-dos and a bill split', async ({ page, browser }) => {
  const { friend, ctx } = await room(page, browser);
  await send(page, 'Trip is on Saturday. Ravi can you book the cab?');
  await friend.getByRole('button', { name: 'Catch me up' }).click();
  await expect(friend.getByRole('region', { name: 'Catch-up' })).toContainText('For you');

  friend.once('dialog', (d) => d.accept('Where do we eat?'));
  await friend.getByRole('button', { name: 'Help us decide' }).click();
  await expect(page.getByText("Let's decide: Where to eat")).toBeVisible();
  const poll = page.getByLabel('Poll').last();
  await poll.getByRole('button', { name: /Arsalan/ }).click();
  await expect(friend.getByLabel('Poll').last()).toContainText('1 vote');

  await page.getByRole('button', { name: 'To-dos' }).click();
  await friend.getByRole('button', { name: 'To-dos' }).click();
  await friend.getByLabel('New to-do').fill('Book the cab');
  await friend.getByRole('button', { name: 'Add', exact: true }).click();
  const hostList = page.getByLabel('Shared to-dos');
  await expect(hostList).toContainText('Book the cab');
  await expect(hostList).toContainText('added by Ravi Sen');
  await hostList.getByRole('checkbox', { name: 'Book the cab' }).check();
  await expect(friend.getByLabel('Shared to-dos')).toContainText('done by Asha Das');

  await friend.getByRole('button', { name: 'Split a bill' }).click();
  const bill = friend.getByRole('dialog', { name: 'Split a bill' });
  await bill.getByLabel('Bill text').fill('Biryani 600\nKebab 400\nGST 100');
  await bill.getByRole('button', { name: 'Read the bill' }).click();
  await expect(bill.getByLabel('Shares')).toBeVisible(); // the dialog grows (and re-centres) when the shares arrive
  await bill.getByLabel('Asha Das had Kebab').uncheck({ force: true });
  await bill.getByLabel('Who paid').selectOption('Ravi Sen');
  await expect(bill.getByLabel('Shares')).toContainText('₹330 → owes Ravi ₹330');
  await bill.getByRole('button', { name: 'Post to the room' }).click();
  await expect(page.getByText('Bill split')).toBeVisible();
  await ctx.close();
});

test('story builder in a room: everyone votes, then continue with the winner; read the room in my language', async ({ page, browser }) => {
  const { friend, ctx } = await room(page, browser);
  await page.getByRole('button', { name: 'Chat mode' }).click();
  await page.getByRole('dialog', { name: 'Chat mode' }).getByRole('radio', { name: /Story builder/ }).click();
  await page.getByRole('button', { name: 'Use this mode' }).click();
  await send(page, 'Start a story about Mitu');
  const vote = friend.getByRole('group', { name: 'Vote: what happens next?' }).last();
  await vote.getByRole('button', { name: /Open the door/ }).click();
  await expect(page.getByRole('group', { name: 'Vote: what happens next?' }).last()).toContainText('1 vote');
  await page.getByRole('button', { name: 'Continue with “Open the door”' }).click();
  await expect(page.locator('.whitespace-pre-wrap', { hasText: 'Open the door' })).toBeVisible();

  await friend.getByLabel('Read the room in').selectOption('bn');
  await expect(friend.getByLabel('Translation').first()).toContainText('[Bengali]');
  await ctx.close();
});
