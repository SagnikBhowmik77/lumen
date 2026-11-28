// Phase Z1: personal preferences, profile, room customisation.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { config } from '../src/config.js';
import { Notification, Upload, User } from '../src/models/index.js';
import { inQuietHours, notify, topicOf } from '../src/services/notification.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pz${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function upload(token) {
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'me.png');
  return (await (await fetch(`${t.base}/api/uploads`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })).json()).upload;
}
const replies = (text = 'Hello.') => {
  const g = fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents(text))));
  __setGeminiFetch(g.fn, async () => {});
  return g;
};
const ask = async (me, content) => {
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  return (await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content } })).body;
};

test('preferences: layout, send key, formats, Indic font, home, notifications and voice save one field at a time and are checked', async () => {
  const me = await signUp();
  const patch = (body) => t.api('PATCH', '/api/me/settings', { token: me.token, body });
  await patch({ chat: { layout: 'document', sidebar: 'right' }, locale: { numbers: 'international' } });
  const r = await patch({ chat: { sendKey: 'ctrl-enter' }, locale: { clock: '24', date: 'ymd' }, appearance: { indicFont: 'system', indicSize: 'lg' },
    home: { chips: ['Plan my study week', 'Translate to Bengali'], actions: ['learn', 'voice'] }, notify: { topics: { community: false }, quiet: { enabled: true, from: '22:30' } },
    voice: { inputMode: 'hold', afterSpeech: 'send' }, replyLength: 'short', modelMode: 'fast' });
  const s = r.body.user.settings;
  assert.deepEqual(s.chat, { layout: 'document', density: 'comfortable', sidebar: 'right', sendKey: 'ctrl-enter' });
  assert.deepEqual(s.locale, { numbers: 'international', clock: '24', date: 'ymd' });
  assert.deepEqual([s.appearance.indicFont, s.appearance.indicSize, s.appearance.fontSize], ['system', 'lg', 'md']);
  assert.deepEqual(s.home, { chips: ['Plan my study week', 'Translate to Bengali'], actions: ['learn', 'voice'] });
  assert.deepEqual(s.notify.topics, { reminders: true, study: true, rooms: true, community: false, updates: true });
  assert.deepEqual(s.notify.quiet, { enabled: true, from: '22:30', to: '07:00' });
  assert.deepEqual([s.voice.inputMode, s.voice.afterSpeech, s.voice.rate], ['hold', 'send', 1]);
  assert.deepEqual([s.replyLength, s.modelMode], ['short', 'fast']);
  // Bad values are refused field by field.
  for (const body of [{ chat: { layout: 'grid' } }, { locale: { numbers: 'roman' } }, { notify: { quiet: { from: '25:00' } } },
    { home: { chips: Array.from({ length: 9 }, (_, i) => `Chip number ${i}`) } }, { home: { actions: ['launch-rocket'] } }, { replyLength: 'essay' }]) {
    assert.equal((await patch(body)).status, 400, JSON.stringify(body));
  }
  // The home screen shows the person's own chips instead of Lumen's suggestions.
  const starters = (await t.api('GET', '/api/me/starters', { token: me.token })).body.starters;
  assert.deepEqual(starters.map((x) => x.text), ['Plan my study week', 'Translate to Bengali']);
});

test('reply length and fast mode reach the AI, and such answers are never shared from the cache', async () => {
  const me = await signUp('Ravi');
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { replyLength: 'short', modelMode: 'fast' } });
  let g = replies('Short answer.');
  await ask(me, 'What is photosynthesis exactly, in plain words?');
  const call = g.calls.find((c) => !backgroundKind(c));
  assert.equal(call.body.model, config.ai.gemini.fastModel);
  assert.ok(JSON.stringify(call.body).includes('Keep the answer short'));
  assert.equal(call.body.generation_config.max_output_tokens, 1200);

  // Detailed + careful: main model, the detailed rule, and a second identical question is not answered from cache.
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { replyLength: 'detailed', modelMode: 'smart' } });
  g = replies('Long answer.');
  await ask(me, 'Explain the water cycle for my exam please');
  const main = g.calls.find((c) => !backgroundKind(c));
  assert.equal(main.body.model, config.ai.gemini.model);
  assert.ok(JSON.stringify(main.body).includes('thorough, detailed answer'));
  const other = await signUp('Mita');
  g = replies('Another answer.');
  const r = await ask(other, 'Explain the water cycle for my exam please');
  assert.equal(r.reply.content, 'Another answer.');
  assert.ok(g.calls.some((c) => !backgroundKind(c)), 'the default-settings person got a fresh answer, not the detailed one');
});

test('notifications: switched-off topics are not sent; quiet hours keep pushes off but fill the inbox; account notices always arrive', async () => {
  const me = await signUp('Nila');
  assert.equal(topicOf('badge'), 'community');
  assert.equal(topicOf('guardian'), null);
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { notify: { topics: { community: false } } } });
  const off = await notify(me.id, { kind: 'badge', title: 'New badge' });
  assert.equal(off.skipped, 'topic_off');
  const always = await notify(me.id, { kind: 'guardian', title: 'Your parent linked your account' });
  assert.ok(always.notification);
  assert.equal(await Notification.countDocuments({ user: me.id }), 1);

  // 23:00–07:00 wraps past midnight (times in the app's time zone, IST).
  const at = (hhmm) => new Date(`2026-11-28T${hhmm}:00+05:30`);
  const s = { notify: { quiet: { enabled: true, from: '23:00', to: '07:00' } } };
  assert.deepEqual(['22:59', '23:00', '02:15', '06:59', '07:00'].map((x) => inQuietHours(s, at(x))), [false, true, true, true, false]);
  assert.equal(inQuietHours({ notify: { quiet: { enabled: true, from: '13:00', to: '14:00' } } }, at('13:30')), true);
  assert.equal(inQuietHours({ notify: { quiet: { enabled: false, from: '00:00', to: '23:59' } } }, at('12:00')), false);
});

test('profile: photo and status line, shown to others in a group room; removing the photo deletes it', async () => {
  const host = await signUp('Host Roy');
  const friend = await signUp('Friend Das');
  const up = await upload(friend.token);
  const p = await t.api('PATCH', '/api/me', { token: friend.token, body: { statusLine: 'Studying for boards 📚', avatar: up.id } });
  assert.equal(p.status, 200);
  assert.equal(p.body.user.statusLine, 'Studying for boards 📚');
  assert.match(p.body.user.avatarUrl, /^\/api\/uploads\/[0-9a-f]{24}\?exp=\d+&sig=/);
  assert.equal((await t.api('PATCH', '/api/me', { token: friend.token, body: { statusLine: 'x'.repeat(81) } })).status, 400);
  // Someone else's upload can't become my photo.
  const hostUp = await upload(host.token);
  assert.equal((await t.api('PATCH', '/api/me', { token: friend.token, body: { avatar: hostUp.id } })).status, 404);

  const chat = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: host.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: friend.token });
  const info = (await t.api('GET', `/api/chats/${chat.id}/room`, { token: host.token })).body.room;
  const member = info.members.find((m) => m.name === 'Friend Das');
  assert.equal(member.statusLine, 'Studying for boards 📚');
  assert.ok(member.avatarUrl);
  const img = await fetch(`${t.base}${member.avatarUrl}`);
  assert.equal(img.status, 200);

  await t.api('PATCH', '/api/me', { token: friend.token, body: { avatar: null } });
  assert.equal(await Upload.countDocuments({ owner: friend.id, purpose: 'profile' }), 0);
});

test('room customisation: icon, banner, rules and welcome are the host\'s; everyone in the room sees them', async () => {
  const host = await signUp('Host Sen');
  const friend = await signUp('Guest Paul');
  const chat = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: host.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: friend.token });
  const banner = await upload(host.token);
  const r = await t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: host.token, body: { icon: '🏔️', banner: banner.id, rules: 'Be kind. No spoilers.', welcome: 'Welcome to the Darjeeling trip!' } });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.settings.icon, r.body.settings.rules, r.body.settings.welcome], ['🏔️', 'Be kind. No spoilers.', 'Welcome to the Darjeeling trip!']);
  assert.ok(r.body.settings.bannerUrl);
  const seen = (await t.api('GET', `/api/chats/${chat.id}/room`, { token: friend.token })).body.room.settings;
  assert.equal(seen.welcome, 'Welcome to the Darjeeling trip!');
  assert.ok(seen.bannerUrl);
  // Members can't change it; a new banner replaces (and deletes) the old one.
  assert.equal((await t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: friend.token, body: { rules: 'Anything goes' } })).status, 403);
  const banner2 = await upload(host.token);
  await t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: host.token, body: { banner: banner2.id } });
  assert.equal(await Upload.exists({ _id: banner.id }), null);
  assert.equal((await t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: host.token, body: { welcome: 'w'.repeat(501) } })).status, 400);
});
