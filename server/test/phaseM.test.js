import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { Deck, Upload, User } from '../src/models/index.js';
import { removeUnsentImages } from '../src/services/upload.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pm${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function upload(token) {
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'me.png');
  return (await (await fetch(`${t.base}/api/uploads`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })).json()).upload;
}

test('appearance and accessibility settings change one field at a time and are checked', async () => {
  const me = await signUp();
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { appearance: { accent: 'teal', seasonal: 'diwali' } } });
  const r = await t.api('PATCH', '/api/me/settings', { token: me.token, body: { appearance: { fontSize: 'xl', dyslexiaFont: true }, accessibility: { highContrast: true, announce: 'full' }, greeting: 'Kemon acho, Asha? 🌼' } });
  const s = r.body.user.settings;
  assert.deepEqual([s.appearance.accent, s.appearance.seasonal, s.appearance.fontSize, s.appearance.dyslexiaFont], ['teal', 'diwali', 'xl', true]);
  assert.deepEqual([s.accessibility.highContrast, s.accessibility.announce, s.accessibility.reducedMotion, s.accessibility.largeTouch], [true, 'full', 'system', false]);
  assert.equal(s.greeting, 'Kemon acho, Asha? 🌼');
  assert.equal((await t.api('PATCH', '/api/me/settings', { token: me.token, body: { appearance: { accent: 'neon' } } })).status, 400);
  assert.equal((await t.api('PATCH', '/api/me/settings', { token: me.token, body: { greeting: 'x'.repeat(121) } })).status, 400);
});

test('an uploaded bot avatar is kept, signed for the app, never sent as a chat image, and replaced cleanly', async () => {
  const me = await signUp();
  const up = await upload(me.token);
  const r = await t.api('PATCH', '/api/me/settings', { token: me.token, body: { botAvatar: { kind: 'image', upload: up.id } } });
  assert.equal(r.body.user.settings.botAvatar.kind, 'image');
  assert.equal((await Upload.findById(up.id)).purpose, 'avatar');
  // The daily clean-up of unsent images leaves it alone.
  await removeUnsentImages(new Date(Date.now() + 3 * 86_400_000));
  assert.ok(await Upload.exists({ _id: up.id }));
  const media = (await t.api('GET', '/api/me/media', { token: me.token })).body;
  assert.match(media.avatarUrl, /\/api\/uploads\//);
  const img = await fetch(`${t.base}${media.avatarUrl}`);
  assert.deepEqual([img.status, img.headers.get('content-type')], [200, 'image/png']);
  // It cannot be slipped into a chat message.
  __setGeminiFetch(fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents('ok')))).fn, async () => {});
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'hi', imageIds: [up.id] } })).body.error.code, 'image_not_found');
  // Someone else's image cannot become my avatar; a new avatar replaces (and deletes) the old one.
  const other = await signUp('Ravi');
  const theirs = await upload(other.token);
  assert.equal((await t.api('PATCH', '/api/me/settings', { token: me.token, body: { botAvatar: { upload: theirs.id } } })).body.error.code, 'image_not_found');
  const up2 = await upload(me.token);
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { botAvatar: { upload: up2.id } } });
  assert.equal(await Upload.exists({ _id: up.id }), null);
  // A custom wallpaper the same way.
  const wp = await upload(me.token);
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { appearance: { wallpaper: 'custom', wallpaperUpload: wp.id } } });
  assert.match((await t.api('GET', '/api/me/media', { token: me.token })).body.wallpaperUrl, /\/api\/uploads\//);
  assert.equal((await Upload.findById(wp.id)).purpose, 'wallpaper');
});

test('suggested prompts come from my own use: recent chats, due cards, my kind of questions, my slash prompt', async () => {
  const me = await signUp();
  let starters = (await t.api('GET', '/api/me/starters', { token: me.token })).body.starters;
  assert.equal(starters.length, 4);
  assert.ok(starters.every((x) => x.kind === 'prompt'));
  __setGeminiFetch(fakeGemini((c) => (backgroundKind(c) ? extrasResponse({ title: 'Photosynthesis basics' }) : sseResponse(replyEvents('ok')))).fn, async () => {});
  for (let i = 0; i < 2; i++) {
    const chat = (await t.api('POST', '/api/chats', { token: me.token, body: { category: 'study' } })).body.chat;
    await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: `Explain photosynthesis part ${i}` } });
    await flushBackground();
  }
  await Deck.create({ owner: me.id, title: 'Bio', cards: [{ front: 'Q', back: 'A' }] });
  await t.api('POST', '/api/prompts', { token: me.token, body: { command: 'exam-notes', title: 'Exam notes', text: 'Make short exam notes on:' } });
  starters = (await t.api('GET', '/api/me/starters', { token: me.token })).body.starters;

  const kinds = starters.map((x) => x.kind);
  assert.equal(kinds.filter((k) => k === 'open').length, 2);
  assert.ok(starters.some((x) => x.kind === 'link' && x.url === '/learn?tab=review' && /Review 1 due card/.test(x.text)));
  assert.ok(starters.some((x) => x.text === 'Quiz me with 5 questions on Photosynthesis basics'));
  assert.ok(starters.some((x) => x.label === '/exam-notes' && x.text === 'Make short exam notes on:'));
});
