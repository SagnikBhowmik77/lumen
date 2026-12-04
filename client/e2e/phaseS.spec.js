// Phase S in the browser: the studio (live, recorder, podcast, video, pictures) and the sketch pad.
import { test, expect } from '@playwright/test';
import { send, signUp } from './helpers.js';

// Live: stand-in camera and microphone, and a stand-in for Google's Live socket that answers the
// way Gemini Live does (setupComplete, then transcripts and a turnComplete).
async function fakeLive(page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (c) => {
      if (c.video) {
        const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
        const x = cv.getContext('2d'); x.fillStyle = '#d91e1e'; x.fillRect(0, 0, 320, 180);
        return cv.captureStream(5);
      }
      const ctx = new AudioContext(); const o = ctx.createOscillator(); const d = ctx.createMediaStreamDestination(); o.connect(d); o.start();
      return d.stream;
    };
    window.__liveSent = [];
    // Only Google's Live socket is replaced; the app's own Socket.IO connection stays real.
    const Real = window.WebSocket;
    class FakeLive {
      constructor(url) { this.url = url; this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 20); }
      reply(m) { setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }), 20); }
      send(raw) {
        const m = JSON.parse(raw);
        window.__liveSent.push({ url: this.url, kind: Object.keys(m.realtimeInput ?? m)[0] });
        if (m.setup) this.reply({ setupComplete: {} });
        if (m.realtimeInput?.text) {
          this.reply({ serverContent: { outputTranscription: { text: 'I can see a red card.' } } });
          this.reply({ serverContent: { turnComplete: true } });
        }
      }
      close() { this.readyState = 3; }
    }
    function Socket(url, protocols) { return String(url).includes('generativelanguage.googleapis.com') ? new FakeLive(url) : new Real(url, protocols); }
    Object.assign(Socket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
    Socket.prototype = Real.prototype;
    window.WebSocket = Socket;
  });
}

test('live: starts with a one-use token, answers, and the transcript is saved as a chat', async ({ page }) => {
  await fakeLive(page);
  await signUp(page, 'Live Roy');
  await page.goto('/studio?tab=live');
  await expect(page.getByRole('button', { name: 'Camera', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Start live' }).click();
  await expect(page.getByText(/Listening — just talk · \d+:\d\d left/)).toBeVisible();
  await page.getByLabel('Type instead').fill('What colour is this?');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const transcript = page.getByRole('region', { name: 'Transcript' });
  await expect(transcript).toContainText('You: What colour is this?');
  await expect(transcript).toContainText('Lumen: I can see a red card.');
  // The page used the token, never a key; camera frames and microphone audio were sent.
  const sent = await page.evaluate(() => window.__liveSent);
  expect(sent[0].url).toContain('BidiGenerateContentConstrained?access_token=auth_tokens%2Fe2e-one-use');
  await expect.poll(async () => (await page.evaluate(() => window.__liveSent)).some((s) => s.kind === 'video')).toBe(true);
  await page.getByRole('button', { name: 'End', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Ended. 2 line(s) of transcript');
  await page.getByRole('link', { name: 'open the chat' }).click();
  await expect(page.getByText('Transcript of the live camera session:')).toBeVisible();
});

test('recorder: an uploaded recording becomes notes with action items, and a chat', async ({ page }) => {
  await signUp(page, 'Rec Sen');
  await page.goto('/studio?tab=recorder');
  await page.getByLabel('Recording title').fill('History class');
  await page.getByLabel('Choose a recording').setInputFiles({ name: 'class.webm', mimeType: 'audio/webm', buffer: Buffer.alloc(3000, 1) });
  const notes = page.getByRole('region', { name: 'Recording notes' });
  await expect(notes).toContainText('Ready', { timeout: 20_000 });
  await expect(notes).toContainText('Chapter 4 is due on Monday');
  await expect(notes).toContainText('Read chapter 4 · Monday');
  await notes.getByText('Transcript').click();
  await expect(notes).toContainText('[00:02] Speaker 1: Read chapter 4 by Monday.');
  await notes.getByRole('button', { name: 'Ask about it in a chat' }).click();
  await notes.getByRole('link', { name: 'Open the chat' }).click();
  await expect(page.getByText('Notes from my lecture: History class')).toBeVisible();
});

test('podcast: pasted notes become a two-voice episode with audio and a script', async ({ page }) => {
  await signUp(page, 'Pod Das');
  await page.goto('/studio?tab=podcast');
  await page.getByLabel('Make it from').selectOption('text');
  await page.getByLabel('Text for the podcast').fill('Photosynthesis turns light into food.');
  await page.getByLabel('Podcast language').selectOption('bn');
  await page.getByRole('button', { name: 'Make the episode' }).click();
  const ep = page.getByRole('listitem', { name: 'Plants and light' });
  await expect(ep).toContainText('Ready', { timeout: 20_000 });
  await expect(ep).toContainText('বাংলা');
  await expect(ep.getByLabel('Play Plants and light')).toBeVisible();
  await ep.getByText('Script (6 lines)').click();
  await expect(ep).toContainText('Riya: How do plants eat?');
  await expect(ep).toContainText('Arjun: Plants make food from light.');
});

test('video: a YouTube link gives a summary with chapters that jump the player', async ({ page }) => {
  await signUp(page, 'Vid Bose');
  await page.goto('/studio?tab=video');
  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=not-a-real');
  await page.getByRole('button', { name: 'Summarise' }).click();
  await expect(page.getByRole('status')).toContainText('Paste a YouTube link');
  await page.getByLabel('YouTube link').fill('https://youtu.be/jNQXAC9IVRw');
  await page.getByRole('button', { name: 'Summarise' }).click();
  const v = page.getByRole('region', { name: 'Video summary' });
  await expect(v.getByRole('list', { name: 'Chapters' })).toContainText('Main idea — the key point', { timeout: 20_000 });
  await v.getByRole('button', { name: '1:30' }).click();
  await expect(v.locator('iframe')).toHaveAttribute('src', /jNQXAC9IVRw\?start=90&autoplay=1/);
});

test('pictures need your own key; the sketch pad attaches a drawing to a message', async ({ page }) => {
  await signUp(page, 'Draw Ghosh');
  await page.goto('/studio?tab=pictures');
  await expect(page.getByText(/not include picture-making in the free Gemini tier/)).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Draw a sketch' }).click();
  const pad = page.getByRole('dialog', { name: 'Sketch pad' });
  await expect(pad.getByRole('button', { name: 'Add to message' })).toBeDisabled();
  const box = await pad.getByLabel('Drawing area').boundingBox();
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 150, { steps: 8 });
  await page.mouse.up();
  await pad.getByRole('button', { name: 'Add to message' }).click();
  await expect(pad).toHaveCount(0);
  await expect(page.getByLabel('Images to send').getByRole('img')).toHaveCount(1);
  await send(page, 'What did I draw?');
  await expect(page.getByRole('img', { name: /sketch-\d+\.png/ })).toBeVisible();
});
