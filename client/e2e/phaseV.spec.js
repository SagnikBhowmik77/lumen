// Phase V in the browser: games in a group room (two people, live) and the daily challenge.
import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const API = 'http://localhost:8761';
const apiCall = (page, method, path, body) => page.evaluate(async ([m, p, b, base]) => {
  const res = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', authorization: `Bearer ${localStorage.getItem('lumen.token')}` }, body: b ? JSON.stringify(b) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
}, [method, path, body, API]);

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
  await page.reload();
  await expect(page.getByLabel('Room tools')).toBeVisible();
  await expect(friend.getByLabel('Room tools')).toBeVisible();
  return { chatId, friend, ctx };
}
const games = (p) => p.getByRole('complementary', { name: 'Room games' });
async function openGames(p) {
  await p.getByLabel('Room tools').getByRole('button', { name: 'Games' }).click();
  await expect(games(p)).toBeVisible();
}

test('quiz battle: both players see each question live, the answer is revealed when everyone has answered, and the result is posted', async ({ page, browser }) => {
  const { friend, ctx } = await room(page, browser);
  await openGames(page);
  await openGames(friend);
  await games(page).getByLabel('Topic').fill('Cricket');
  await games(page).getByLabel('Rounds').fill('3');
  await games(page).getByRole('button', { name: '▶ Start' }).click();

  const q1 = (p) => games(p).getByRole('group', { name: 'Question 1 of 3' });
  await expect(q1(page)).toContainText('Who led India to the 1983 World Cup?');
  await expect(q1(friend)).toContainText('Who led India to the 1983 World Cup?');
  await expect(games(friend).getByLabel('Time left')).toBeVisible();
  await expect(page.getByText(/🎮 Asha Das started/)).toBeVisible(); // posted to the chat

  await q1(page).getByRole('button', { name: /Kapil Dev/ }).click();
  await expect(games(page)).toContainText('Locked in');
  await q1(friend).getByRole('button', { name: /Sunil Gavaskar/ }).click();
  for (const p of [page, friend]) {
    const last = games(p).getByLabel('Last question');
    await expect(last).toContainText('✅ Kapil Dev');
    await expect(last).toContainText('✓ Asha Das +1');
    await expect(last).toContainText('✗ Ravi Sen');
    await expect(games(p).getByRole('group', { name: 'Question 2 of 3' })).toContainText('Where is Eden Gardens?');
  }
  await expect(games(friend).getByRole('button', { name: 'End game' })).toHaveCount(0);
  await games(page).getByRole('button', { name: 'End game' }).click();
  await expect(games(friend)).toContainText('🏁 Game over');
  await expect(games(friend).getByLabel('Scores')).toContainText('🥇 Asha Das');
  await expect(friend.getByText(/🏁 ⚡ Quiz battle: Cricket — 🥇 Asha Das 1\d\d/)).toBeVisible();
  await games(friend).getByRole('button', { name: '🎲 New game' }).click();
  await expect(games(friend).getByLabel('Room leaderboard')).toContainText('1. Asha Das');
  await ctx.close();
});

test('word chain with the dictionary and Lumen; then the Dungeon Master story moves on with both players\' actions', async ({ page, browser }) => {
  const { friend, ctx } = await room(page, browser);
  await openGames(page);
  await openGames(friend);
  await games(page).getByLabel('Game', { exact: true }).selectOption('wordchain');
  await games(page).getByRole('button', { name: '▶ Start' }).click();
  const letterOf = async (p) => (await games(p).locator('b.uppercase').innerText()).toLowerCase();
  const L = await letterOf(friend);
  await games(friend).getByLabel('Your word').fill(`${L}qqz`);
  await games(friend).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(games(friend).getByRole('status')).toContainText('is not in the dictionary');
  await games(friend).getByLabel('Your word').fill(`${L}andmark`);
  await games(friend).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(games(page).getByLabel('Chain')).toContainText(`${L}andmark`);
  await expect(games(page).locator('b.uppercase')).toHaveText('k');
  await games(page).getByRole('button', { name: "🤖 Lumen's turn" }).click();
  await expect(games(friend).getByLabel('Chain')).toContainText('kombat');
  await games(page).getByRole('button', { name: 'End game' }).click();
  await expect(games(page)).toContainText('🏁 Game over');

  await games(page).getByRole('button', { name: '🎲 New game' }).click();
  await games(page).getByLabel('Game', { exact: true }).selectOption('dungeon');
  await games(page).getByRole('button', { name: '▶ Start' }).click();
  await expect(games(friend).getByLabel('Story')).toContainText('A carved door creaks open.');
  await games(page).getByLabel('What you do').fill('I light the lamp');
  await games(page).getByRole('button', { name: 'Send', exact: true }).click();
  await games(friend).getByLabel('What you do').fill('I search the floor');
  await games(friend).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(games(page).getByLabel('Waiting actions')).toContainText('Ravi Sen: I search the floor');
  await games(friend).getByRole('button', { name: '📜 What happens next?' }).click();
  await expect(games(page).getByLabel('Story')).toContainText('Asha Das: I light the lamp · Ravi Sen: I search the floor');
  await expect(games(page).getByLabel('Story')).toContainText('a hidden key glints on the floor');
  await expect(games(page).getByLabel('Scores')).toContainText('Ravi Sen');
  await ctx.close();
});

test('20 Questions: Lumen keeps the secret until someone guesses it', async ({ page, browser }) => {
  const { friend, ctx } = await room(page, browser);
  await openGames(page);
  await openGames(friend);
  await games(page).getByLabel('Game', { exact: true }).selectOption('twenty');
  await games(page).getByLabel('Topic').fill('a fruit');
  await games(page).getByRole('button', { name: '▶ Start' }).click();
  await expect(games(friend)).toContainText('Lumen is thinking of a fruit. 0 / 20 questions.');
  await games(friend).getByLabel('Your question').fill('Is it an animal?');
  await games(friend).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(games(page).getByLabel('Questions asked')).toContainText('Is it an animal? → No');
  await expect(games(page)).not.toContainText('mango');
  await games(page).getByLabel('Your question').fill('Is it a mango?');
  await games(page).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(games(friend)).toContainText('The secret was mango — guessed by Asha Das!');
  await expect(games(friend).getByLabel('Scores')).toContainText('190');
  await ctx.close();
});

test('daily challenge: in Bengali, one try, the answer explained, on the leaderboard', async ({ page }) => {
  await signUp(page, 'Mitu Roy');
  await page.goto('/play');
  const daily = page.getByRole('region', { name: 'Daily challenge' });
  await expect(daily).toContainText('How much is the ball?');
  await daily.getByLabel('Challenge language').selectOption('bn');
  await expect(daily).toContainText('বলের দাম কত?');
  await daily.getByRole('button', { name: /^[A-D]\.৫ টাকা$/ }).click();
  await expect(daily.getByLabel('Your result')).toContainText('✅ Right, in');
  await expect(daily.getByLabel('Your result')).toContainText('বল ৫ + ব্যাট ১০৫ = ১১০');
  await expect(daily.getByLabel('Your result')).toContainText('Streak: 1 day');
  await expect(daily.getByRole('button', { name: /^[A-D]\.১০ টাকা$/ })).toBeDisabled();
  await expect(page.getByRole('region', { name: 'Fastest today' })).toContainText('1. You');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Daily challenge' }).getByLabel('Your result')).toContainText('✅ Right');
});
