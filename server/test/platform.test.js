import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { __resetQuota } from '../src/services/quota.service.js';
import { __resetSiteCache } from '../src/services/site.service.js';
import { __setPushSender } from '../src/services/notification.service.js';
import { registerJob, runDueJobs, scheduleJob, cancelJobs } from '../src/services/jobs.service.js';
import { decryptKey, encryptKey } from '../src/services/aiKey.service.js';
import '../src/services/jobKinds.js';
import { Job, ModelUsage, Notification, PushSubscription, SiteSettings, User } from '../src/models/index.js';

let t;
const sockets = [];
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  while (sockets.length) sockets.pop().close();
  await flushBackground();
  await __resetQuota();
  await SiteSettings.deleteMany({});
  __resetSiteCache();
  __setGeminiFetch(null, null);
  __setPushSender(null);
  Object.assign(config.push, { publicKey: '', privateKey: '' });
});

let seq = 0;
const signUp = async (name = 'Asha', email = `pf${++seq}@example.com`) => (await t.api('POST', '/api/auth/register', { body: { name, email, password: 'correct horse 1' } })).body;
let bossCache;
const boss = async () => (bossCache ??= await signUp('Boss', 'boss@example.com'));
const site = (token, body) => t.api('PUT', '/api/admin/site', { token, body });
const socketFor = (token) => new Promise((resolve, reject) => {
  const s = connect(t.base, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(s);
  s.once('connect', () => resolve(s));
  s.once('connect_error', reject);
});
const useAi = (answer = 'Hi there.') => {
  const fake = fakeGemini((call) => {
    if (call.url.includes('/v1beta/models?')) return jsonResponse(200, { models: [{ name: 'models/x' }] });
    return backgroundKind(call) ? extrasResponse() : sseResponse(replyEvents(answer));
  });
  __setGeminiFetch(fake.fn, async () => {});
  return fake;
};

// ---------------------------------------------------------------------------------------------
// Feature flags, announcement, maintenance

test('the public site info works signed out and lists my features; only admins change it', async () => {
  const pub = await t.api('GET', '/api/site');
  assert.equal(pub.status, 200);
  assert.deepEqual(pub.body.maintenance, { on: false, message: '' });
  assert.equal(pub.body.announcement, null);
  assert.equal(pub.body.features.translate, true);

  const asha = await signUp();
  assert.equal((await site(asha.token, { announcement: { text: 'Hi' } })).status, 403);
  const admin = await boss();
  const res = await site(admin.token, { announcement: { text: 'New: translate replies!', level: 'success' } });
  assert.equal(res.status, 200);
  assert.equal(res.body.announcement.version, 1);
  assert.ok(res.body.flags.some((f) => f.key === 'translate' && f.mode === 'all'));
  const again = await site(admin.token, { announcement: { text: 'Second news' } });
  assert.equal(again.body.announcement.version, 2); // a new text shows again for people who closed the old one
  assert.equal((await t.api('GET', '/api/site')).body.announcement.text, 'Second news');
  assert.equal((await site(admin.token, { flags: { nope: { mode: 'off' } } })).body.error.code, 'unknown_feature');
  assert.equal((await site(admin.token, { flags: { translate: { mode: 'sometimes' } } })).status, 400);
});

test('feature flags: off, admins only, chosen people, a share of everyone', async () => {
  const admin = await boss();
  const asha = await signUp('Asha');
  const ravi = await signUp('Ravi');
  useAi('Hello.');
  const chat = (await t.api('POST', '/api/chats', { token: asha.token, body: {} })).body.chat;
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'Hi' } });
  const translate = (token) => t.api('POST', `/api/chats/${chat.id}/messages/${sent.body.reply.id}/translate`, { token, body: { language: 'bn' } });

  await site(admin.token, { flags: { translate: { mode: 'off' } } });
  const off = await translate(asha.token);
  assert.equal(off.status, 403);
  assert.equal(off.body.error.code, 'feature_off');
  assert.equal((await t.api('GET', '/api/site', { token: asha.token })).body.features.translate, false);

  await site(admin.token, { flags: { translate: { mode: 'admins' } } });
  assert.equal((await t.api('GET', '/api/site', { token: asha.token })).body.features.translate, false);
  assert.equal((await t.api('GET', '/api/site', { token: admin.token })).body.features.translate, true);

  await site(admin.token, { flags: { translate: { mode: 'some', users: [asha.user.id] } } });
  assert.equal((await translate(asha.token)).status, 200);
  assert.equal((await t.api('GET', '/api/site', { token: ravi.token })).body.features.translate, false);
  // 100% of everyone = everyone, 0% = only the chosen people.
  await site(admin.token, { flags: { translate: { mode: 'some', percent: 100 } } });
  assert.equal((await t.api('GET', '/api/site', { token: ravi.token })).body.features.translate, true);
});

test('maintenance mode: everyone but admins is turned away, live connections close, then all is back', async () => {
  const admin = await boss();
  const asha = await signUp();
  const socket = await socketFor(asha.token);
  const dropped = new Promise((resolve) => socket.once('disconnect', resolve));

  await site(admin.token, { maintenance: { on: true, message: 'Upgrading, back at 6 pm' } });
  assert.equal(await dropped, 'io server disconnect');
  const me = await t.api('GET', '/api/me', { token: asha.token });
  assert.equal(me.status, 503);
  assert.deepEqual([me.body.error.code, me.body.error.message], ['maintenance', 'Upgrading, back at 6 pm']);
  assert.equal((await t.api('POST', '/api/auth/register', { body: { name: 'New', email: 'new@example.com', password: 'correct horse 1' } })).status, 503);
  await assert.rejects(socketFor(asha.token), (err) => err.data?.code === 'maintenance');
  assert.equal((await t.api('GET', '/api/me', { token: admin.token })).status, 200);
  assert.equal((await t.api('GET', '/api/site')).body.maintenance.on, true);

  await site(admin.token, { maintenance: { on: false } });
  assert.equal((await t.api('GET', '/api/me', { token: asha.token })).status, 200);
});

// ---------------------------------------------------------------------------------------------
// Notifications and push

test('notifications: inbox, live event, read, delete; push goes to my devices and drops dead ones', async () => {
  Object.assign(config.push, { publicKey: 'BPub', privateKey: 'priv' });
  const pushed = [];
  __setPushSender(async (sub, payload) => {
    if (sub.endpoint.endsWith('/gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    pushed.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  });
  const asha = await signUp();
  const info = await t.api('GET', '/api/push', { token: asha.token });
  assert.deepEqual(info.body, { configured: true, publicKey: 'BPub', enabled: true, devices: 0 });
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  assert.equal((await t.api('POST', '/api/push/subscribe', { token: asha.token, body: { endpoint: 'https://push.example.com/phone', keys } })).status, 201);
  await t.api('POST', '/api/push/subscribe', { token: asha.token, body: { endpoint: 'https://push.example.com/gone', keys } });
  assert.equal((await t.api('POST', '/api/push/subscribe', { token: asha.token, body: { endpoint: 'http://insecure.example.com/x', keys } })).status, 400);

  const socket = await socketFor(asha.token);
  const live = new Promise((resolve) => socket.once('notification:new', resolve));
  const sent = await t.api('POST', '/api/push/test', { token: asha.token });
  assert.equal(sent.status, 201);
  assert.equal(sent.body.pushed, 1);
  assert.equal((await live).notification.title, 'Lumen notifications work');
  assert.deepEqual(pushed.map((p) => [p.endpoint, p.payload.title, p.payload.url]), [['https://push.example.com/phone', 'Lumen notifications work', '/']]);
  assert.equal(await PushSubscription.countDocuments({ endpoint: 'https://push.example.com/gone' }), 0);

  let inbox = await t.api('GET', '/api/notifications', { token: asha.token });
  assert.equal(inbox.body.unread, 1);
  const id = inbox.body.notifications[0].id;
  assert.equal((await t.api('POST', '/api/notifications/read', { token: asha.token, body: { ids: [id] } })).body.unread, 0);
  inbox = await t.api('GET', '/api/notifications', { token: asha.token });
  assert.equal(inbox.body.notifications[0].read, true);
  const other = await signUp('Ravi');
  assert.equal((await t.api('DELETE', `/api/notifications/${id}`, { token: other.token })).status, 404);
  assert.equal((await t.api('DELETE', `/api/notifications/${id}`, { token: asha.token })).status, 204);

  // Push switched off: still in the inbox, no push.
  const admin = await boss();
  await site(admin.token, { flags: { push_notifications: { mode: 'off' } } });
  pushed.length = 0;
  assert.equal((await t.api('POST', '/api/push/test', { token: asha.token })).body.pushed, 0);
  assert.equal(pushed.length, 0);
  assert.equal((await t.api('POST', '/api/push/subscribe', { token: asha.token, body: { endpoint: 'https://push.example.com/tab', keys } })).body.error.code, 'feature_off');
});

test('without VAPID keys push is reported as not set up and notifications stay in-app', async () => {
  const asha = await signUp();
  assert.equal((await t.api('GET', '/api/push', { token: asha.token })).body.configured, false);
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  assert.equal((await t.api('POST', '/api/push/subscribe', { token: asha.token, body: { endpoint: 'https://push.example.com/a', keys } })).body.error.code, 'push_not_configured');
  assert.equal((await t.api('POST', '/api/push/test', { token: asha.token })).body.pushed, 0);
  assert.equal(await Notification.countDocuments({ user: asha.user.id }), 1);
});

// ---------------------------------------------------------------------------------------------
// Timed jobs

test('jobs: due jobs run once, future ones wait, a "notify" job reaches the inbox', async () => {
  const asha = await signUp();
  const now = new Date();
  await scheduleJob('notify', new Date(now.getTime() - 1000), { userId: asha.user.id, title: 'Interview today', body: 'Good luck!', url: '/' }, { user: asha.user.id });
  await scheduleJob('notify', new Date(now.getTime() + 3600_000), { userId: asha.user.id, title: 'Later' });
  assert.equal(await runDueJobs(now), 1);
  assert.equal(await runDueJobs(now), 0);
  const inbox = await t.api('GET', '/api/notifications', { token: asha.token });
  assert.deepEqual(inbox.body.notifications.map((n) => n.title), ['Interview today']);
  assert.equal(await runDueJobs(new Date(now.getTime() + 3600_000 + 1)), 1);
  await assert.rejects(scheduleJob('no-such-kind', now), /No job handler/);
});

test('jobs: failures retry with back-off then give up; a stuck lock is taken over; unique keys replace', async () => {
  let calls = 0;
  registerJob('flaky', async () => { calls++; throw new Error('boom'); });
  const job = await scheduleJob('flaky', new Date(0));
  let now = new Date();
  for (let i = 0; i < 4; i++) {
    await runDueJobs(now);
    now = new Date(now.getTime() + 31 * 60_000);
  }
  const done = await Job.findById(job._id).lean();
  assert.deepEqual([calls, done.status, done.attempts, done.lastError], [4, 'failed', 4, 'boom']);

  let ok = 0;
  registerJob('ok', async () => { ok++; });
  const stuck = await Job.create({ kind: 'ok', runAt: new Date(0), status: 'running', lockedUntil: new Date(Date.now() - 1000) });
  await runDueJobs();
  assert.equal(ok, 1);
  assert.equal((await Job.findById(stuck._id)).status, 'done');

  await scheduleJob('ok', new Date(Date.now() + 1000), {}, { uniqueKey: 'digest:1' });
  await scheduleJob('ok', new Date(Date.now() + 2000), {}, { uniqueKey: 'digest:1' });
  assert.equal(await Job.countDocuments({ uniqueKey: 'digest:1', status: 'pending' }), 1);
  assert.equal(await cancelJobs({ uniqueKey: 'digest:1' }), 1);
});

// ---------------------------------------------------------------------------------------------
// Bring your own Gemini key

test('own Gemini key: checked, stored encrypted, used for my replies, no daily limit, not counted against the app quota', async () => {
  const asha = await signUp();
  const ownKey = 'AIzaSyOwnKey-0123456789abcdefWXYZ';
  const fake = useAi('From my own key.');
  const saved = await t.api('PUT', '/api/me/ai-key', { token: asha.token, body: { apiKey: ownKey } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.aiKey.last4, 'WXYZ');
  assert.equal(fake.calls.at(-1).headers['x-goog-api-key'], ownKey);
  const stored = await User.findById(asha.user.id).select('+aiKey.cipher').lean();
  assert.ok(!stored.aiKey.cipher.includes(ownKey));
  assert.equal(decryptKey(stored.aiKey.cipher), ownKey);
  const me = await t.api('GET', '/api/me', { token: asha.token });
  assert.equal(me.body.user.aiKey.last4, 'WXYZ');
  assert.equal(me.body.user.aiKey.cipher, undefined);
  assert.equal(JSON.stringify(me.body).includes(ownKey), false);
  assert.equal((await t.api('GET', '/api/ai/usage', { token: asha.token })).body.usage.limit, null);

  const chat = (await t.api('POST', '/api/chats', { token: asha.token, body: {} })).body.chat;
  const before = await ModelUsage.countDocuments();
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'Hello' } });
  assert.equal(sent.status, 201);
  const chatCall = fake.calls.find((c) => c.url.endsWith('/v1beta/interactions') && !backgroundKind(c));
  assert.equal(chatCall.headers['x-goog-api-key'], ownKey);
  await flushBackground();
  assert.ok(fake.calls.filter((c) => c.url.endsWith('/interactions')).every((c) => c.headers['x-goog-api-key'] === ownKey));
  assert.equal(await ModelUsage.countDocuments(), before);

  assert.equal((await t.api('DELETE', '/api/me/ai-key', { token: asha.token })).status, 204);
  assert.equal((await t.api('GET', '/api/me', { token: asha.token })).body.user.aiKey.last4, null);
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'Again' } });
  assert.equal(fake.calls.filter((c) => c.url.endsWith('/interactions')).at(-1).headers['x-goog-api-key'], config.ai.gemini.apiKey);
});

test('own Gemini key: a key Google refuses is not saved; junk is refused before asking Google', async () => {
  const asha = await signUp();
  const fake = fakeGemini(() => jsonResponse(400, { error: { message: 'API key not valid' } }));
  __setGeminiFetch(fake.fn, async () => {});
  const res = await t.api('PUT', '/api/me/ai-key', { token: asha.token, body: { apiKey: 'AIzaSyWrongKey-0123456789abcdef' } });
  assert.equal(res.body.error.code, 'ai_bad_key');
  assert.equal((await User.findById(asha.user.id)).aiKey.last4, null);
  const junk = await t.api('PUT', '/api/me/ai-key', { token: asha.token, body: { apiKey: 'short' } });
  assert.equal(junk.status, 400);
  assert.equal(fake.calls.length, 1);
});

test('encrypted keys cannot be read with another secret', () => {
  const stored = encryptKey('AIzaSySecret');
  const old = config.aiKeySecret;
  config.aiKeySecret = 'a-different-secret-entirely';
  try { assert.equal(decryptKey(stored), null); } finally { config.aiKeySecret = old; }
  assert.equal(decryptKey(stored), 'AIzaSySecret');
});

// ---------------------------------------------------------------------------------------------
// Feature usage stats

test('feature stats count uses per feature and people; the app can report browser-only features', async () => {
  const admin = await boss();
  const asha = await signUp();
  useAi('Hello.');
  const chat = (await t.api('POST', '/api/chats', { token: asha.token, body: {} })).body.chat;
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'Hi' } });
  await t.api('POST', `/api/chats/${chat.id}/messages/${sent.body.reply.id}/translate`, { token: asha.token, body: { language: 'hi' } });
  assert.equal((await t.api('POST', '/api/me/events', { token: asha.token, body: { feature: 'voice_input' } })).status, 204);
  assert.equal((await t.api('POST', '/api/me/events', { token: asha.token, body: { feature: 'hacking' } })).status, 400);
  await new Promise((r) => setTimeout(r, 50));
  const stats = await t.api('GET', '/api/admin/features?days=7', { token: admin.token });
  const by = Object.fromEntries(stats.body.features.map((f) => [f.feature, f]));
  assert.ok(by.chat_message.uses >= 1);
  assert.ok(by.translate.people >= 1);
  assert.ok(by.voice_input.today >= 1);
  assert.equal((await t.api('GET', '/api/admin/features', { token: asha.token })).status, 403);
  const jobs = await t.api('GET', '/api/admin/jobs', { token: admin.token });
  assert.equal(jobs.status, 200);
  assert.ok(Array.isArray(jobs.body.counts));
});

test('deleting my account also removes my notifications, push devices, usage counts and jobs', async () => {
  Object.assign(config.push, { publicKey: 'BPub', privateKey: 'priv' });
  __setPushSender(async () => {});
  const asha = await signUp();
  const keys = { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) };
  await t.api('POST', '/api/push/subscribe', { token: asha.token, body: { endpoint: 'https://push.example.com/del', keys } });
  await t.api('POST', '/api/push/test', { token: asha.token });
  await t.api('POST', '/api/me/events', { token: asha.token, body: { feature: 'read_aloud' } });
  await scheduleJob('notify', new Date(Date.now() + 3600_000), { userId: asha.user.id, title: 'Later' }, { user: asha.user.id });
  await new Promise((r) => setTimeout(r, 50));
  const res = await t.api('DELETE', '/api/me', { token: asha.token, body: { password: 'correct horse 1', mode: 'now' } });
  assert.equal(res.status, 200);
  const { FeatureUsage } = await import('../src/models/index.js');
  for (const [model, n] of [[Notification, 0], [PushSubscription, 0], [FeatureUsage, 0], [Job, 0]]) {
    assert.equal(await model.countDocuments({ user: asha.user.id }), n, model.modelName);
  }
});
