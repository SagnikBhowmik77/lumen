import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

// The test browser has no microphone or voices: stand-ins record what Lumen asks the browser to
// say, and "hear" one question, then silence.
const fakeSpeech = () => {
  window.__spoken = [];
  window.__heard = 0;
  const voices = [{ name: 'Fake English', lang: 'en-IN' }, { name: 'Fake Bangla', lang: 'bn-IN' }, { name: 'Fake Hindi', lang: 'hi-IN' }];
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(window, 'speechSynthesis', {
    configurable: true,
    value: {
      getVoices: () => voices, cancel() {}, addEventListener() {}, removeEventListener() {},
      speak(u) { window.__spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name ?? '' }); setTimeout(() => u.onend?.(), 20); },
    },
  });
  window.SpeechRecognition = class {
    start() {
      const n = ++window.__heard;
      setTimeout(() => {
        if (n === 1) this.onresult?.({ results: [[{ transcript: 'Hands free question' }]] });
        this.onend?.();
      }, 150);
    }
    stop() { this.onend?.(); }
  };
  window.webkitSpeechRecognition = window.SpeechRecognition;
};

test('fact check by a second model: badge, unsure phrase marked, "Why did it say that?", kept after reload', async ({ page }) => {
  await signUp(page);
  await send(page, 'When did the Howrah Bridge open?');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Fact check with a second model' }).click();
  const why = page.getByRole('region', { name: 'Why did it say that?' });
  await expect(why.getByLabel('Fact check result')).toContainText('Second model disagreed');
  await expect(why).toContainText('the year → It opened in 1943.');
  await expect(why).toContainText('Written by');
  await expect(why).toContainText('No memories used');
  await expect(page.getByRole('button', { name: 'Fact check: Second model disagreed on 1 point' })).toBeVisible();
  const reply = page.locator('[data-reply]').last();
  await expect(reply.locator('mark[data-flag="Test reply"]')).toHaveCount(1);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Fact check: Second model disagreed on 1 point' })).toBeVisible();
  await expect(page.locator('[data-reply]').last().locator('mark[data-flag="Test reply"]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Fact check with a second model' })).toHaveCount(0);
});

test('script toggle and "explain to my parents" (WhatsApp-ready)', async ({ page }) => {
  await signUp(page);
  await send(page, 'ami bhalo achi, tumi kemon acho?');
  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: /Show in another script/ }).click();
  const script = page.getByRole('region', { name: 'Change script' });
  await script.getByRole('button', { name: 'বাংলা' }).click();
  await expect(script).toContainText('বাংলা লিপিতে উত্তর');

  await page.getByRole('button', { name: 'More actions' }).last().click();
  await page.getByRole('menuitem', { name: 'Explain to my parents' }).click();
  const parents = page.getByRole('region', { name: 'Explain to my parents' });
  await parents.getByRole('button', { name: 'Write it simply' }).click();
  await expect(parents.getByLabel('Simple explanation')).toContainText('এটা খুব সহজ');
  await expect(parents.getByRole('link', { name: 'Send on WhatsApp' })).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=%E0%A6%AE/);
});

test('voice settings: a voice per language; mixed-language text is read part by part', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  await signUp(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Voice' }).click();
  await page.getByLabel('বাংলা (Bengali) voice', { exact: true }).selectOption('Fake Bangla');
  await page.getByLabel('Microphone language').selectOption('bn-IN');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.getByRole('button', { name: '▶ Try a mixed-language sentence' }).click();
  const spoken = await page.evaluate(() => window.__spoken);
  expect(spoken.map((s) => s.lang)).toEqual(['en-IN', 'bn-IN', 'en-IN', 'hi-IN']);
  expect(spoken[1]).toMatchObject({ text: 'কাল আমার পরীক্ষা,', voice: 'Fake Bangla' });

  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('tab', { name: 'Voice' }).click();
  await expect(page.getByLabel('বাংলা (Bengali) voice', { exact: true })).toHaveValue('Fake Bangla');
  await expect(page.getByLabel('Microphone language')).toHaveValue('bn-IN');
});

test('hands-free conversation: hears a question, sends it, reads the reply, listens again, stops when quiet', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  await signUp(page);
  await page.getByRole('button', { name: 'Hands-free conversation' }).click();
  await expect(page.locator('.whitespace-pre-wrap', { hasText: 'Hands free question' })).toBeVisible();
  await expect(page.locator('[data-reply]').last()).toContainText('Test reply', { timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => window.__spoken.some((s) => /Test reply/.test(s.text))), { timeout: 15_000 }).toBe(true);
  // After reading it listens again; three silent turns end it.
  await expect(page.getByText('Hands-free stopped after a quiet while.')).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => window.__heard)).toBe(4);
  await expect(page.getByRole('button', { name: 'Hands-free conversation' })).toHaveAttribute('aria-pressed', 'false');
});

test('voice mode: the hands-free strip opens a full-screen orb, and ending it stops hands-free', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  await signUp(page);
  await page.getByRole('button', { name: 'Hands-free conversation' }).click();
  await page.getByLabel('Hands-free status').getByRole('button', { name: 'Full screen' }).click();
  const voice = page.getByRole('dialog', { name: 'Voice mode' });
  await expect(voice).toBeVisible();
  await expect(voice.getByRole('img')).toBeVisible();
  await voice.getByRole('button', { name: 'End conversation' }).click();
  await expect(voice).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Hands-free conversation' })).toHaveAttribute('aria-pressed', 'false');
});
