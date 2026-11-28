// Phase Y: the real browser extension in the installed Google Chrome. Chrome no longer accepts
// --load-extension and Smart App Control blocks Playwright's unsigned Chromium on this machine, so
// Chrome is started with --enable-unsafe-extension-debugging and the extension is loaded over CDP
// (Extensions.loadUnpacked). It talks to the e2e API (8761) with a personal API key.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { test, expect, chromium } from '@playwright/test';

const API = 'http://localhost:8761';
const APP = 'http://localhost:5231';
const EXT = path.resolve(__dirname, '../../extension');
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));

async function chromeWithExtension() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-ext-'));
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--enable-unsafe-extension-debugging', `--user-data-dir=${dir}`,
    '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break; } catch { /* still starting */ }
    await new Promise((r) => { setTimeout(r, 200); });
  }
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const { id } = await (await browser.newBrowserCDPSession()).send('Extensions.loadUnpacked', { path: EXT });
  const ctx = browser.contexts()[0];
  const worker = ctx.serviceWorkers().find((w) => w.url().includes(id))
    ?? await ctx.waitForEvent('serviceworker', { predicate: (w) => w.url().includes(id) });
  const close = async () => { await browser.close().catch(() => {}); proc.kill(); };
  return { ctx, id, worker, close };
}

async function apiKey(request) {
  const email = `e2e-ext-${Date.now()}@example.com`;
  const { token } = await (await request.post(`${API}/api/auth/register`, { data: { name: 'Extension Das', email, password: 'e2e test password 1' } })).json();
  const { key } = await (await request.post(`${API}/api/developer/keys`, { headers: { authorization: `Bearer ${token}` }, data: { name: 'Browser extension' } })).json();
  return { key: key.key, token };
}

test('browser extension: connect with a key, ask about a page, follow up, and the chat is in the app', async ({ request }) => {
  test.skip(!CHROME, 'Google Chrome is not installed');
  const { key, token } = await apiKey(request);
  const { ctx, id, worker, close } = await chromeWithExtension();
  try {
    const newestTab = () => worker.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.id).sort((a, b) => b - a)[0]);

    // Settings: a wrong-looking key is refused before anything is sent; the real one connects.
    const options = await ctx.newPage();
    await options.goto(`chrome-extension://${id}/options.html`);
    await options.getByLabel('API key').fill('not-a-key');
    await options.getByLabel('Lumen server address').fill(API);
    await options.getByLabel('Lumen app address').fill(APP);
    await options.getByRole('button', { name: 'Save and connect' }).click();
    await expect(options.getByRole('status')).toContainText('does not look like a Lumen API key');
    await options.getByLabel('API key').fill(key);
    await options.getByRole('button', { name: 'Save and connect' }).click();
    await expect(options.getByRole('status')).toContainText('Connected as Extension Das');

    // A page to ask about (any http page on localhost; the app's status page will do).
    const site = await ctx.newPage();
    await site.goto(`${APP}/status`);
    const tabId = await newestTab();

    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html?tab=${tabId}`);
    await expect(popup.getByLabel('This page')).toContainText('localhost');
    await popup.getByRole('button', { name: 'Summarise this page' }).click();
    const thread = popup.locator('#thread');
    await expect(thread.locator('.reply').first()).toContainText('Test reply');
    await expect(popup.getByRole('link', { name: 'Open in Lumen' })).toHaveAttribute('href', new RegExp(`^${APP}/\\?chat=[0-9a-f]{24}$`));
    await expect(popup.locator('#usage')).toContainText('left today');

    await popup.getByLabel('Your question').fill('And who runs it?');
    await popup.getByLabel('Your question').press('Enter');
    await expect(thread.locator('.reply')).toHaveCount(2);

    // Reopening the popup on the same page shows the conversation again.
    await popup.reload();
    await expect(popup.locator('#thread .q')).toHaveCount(2);
    await popup.setViewportSize({ width: 380, height: 600 });
    await popup.screenshot({ path: test.info().outputPath('extension-popup.png') });

    // The chat is a normal chat in the account, with both questions.
    const chatId = new URL(await popup.getByRole('link', { name: 'Open in Lumen' }).getAttribute('href')).searchParams.get('chat');
    const chat = await (await request.get(`${API}/api/chats/${chatId}`, { headers: { authorization: `Bearer ${token}` } })).json();
    expect(chat.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual(['Summarise this page', 'And who runs it?']);
    expect(chat.chat.title).toMatch(/^About: /);

    // A browser page cannot be read.
    const blank = await ctx.newPage();
    await blank.goto('about:blank');
    const blankId = await newestTab();
    const popup2 = await ctx.newPage();
    await popup2.goto(`chrome-extension://${id}/popup.html?tab=${blankId}`);
    await expect(popup2.getByText('Lumen can’t read this kind of page')).toBeVisible();
  } finally {
    await close();
  }
});
