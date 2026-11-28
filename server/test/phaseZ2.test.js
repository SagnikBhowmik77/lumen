// Phase Z2: admin settings without a redeploy, branding, legal pages, email templates, room moderation.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { config } from '../src/config.js';
import { AbuseAlert, SiteSettings, User } from '../src/models/index.js';
import { __resetRuntime, emailFor } from '../src/services/runtime.service.js';
import { BUILT_IN_PERSONAS } from '../src/services/persona.service.js';
import { __resetSiteCache } from '../src/services/site.service.js';
import { findBlocked, maskBlocked } from '../src/services/moderation.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground(); __setGeminiFetch(null, null);
  await SiteSettings.updateOne({ key: 'site' }, { $set: { runtime: {} } });
  __resetRuntime(); __resetSiteCache();
});

let seq = 0;
const signUp = async (name = 'Asha', email = `pz2${++seq}@example.com`) => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email }))._id };
};
let bossCache = null;
const boss = async () => (bossCache ??= await signUp('Boss', 'boss@example.com'));
const runtime = async (body) => t.api('PATCH', '/api/admin/runtime', { token: (await boss()).token, body });
const replies = (text = 'Hello.') => {
  const g = fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents(text))));
  __setGeminiFetch(g.fn, async () => {});
  return g;
};
const ask = async (me, content) => {
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  return (await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content } }));
};

test('runtime settings: only admins; models, house rules and limits take effect at once; null goes back to .env', async () => {
  const me = await signUp();
  assert.equal((await t.api('PATCH', '/api/admin/runtime', { token: me.token, body: { limits: { daily: 5 } } })).status, 403);
  const before = config.ai.gemini.model;
  const r = await runtime({ models: { chat: 'gemini-test-main', fallbacks: ['gemini-test-backup'] }, prompt: { houseRules: 'Always answer politely in plain words.' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.effective.models.chat, 'gemini-test-main');
  assert.deepEqual(r.body.effective.models.fallbacks, ['gemini-test-backup']);
  const g = replies('Polite answer.');
  await ask(me, 'Tell me something nice about rivers please');
  const call = g.calls.find((c) => !backgroundKind(c));
  assert.equal(call.body.model, 'gemini-test-main');
  assert.ok(JSON.stringify(call.body).includes('Always answer politely in plain words.'));
  // The daily limit changes for everyone without a restart.
  await runtime({ limits: { daily: 2 } });
  assert.equal((await t.api('GET', '/api/ai/usage', { token: me.token })).body.usage.limit, 2);
  // Bad values are refused; null resets a section.
  assert.equal((await runtime({ models: { chat: 'not a model!' } })).status, 400);
  assert.equal((await runtime({ limits: { daily: 0 } })).status, 400);
  await runtime({ models: null, limits: null });
  assert.equal(config.ai.gemini.model, before);
  assert.equal(config.dailyMessageLimit, 1000);
  // It is stored, so another server instance (or a restart) loads the same values.
  await runtime({ limits: { aiPerMinute: 7 } });
  assert.equal((await SiteSettings.findOne({ key: 'site' }).lean()).runtime.limits.aiPerMinute, 7);
});

test('built-in personas and plans are edited in one place', async () => {
  const me = await signUp('Ravi');
  const r = await runtime({ personas: [{ key: 'maths', name: 'Maths Guru', emoji: '➗', tone: 'encouraging', category: 'study', description: 'Step-by-step maths', instructions: 'Solve maths step by step with Indian examples.' }],
    plans: { proDaily: 300, proPricePaise: 14900 } });
  assert.equal(r.status, 200);
  assert.deepEqual(BUILT_IN_PERSONAS.map((p) => p.key), ['maths']);
  const list = (await t.api('GET', '/api/personas', { token: me.token })).body;
  assert.deepEqual(list.builtIns.map((p) => p.name), ['Maths Guru']);
  const billing = (await t.api('GET', '/api/billing', { token: me.token })).body;
  assert.equal(billing.plans.pro.amount, 14900);
  assert.match(billing.plans.pro.benefits[0], /^300 messages a day/);
  assert.equal((await runtime({ personas: [{ key: 'a', name: 'X', instructions: 'Do things well.' }] })).status, 400, 'keys need 2+ characters');
  await runtime({ personas: null });
  assert.ok(BUILT_IN_PERSONAS.some((p) => p.key === 'tutor'));
});

test('branding, legal pages and email templates: public where they should be, filled with the owner\'s details', async () => {
  await runtime({ branding: { appName: 'Diya AI', color: '#C2410C' }, legal: { ownerName: 'Sagnik Labs', contactEmail: 'privacy@example.com' } });
  const site = (await t.api('GET', '/api/site')).body;
  assert.deepEqual(site.branding, { appName: 'Diya AI', color: '#C2410C', logoUrl: null });
  const privacy = (await t.api('GET', '/api/site/pages/privacy')).body.page;
  assert.equal(privacy.title, 'Privacy policy');
  assert.ok(privacy.body.includes('privacy@example.com'));
  assert.ok(privacy.body.includes('Diya AI'));
  assert.ok(privacy.body.includes('Google Gemini API'));
  assert.ok(!privacy.body.includes('{{'));
  assert.equal(privacy.complete, true);
  assert.equal((await t.api('GET', '/api/site/pages/nope')).status, 404);
  // An admin rewrites the terms; the change date is kept.
  await runtime({ pages: { terms: { title: 'Terms of use', body: 'These are the new terms for {{appName}}. Be kind to each other, always.' } } });
  const terms = (await t.api('GET', '/api/site/pages/terms')).body.page;
  assert.equal(terms.body, 'These are the new terms for Diya AI. Be kind to each other, always.');
  assert.ok(terms.updatedAt);
  // Templates: placeholders filled; an edited subject is used.
  await runtime({ emails: { reset: { subject: 'Reset for {{appName}}', body: 'Hi {{name}}, open {{link}} to reset.' } } });
  assert.deepEqual(emailFor('reset', { name: 'Asha', link: 'https://x/reset' }), { subject: 'Reset for Diya AI', text: 'Hi Asha, open https://x/reset to reset.' });
  assert.equal(emailFor('welcome', { name: 'Asha', link: 'https://x' }).subject, 'Welcome to Diya AI');
  assert.equal((await runtime({ branding: { color: 'orange' } })).status, 400);
});

test('room moderation: blocked words masked or refused, spam and repeats refused, alerts raised; the host removes a message', async () => {
  assert.deepEqual(findBlocked('You IDIOT, stop', ['idiot']), ['idiot']);
  assert.deepEqual(findBlocked('idiotic is a different word', ['idiot']), []);
  assert.equal(maskBlocked('তুমি বোকা', ['বোকা']), 'তুমি ••••');
  const host = await signUp('Host');
  const guest = await signUp('Guest');
  const chat = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: host.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: guest.token });
  await t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: host.token, body: { aiMode: 'paused' } });
  const post = (content) => t.api('POST', `/api/chats/${chat.id}/messages`, { token: guest.token, body: { content } });

  await runtime({ moderation: { blockedWords: ['idiot'], action: 'mask', spamPerMinute: 5, repeatLimit: 3 } });
  const masked = await post('you idiot');
  assert.equal(masked.status, 201);
  assert.equal(masked.body.message.content, 'you •••••');
  await runtime({ moderation: { action: 'block' } });
  assert.equal((await post('idiot again')).body.error.code, 'blocked_words');
  assert.equal((await post('hello')).status, 201);
  assert.equal((await post('hello')).status, 201);
  assert.equal((await post('hello')).body.error.code, 'room_repeat');
  await post('one'); await post('two');
  assert.equal((await post('three')).body.error.code, 'room_spam');
  const kinds = (await AbuseAlert.find({ user: guest.id }).lean()).map((a) => a.kind).sort();
  assert.deepEqual([...new Set(kinds)], ['blocked_words', 'room_spam']);
  // Moderation only applies in rooms: a private chat is untouched.
  replies('Fine.');
  assert.equal((await ask(guest, 'idiot is a word in my essay')).status, 201);

  // The host removes the masked message; a member cannot.
  const id = masked.body.message.id;
  assert.equal((await t.api('DELETE', `/api/chats/${chat.id}/room/messages/${id}`, { token: guest.token })).status, 403);
  assert.equal((await t.api('DELETE', `/api/chats/${chat.id}/room/messages/${id}`, { token: host.token })).status, 204);
  const msgs = (await t.api('GET', `/api/chats/${chat.id}`, { token: guest.token })).body.messages;
  const gone = msgs.find((m) => m.id === id);
  assert.deepEqual([gone.removed, gone.content], [true, '']);
});
