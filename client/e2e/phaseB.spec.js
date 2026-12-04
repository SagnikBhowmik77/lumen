import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

const reply = (page) => page.locator('[data-reply]').last();

test('reactions, save to the Saved page and pin to the top of the chat', async ({ page }) => {
  await signUp(page);
  await send(page, 'Tell me about Kolkata');
  await page.getByRole('button', { name: 'Add a reaction' }).click();
  await page.getByRole('menuitem', { name: 'React ❤️' }).click();
  await expect(page.getByRole('button', { name: '❤️ 1' })).toHaveAttribute('aria-pressed', 'true');

  // Less-used actions live in the reply's "More actions" menu.
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Pin to top of chat' }).click();
  await expect(page.getByRole('button', { name: /📌 1 pinned/ })).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Save message' }).click();
  await expect(page.getByText(/Saved\. Find it on the Saved page/)).toBeVisible();

  // Pages beyond chat are in the sidebar's Explore menu.
  await page.getByRole('button', { name: 'Explore' }).click();
  await page.getByRole('menuitem', { name: 'Saved messages' }).click();
  await expect(page.getByRole('heading', { name: 'Saved messages', level: 1 })).toBeVisible();
  await expect(page.getByText(/Test reply to: Tell me about Kolkata/)).toBeVisible();
  await page.getByRole('link', { name: /About Tell me about Kolkata/ }).click();
  await expect(reply(page)).toContainText('Tell me about Kolkata');
});

test('rewrite chips make a labelled new version, and two versions can be compared', async ({ page }) => {
  await signUp(page);
  await send(page, 'Explain gravity');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Rewrite', exact: true }).click();
  await page.getByRole('button', { name: 'Shorter' }).click();
  await expect(page.getByText('Shorter version')).toBeVisible();
  await expect(page.getByText('2/2')).toBeVisible();
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Compare versions' }).click();
  await expect(page.getByTestId('version-diff')).toContainText('Explain gravity');
  await expect(page.getByLabel('Older version')).toHaveValue('0');
});

test('copy a chat from a message, and a side thread whose summary merges back', async ({ page }) => {
  await signUp(page);
  await send(page, 'What is DNA?');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Open a side thread about this' }).click();
  await expect(page.getByText(/Side thread about:/)).toBeVisible();
  await send(page, 'What does the double helix mean?');
  await page.getByRole('button', { name: 'Merge summary into main chat' }).click();
  await expect(page.getByText('From a side thread')).toBeVisible();

  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Copy to a new chat from here' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/\(copy\)$/);
  await expect(page.getByRole('navigation', { name: 'Chats' })).toContainText('(copy)');
});

test('a temporary chat is not listed, says so, and can be deleted at once', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'New temporary chat' }).click();
  await expect(page.getByRole('note').filter({ hasText: 'Temporary chat' })).toBeVisible();
  await send(page, 'A private question');
  await expect(page.getByRole('navigation', { name: 'Chats' })).toContainText('No chats yet');
  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('menuitem', { name: 'Delete this temporary chat now' }).click();
  await expect(page.getByRole('heading', { name: /what can I help with/ })).toBeVisible();
});

test('export as Markdown, and a public share link marked as AI-generated', async ({ page, context }) => {
  await signUp(page);
  await send(page, 'Plan a picnic');
  await page.getByRole('button', { name: 'Chat options' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: 'Export as Markdown' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.md$/);

  await page.getByRole('button', { name: 'Chat options' }).click();
  await page.getByRole('menuitem', { name: 'Share link…' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByLabel('Share link').inputValue();
  expect(link).toMatch(/\/share\/[\w-]{24}$/);
  const pub = await context.newPage();
  await pub.goto(link);
  await expect(pub.getByRole('note')).toContainText('AI-generated');
  await expect(pub.getByText('Plan a picnic').first()).toBeVisible();
});

test('composer: saved drafts, slash prompts, long paste as an attachment, ✨ improve', async ({ page }) => {
  await signUp(page);
  const box = page.getByLabel('Message', { exact: true });
  await box.fill('A half-written thought');
  await page.reload();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue('A half-written thought');

  await page.getByLabel('Message', { exact: true }).fill('/em');
  await expect(page.getByRole('option', { name: /\/email/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/Write a short, polite email/);

  await page.getByLabel('Message', { exact: true }).fill('');
  await page.getByLabel('Message', { exact: true }).focus();
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    document.getElementById('composer-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, 'notes line\n'.repeat(400));
  await expect(page.getByText(/Pasted text 1 · 4,400 chars/)).toBeVisible();

  await page.getByLabel('Message', { exact: true }).fill('tell me about photosynthesis pls');
  await page.getByRole('button', { name: 'Improve my question' }).click();
  await expect(page.getByText('A clearer way to ask')).toBeVisible();
  await page.getByRole('button', { name: 'Use this' }).click();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(/Test reply/);
});

test('drag a text file in, highlight-to-ask, question navigator, keyboard shortcuts', async ({ page }) => {
  await signUp(page);
  const file = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['Notes from class: mitosis has four phases.'], 'class-notes.txt', { type: 'text/plain' }));
    return dt;
  });
  await page.dispatchEvent('main', 'drop', { dataTransfer: file });
  await expect(page.getByText(/class-notes\.txt · 42 chars/)).toBeVisible();
  await send(page, 'Summarise my notes');
  await expect(page.locator('#composer-input')).toHaveValue('');

  await send(page, 'Second question');
  await send(page, 'Third question');
  await page.getByRole('button', { name: 'Questions in this chat' }).click();
  await expect(page.getByRole('navigation', { name: 'Questions in this chat' }).getByRole('listitem')).toHaveCount(3);

  await reply(page).evaluate((el) => {
    const range = document.createRange();
    const text = el.querySelector('strong').firstChild;
    range.setStart(text, 0);
    range.setEnd(text, text.length);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await page.getByRole('button', { name: 'Ask about this' }).click();
  await expect(page.locator('#composer-input')).toHaveValue('> Test reply\n\n');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Phase P: Ctrl+K opens the command palette; its "Search all messages" focuses the chat search.
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: 'Command' })).toBeFocused();
  await page.keyboard.type('search all');
  await page.keyboard.press('Enter');
  await expect(page.locator('#chat-search')).toBeFocused();
});

test('stream speed and my own slash command are saved settings', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByLabel('How replies appear').selectOption('instant');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('Saved')).toBeVisible();
  await dialog.getByRole('tab', { name: 'Prompts' }).click();
  await dialog.getByLabel('Command').fill('exam-notes');
  await dialog.getByLabel('Prompt name').fill('Exam notes');
  await dialog.getByLabel('Prompt text').fill('Make short exam notes on: ');
  await dialog.getByRole('button', { name: 'Add prompt' }).click();
  await expect(dialog.getByText('/exam-notes')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close settings' }).click();
  await page.getByLabel('Message', { exact: true }).fill('/exam');
  await expect(page.getByRole('option', { name: /\/exam-notes/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await send(page, `${await page.getByLabel('Message', { exact: true }).inputValue()}cells`);
  await expect(reply(page)).toContainText('Make short exam notes on: cells');
});
