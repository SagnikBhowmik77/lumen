// Phase T in the browser: scheme finder, form helper, letters / RTI, calendar, farmer mode, low-data mode.
import { test, expect } from '@playwright/test';
import { signUp } from './helpers.js';

// A real 1×1 PNG, so the app can shrink it in the browser before uploading.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('scheme finder: answers → schemes with official links → explained in Bengali', async ({ page }) => {
  await signUp(page, 'Scheme Das');
  await page.goto('/india');
  await page.getByLabel('Age').fill('34');
  await page.getByLabel('Work').selectOption('farmer');
  await page.getByRole('button', { name: 'Find schemes' }).click();
  const list = page.getByRole('region', { name: 'Schemes for you' });
  await expect(list).toContainText('scheme(s) may fit you');
  const kisan = list.getByRole('listitem', { name: 'PM-KISAN' });
  await expect(kisan.getByRole('link', { name: 'Official site ↗' })).toHaveAttribute('href', 'https://pmkisan.gov.in/');
  await expect(list.getByRole('listitem', { name: 'Krishak Bandhu' })).toContainText('You farm in West Bengal.');
  await expect(list).toContainText('Never pay an agent');
  await page.getByRole('button', { name: 'বাংলায় বুঝিয়ে বলো' }).click();
  await expect(page.getByRole('region', { name: 'Schemes for you' }).getByLabel('Explained')).toContainText('বছরে ৬০০০ টাকা');
  // A student in another state: no West Bengal schemes; answers are remembered on this device.
  await page.getByLabel('State').selectOption('Kerala');
  await page.getByLabel('Work').selectOption('student');
  await page.getByRole('button', { name: 'Find schemes' }).click();
  await expect(list.getByRole('listitem', { name: 'National Scholarship Portal' })).toBeVisible();
  await expect(list.getByRole('listitem', { name: 'Krishak Bandhu' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('State')).toHaveValue('Kerala');
});

test('form helper and crop doctor: a photo explained field by field; a crop card with the helpline', async ({ page }) => {
  await signUp(page, 'Form Sen');
  await page.goto('/india?tab=forms');
  await page.getByLabel('Photo of the form').setInputFiles({ name: 'form.png', mimeType: 'image/png', buffer: PNG });
  const guide = page.getByRole('region', { name: 'Form: Income certificate application' });
  await expect(guide).toContainText('1. Name of applicant');
  await expect(guide).toContainText('✍️ BLOCK LETTERS');
  await expect(guide).toContainText('Submit to: BDO office');
  await expect(page.getByRole('region', { name: 'Earlier forms' })).toContainText('Income certificate application');

  await page.goto('/india?tab=farmer');
  await page.getByLabel('Crop', { exact: true }).fill('paddy');
  await page.getByLabel('Photo of the leaves or fruit').setInputFiles({ name: 'leaf.png', mimeType: 'image/png', buffer: PNG });
  const card = page.getByRole('region', { name: /Crop check/ });
  await expect(card).toContainText('Paddy: Leaf blast');
  await expect(card).toContainText('Confidence: not fully sure');
  await expect(card.getByRole('link', { name: '1800-180-1551' })).toHaveAttribute('href', 'tel:18001801551');
});

test('farmer: a 7-day forecast with spraying advice; mandi prices say they need a key', async ({ page }) => {
  await signUp(page, 'Farm Roy');
  await page.goto('/india?tab=farmer');
  await page.getByLabel('Village or town').fill('Bardhaman');
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  const forecast = page.getByLabel('Farm forecast');
  await expect(forecast).toContainText('Bardhaman, Purba Bardhaman, West Bengal');
  await expect(forecast).toContainText('Rain likely: do not spray or apply fertiliser');
  await expect(forecast).toContainText('Calm and dry: a good day for spraying');
  await expect(page.getByText('Mandi prices are not set up on this server yet')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Village or town')).toHaveValue('Bardhaman');
});

test('letters: an RTI drafted, edited and kept; the calendar sets festival and exam reminders', async ({ page }) => {
  await signUp(page, 'Letter Bose');
  await page.goto('/india?tab=letters');
  await expect(page.getByText(/RTI: ₹10 fee/)).toBeVisible();
  await page.getByLabel('To', { exact: true }).fill('Public Information Officer, Kolkata Municipal Corporation');
  await page.getByLabel('What it is about').fill('The status of the road repair in Ward 12 sanctioned in 2025.');
  await page.getByRole('button', { name: 'Write the letter' }).click();
  const letter = page.getByRole('region', { name: 'Letter', exact: true });
  await expect(letter.getByLabel('Letter text')).toHaveValue(/Section 6\(1\) of the RTI Act, 2005/);
  await letter.getByLabel('Letter text').fill('Edited RTI text');
  await letter.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await page.reload();
  await page.getByRole('region', { name: 'My letters' }).getByRole('button', { name: 'RTI: road repair', exact: true }).click();
  await expect(page.getByLabel('Letter text')).toHaveValue('Edited RTI text');

  await page.goto('/india?tab=calendar');
  const fest = page.getByRole('region', { name: 'Festivals and holidays' });
  await expect(fest).toContainText('Test Festival');
  await expect(fest).toContainText('public holiday');
  await fest.getByRole('button', { name: 'Remind me: Test Festival' }).click();
  const mine = page.getByRole('region', { name: 'My reminders' });
  await expect(mine).toContainText('Test Festival');
  // The fixture's date is 20 days ahead in UTC; in IST late at night that is 19 local days.
  await expect(mine).toContainText(/(19|20) days/);
  await expect(fest).toContainText('🔔 set');
  const date = new Date(Date.now() + 9 * 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('Exam name').fill('WBCHSE Physics');
  await page.getByLabel('Exam date').fill(date);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(mine).toContainText(/WBCHSE Physics.*9 days/);
  await mine.getByRole('button', { name: 'Remove WBCHSE Physics' }).click();
  await expect(mine).not.toContainText('WBCHSE Physics');
});

test('low-data mode: Settings switch; chat pictures wait for a tap', async ({ page }) => {
  await signUp(page, 'Data Ghosh');
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox', { name: 'Command' }).fill('general');
  await page.keyboard.press('Enter');
  await page.getByLabel('Low-data mode').selectOption('on');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('html')).toHaveClass(/low-data/);
  await page.keyboard.press('Escape');
  // A picture sent in a chat shows as "Tap to load" until tapped.
  await page.getByLabel('Choose images').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByLabel('Images to send').getByRole('img')).toHaveCount(1);
  await page.getByLabel('Message', { exact: true }).fill('What is in this picture?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const load = page.getByRole('button', { name: /Load picture/ });
  await expect(load).toBeVisible();
  await load.click();
  await expect(page.getByRole('img', { name: /^photo\.(png|jpg)$/ })).toBeVisible();
  await expect(load).toHaveCount(0);
});
