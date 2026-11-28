import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

// 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const reply = (page) => page.locator('[data-reply]').last();

test('send a photo with a question: thumbnail before sending, image in the conversation after', async ({ page }) => {
  await signUp(page);
  await page.getByLabel('Choose images').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG });
  const pending = page.getByLabel('Images to send').getByRole('img', { name: 'receipt.png' });
  await expect(pending).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
  await send(page, 'What is the total?');
  await expect(page.getByLabel('Images to send')).toHaveCount(0);
  const sent = page.locator('main').getByRole('img', { name: 'receipt.png' });
  await expect(sent).toBeVisible();
  // The image really loads through its signed link.
  await expect.poll(() => sent.evaluate((img) => img.complete && img.naturalWidth)).toBe(1);
});

test('web search for one message: Wikipedia sources when Google search is not available', async ({ page }) => {
  await signUp(page);
  const toggle = page.getByRole('button', { name: 'Search the web' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await send(page, 'Which state is Kolkata the capital of?');
  const sources = page.getByLabel('Sources').last();
  await expect(sources).toContainText('Searched Wikipedia');
  await expect(sources.getByRole('link', { name: /Kolkata/ })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Kolkata');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

test('a link in a message is read, and the page is shown as a source', async ({ page }) => {
  await signUp(page);
  await send(page, 'Summarise https://example.com/article please');
  const sources = page.getByLabel('Sources').last();
  await expect(sources).toContainText('Pages read');
  await expect(sources.getByRole('link', { name: /Example page/ })).toHaveAttribute('href', 'https://example.com/article');
});

test('a photo of a page and a CSV become files to chat with; answers cite them', async ({ page }) => {
  await signUp(page);
  await send(page, 'Hello');
  await page.getByLabel('Choose a file to chat with').setInputFiles({ name: 'notice.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('notice.png').first()).toBeVisible();
  await expect(page.getByText(/Reading/)).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText(/· Ready/).first()).toBeVisible();
  await page.getByLabel('Choose a file to chat with').setInputFiles({ name: 'menu.csv', mimeType: 'text/csv', buffer: Buffer.from('item,price\nTea,20\nCoffee,40\n') });
  await expect(page.getByText(/menu\.csv/).first()).toBeVisible();
  await expect(page.getByText(/Reading/)).toHaveCount(0, { timeout: 30_000 });
  await send(page, 'When is the physics exam? Exam notice please');
  await expect(page.getByText(/notice\.png, p\. 1/).last()).toBeVisible();
});

test('canvas: open a reply beside the chat, AI changes only the selected part, undo', async ({ page }) => {
  await signUp(page);
  await send(page, 'Write a short note to my teacher');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Open in canvas' }).click();
  const canvas = page.getByRole('complementary', { name: 'Canvas' });
  const box = canvas.getByLabel('Canvas text');
  await expect(box).toHaveValue(/Test reply/);
  const original = await box.inputValue();
  await box.evaluate((el) => { el.focus(); el.setSelectionRange(0, 13); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });
  await expect(canvas.getByText(/change the selected part \(13 characters\)/)).toBeVisible();
  await canvas.getByLabel('What should change').fill('make it formal');
  await canvas.getByRole('button', { name: 'Change' }).click();
  await expect(box).toHaveValue(`CHANGED PART${original.slice(13)}`);
  await canvas.getByRole('button', { name: '↶ Undo' }).click();
  await expect(box).toHaveValue(original);
  await canvas.getByRole('button', { name: 'Use in message' }).click();
  await expect(page.locator('#composer-input')).toHaveValue(original);
  await canvas.getByRole('button', { name: 'Close canvas' }).click();
  await expect(canvas).toHaveCount(0);
});

test('drop an image onto the chat to send it', async ({ page }) => {
  await signUp(page);
  const dt = await page.evaluateHandle((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    return data;
  }, PNG.toString('base64'));
  await page.dispatchEvent('main', 'drop', { dataTransfer: dt });
  await expect(page.getByLabel('Images to send').getByRole('img', { name: 'dropped.png' })).toBeVisible();
  await send(page, 'Describe it');
  await expect(reply(page)).toContainText('Describe it');
});
