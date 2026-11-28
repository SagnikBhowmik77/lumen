// Phase U in the browser: money by chat with charts and budgets, habits, medicine reminders,
// the trip planner (with a forecast) and gift ideas.
import { test, expect } from '@playwright/test';
import { signUp } from './helpers.js';

const istDay = (plus = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + plus * 86_400_000));

test('money: expenses by chat, a question, the AI fallback, budgets and delete', async ({ page }) => {
  await signUp(page, 'Money Paul');
  await page.goto('/life');
  const chat = page.getByRole('region', { name: 'Money chat' });
  await page.getByLabel('What you spent').fill('lunch 250, auto 60');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(chat).toContainText('Saved ₹250');
  await expect(chat).toContainText('₹60');
  await expect(page.getByLabel('Month total')).toHaveText('₹310');
  await expect(page.getByRole('img', { name: /Daily spending/ })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Spending by category' })).toContainText('food');

  await page.getByLabel('What you spent').fill('how much on food this month?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(chat.getByText(/₹250/).last()).toBeVisible();

  // No digits: the rules give up and the AI reads it.
  await page.getByLabel('What you spent').fill('topped up my metro card with a hundred and twenty');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(chat).toContainText('Saved ₹120 metro card top-up (travel)');
  await expect(page.getByLabel('Month total')).toHaveText('₹430');

  await page.getByLabel('Budget for').selectOption('food');
  await page.getByLabel('Budget amount').fill('200');
  await page.getByRole('button', { name: 'Set', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Budgets' })).toContainText('₹250 / ₹200 (125%)');

  await page.getByRole('button', { name: /Delete .*₹60/ }).click();
  await expect(page.getByLabel('Month total')).toHaveText('₹370');
});

test('habits: add, check in today, streak, pause', async ({ page }) => {
  await signUp(page, 'Habit Ghosh');
  await page.goto('/life?tab=habits');
  await page.getByLabel('Habit name').fill('Read 20 pages');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const habit = page.getByRole('listitem', { name: 'Read 20 pages' });
  await expect(habit).toContainText('0 day streak');
  await habit.getByRole('button', { name: 'Read 20 pages done today' }).click();
  await expect(habit).toContainText('1 day streak · 1 done');
  await expect(habit.getByRole('button', { name: 'Read 20 pages done today' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.getByRole('listitem', { name: 'Read 20 pages' })).toContainText('1 day streak');
  await page.getByRole('listitem', { name: 'Read 20 pages' }).getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByRole('listitem', { name: 'Read 20 pages' }).getByRole('button', { name: 'Restore' })).toBeVisible();
});

test('medicines: the doctor note, a reminder with two times, marked taken', async ({ page }) => {
  await signUp(page, 'Med Bose');
  await page.goto('/life?tab=medicines');
  await expect(page.getByRole('note')).toContainText('does not give medical advice');
  await page.getByLabel('Medicine name').fill('Vitamin D3');
  await page.getByLabel('Dose as prescribed').fill('1 tablet');
  await page.getByRole('button', { name: '＋ time' }).click();
  await page.getByRole('button', { name: 'Add reminder' }).click();
  await expect(page.getByRole('listitem', { name: 'Vitamin D3' })).toContainText('08:00, 20:00');
  const today = page.getByRole('region', { name: "Today's doses" });
  await today.getByLabel('Vitamin D3 at 08:00 taken').check();
  await page.reload();
  await expect(page.getByRole('region', { name: "Today's doses" }).getByLabel('Vitamin D3 at 08:00 taken')).toBeChecked();
  await expect(page.getByRole('region', { name: "Today's doses" }).getByLabel('Vitamin D3 at 20:00 taken')).not.toBeChecked();
});

test('trip planner: a plan within budget, with the forecast; gift ideas stay in budget', async ({ page }) => {
  await signUp(page, 'Trip Sen');
  await page.goto('/life?tab=trips');
  await page.getByLabel('Where to').fill('Darjeeling');
  await page.getByLabel('Start date').fill(istDay(3));
  await page.getByLabel('Total budget').fill('20000');
  await page.getByRole('button', { name: 'Plan it' }).click();
  const trip = page.getByRole('region', { name: 'Trip: Darjeeling' });
  await expect(trip).toContainText('Darjeeling on a budget');
  await expect(trip.getByLabel('Trip budget')).toContainText('₹17,000');
  await expect(trip.getByLabel('Trip budget')).toContainText('₹3,000 to spare');
  await expect(trip.getByLabel('Weather')).toContainText('Darjeeling, West Bengal, India');
  await expect(trip.getByLabel('Weather')).toContainText('6–14°C');
  await expect(trip).toContainText('Sunrise at Tiger Hill');
  await expect(page.getByRole('region', { name: 'My trips' })).toContainText('Darjeeling on a budget');

  await page.getByRole('tab', { name: '🎁 Gifts' }).click();
  await page.getByLabel('For whom').fill('my grandmother');
  await page.getByLabel('Occasion').fill('birthday');
  await page.getByRole('button', { name: 'Suggest gifts' }).click();
  const ideas = page.getByRole('region', { name: 'Gift ideas' });
  await expect(ideas).toContainText('Large-print Bengali novel');
  await expect(ideas).toContainText('✂️ A photo album of the family');
  await expect(ideas).not.toContainText('Gold-plated necklace'); // ₹9,000 is far over a ₹2,000 budget
});
