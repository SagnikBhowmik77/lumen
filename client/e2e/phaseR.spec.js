// Phase R in the browser: scheduled prompts, workflows, agent mode, MCP and connections.
import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

test('a scheduled news prompt from an idea: saved, run now, and its chat has the headlines', async ({ page }) => {
  await signUp(page, 'Sched Roy');
  await page.goto('/automations');
  await page.getByLabel('Start from an idea').selectOption({ label: 'Morning news in Bengali' });
  await expect(page.getByLabel('Name')).toHaveValue('Morning news in Bengali');
  await expect(page.getByLabel('News language')).toHaveValue('bn');
  await page.getByRole('button', { name: 'Save schedule' }).click();
  const item = page.getByRole('listitem', { name: 'Morning news in Bengali' });
  await expect(item).toContainText('Every day at 08:00 · next');
  await item.getByRole('button', { name: 'Run now' }).click();
  await expect(page.getByRole('status')).toContainText('ran. Open its chat to read it.', { timeout: 20_000 });
  await expect(item).toContainText(': ok');
  // Paused: no next run.
  await item.getByLabel('Morning news in Bengali on').uncheck();
  await expect(item).toContainText('paused');
  await item.getByRole('link', { name: 'open chat' }).click();
  await expect(page.getByText('1. Metro line opens in Kolkata (The Telegraph)')).toBeVisible();
  await expect(page.getByText('Test reply', { exact: true }).last()).toBeVisible();
});

test('a workflow: text → summary → notify runs step by step with results', async ({ page }) => {
  await signUp(page, 'Flow Sen');
  await page.goto('/automations?tab=workflows');
  await page.getByRole('button', { name: '＋ New workflow' }).click();
  await page.getByLabel('Workflow name').fill('Class notes');
  await page.getByLabel('Step 1 text').fill('Photosynthesis turns light into chemical energy.');
  await page.getByRole('button', { name: '＋ Add a step' }).click();
  await expect(page.getByLabel('Step 3', { exact: true })).toHaveValue('notify');
  await page.getByRole('button', { name: 'Save workflow' }).click();
  const wf = page.getByRole('listitem', { name: 'Class notes' });
  await expect(wf).toContainText('✏️ Start from text → 📝 Summarise → 🔔 Notify me');
  await wf.getByRole('button', { name: '▶ Run' }).click();
  const runs = page.getByRole('region', { name: 'Recent runs' });
  await expect(runs).toContainText('✅ Class notes', { timeout: 20_000 });
  await expect(runs.getByLabel('done')).toHaveCount(3);
  // A workflow must start with a source step.
  await page.getByRole('button', { name: '＋ New workflow' }).click();
  await expect(page.getByLabel('Step 1', { exact: true }).locator('option')).toHaveText(['💬 Start from a chat', '📄 Start from a file', '🔗 Start from a web page', '✏️ Start from text']);
});

test('agent mode: plan, a calculator step, the answer, and saving it as a chat', async ({ page }) => {
  await signUp(page, 'Agent Das');
  await page.goto('/automations?tab=agent');
  await page.getByLabel('🤖 Give Lumen a bigger task').fill('What does a ₹1250 a month server cost a year with GST?');
  await page.getByRole('button', { name: 'Start' }).click();
  const task = page.getByRole('region', { name: 'Agent task' });
  await expect(task).toContainText('✅ Done', { timeout: 20_000 });
  await expect(task).toContainText('[1] Work out the yearly cost');
  await task.getByText('What it found').click();
  await expect(task).toContainText('(1250*12)*1.18 = 17700');
  await expect(task).toContainText('Test reply');
  await task.getByRole('button', { name: '💬 Save as a chat' }).click();
  await task.getByRole('link', { name: 'Open the chat' }).click();
  await expect(page.getByText('Agent steps')).toBeVisible();
});

test('connections: Google and Notion wait for keys; an MCP server is tested, added and switched off', async ({ page }) => {
  await signUp(page, 'Mcp Bose');
  await page.goto('/automations?tab=connections');
  await expect(page.getByLabel('Google', { exact: true })).toContainText('Not set up on this server yet');
  await expect(page.getByLabel('Notion', { exact: true })).toContainText('Not set up on this server yet');
  await page.getByLabel('Server address').fill('https://mcp.example.com/mcp');
  await page.getByLabel('Access token').fill('tok-123');
  await page.getByRole('button', { name: 'Test' }).click();
  await expect(page.getByRole('status').last()).toContainText('Test Wiki answered (MCP 2025-06-18): ask_wiki_question');
  await page.getByRole('button', { name: 'Add server' }).click();
  const server = page.getByRole('listitem', { name: 'Test Wiki' });
  await expect(server).toContainText('Tools: ask_wiki_question');
  await expect(server.getByTitle('Has a token')).toBeVisible();
  await server.getByLabel('Test Wiki on').uncheck();
  await expect(server.getByLabel('Test Wiki on')).not.toBeChecked();
  // The agent no longer lists its tool.
  await page.goto('/automations?tab=agent');
  await expect(page.getByText(/Tools: web_search/)).not.toContainText('ask_wiki_question');
});

test('a reply’s ✉️ Gmail draft says Google is not set up yet; the palette opens Automations', async ({ page }) => {
  await signUp(page, 'Mail Ghosh');
  await send(page, 'write a short email to my team');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Save as a Gmail draft' }).click();
  await expect(page.getByText('Gmail drafts are not set up on this server yet.')).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox', { name: 'Command' }).fill('automations');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/automations/);
  await expect(page.getByRole('heading', { name: 'Automations', level: 1 })).toBeVisible();
});
