import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { __resetQuota } from '../src/services/quota.service.js';
import { dayIn } from '../src/dates.js';
import { Message, Usage, User } from '../src/models/index.js';

let t;
const sockets = [];
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  while (sockets.length) sockets.pop().close();
  await flushBackground();
  await __resetQuota();
  __setGeminiFetch(null, null);
});

let seq = 0;
const signUp = async (name, email = `adm${++seq}@example.com`) => (await t.api('POST', '/api/auth/register', { body: { name, email, password: 'correct horse 1' } })).body;
// boss@example.com is in ADMIN_EMAILS for tests.
let bossCache;
const boss = async () => (bossCache ??= await signUp('Boss', 'boss@example.com'));

test('only admins can open the admin panel', async () => {
  const { token } = await signUp('Asha');
  for (const path of ['/api/admin/overview', '/api/admin/users', '/api/admin/feedback']) {
    const res = await t.api('GET', path, { token });
    assert.equal(res.status, 403, path);
    assert.equal(res.body.error.code, 'admin_only');
    assert.equal((await t.api('GET', path)).status, 401);
  }
  assert.equal((await t.api('GET', '/api/admin/overview', { token: (await boss()).token })).status, 200);
});

test('the overview counts real activity: messages per day, replies, speed, errors, ratings, quota', async () => {
  const admin = await boss();
  const asha = await signUp('Asha');
  const chat = (await t.api('POST', '/api/chats', { token: asha.token, body: {} })).body.chat;
  __setGeminiFetch(fakeGemini((call) => (backgroundKind(call) ? extrasResponse() : sseResponse(replyEvents('Answer.')))).fn, async () => {});
  const first = await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'One' } });
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'Two' } });
  await Message.updateMany({ conversation: chat.id, role: 'assistant' }, { $set: { latencyMs: 1000 } });
  await Message.updateOne({ _id: first.body.reply.id }, { $set: { latencyMs: 3000 } });
  await t.api('PUT', `/api/chats/${chat.id}/messages/${first.body.reply.id}/feedback`, { token: asha.token, body: { rating: 'down', comment: 'Too vague' } });
  __setGeminiFetch(fakeGemini(() => jsonResponse(403, { error: { message: 'bad key' } })).fn, async () => {});
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: asha.token, body: { content: 'Three' } });
  await flushBackground();

  const res = await t.api('GET', '/api/admin/overview?days=7', { token: admin.token });
  assert.equal(res.status, 200);
  const o = res.body;
  assert.equal(o.range.days, 7);
  assert.equal(o.perDay.length, 7);
  const today = o.perDay.at(-1);
  assert.equal(today.day, dayIn(new Date(), config.timeZone));
  assert.ok(today.messages >= 2);
  assert.ok(today.failures >= 1);
  assert.ok(today.activeUsers >= 1);
  assert.ok(o.totals.users >= 2);
  assert.ok(o.totals.chats >= 1);
  assert.ok(o.replies.count >= 2);
  assert.ok(o.replies.latencyMs.average >= 1000);
  assert.equal(o.replies.latencyMs.p90, 3000);
  assert.ok(o.replies.byModel.some((m) => m.model === config.ai.gemini.model));
  assert.ok(o.errors.some((e) => e.code === 'ai_bad_key'));
  assert.ok(o.ratings.down >= 1);
  assert.ok(o.topUsers.some((u) => u.name === 'Asha'));
  assert.ok(o.quota.models.some((m) => m.model === config.ai.gemini.model && m.requests >= 3));
  assert.equal((await t.api('GET', '/api/admin/overview?days=500', { token: admin.token })).status, 400);
});

test('users: search, today\'s messages, limits, roles; admins cannot lock themselves out', async () => {
  const admin = await boss();
  const ravi = await signUp('Ravi Kumar');
  await Usage.create({ user: ravi.user.id, day: dayIn(new Date(), config.timeZone), messages: 4 });

  const found = await t.api('GET', '/api/admin/users?q=ravi', { token: admin.token });
  assert.equal(found.body.users.length, 1);
  assert.equal(found.body.users[0].messagesToday, 4);
  assert.equal(found.body.users[0].disabled, false);
  assert.equal(found.body.users[0].passwordHash, undefined);
  assert.equal((await t.api('GET', '/api/admin/users?q=(.*', { token: admin.token })).status, 200);

  const patch = (id, body) => t.api('PATCH', `/api/admin/users/${id}`, { token: admin.token, body });
  let res = await patch(ravi.user.id, { dailyMessageLimit: 3 });
  assert.equal(res.body.user.dailyMessageLimit, 3);
  // The new limit applies at once: Ravi has used 4 today.
  const meter = await t.api('GET', '/api/ai/usage', { token: ravi.token });
  assert.deepEqual([meter.body.usage.limit, meter.body.usage.remaining], [3, 0]);
  res = await patch(ravi.user.id, { dailyMessageLimit: null, role: 'admin' });
  assert.deepEqual([res.body.user.dailyMessageLimit, res.body.user.role], [null, 'admin']);
  await patch(ravi.user.id, { role: 'user' });

  const self = await patch(admin.user.id, { disabled: true });
  assert.equal(self.status, 400);
  assert.equal(self.body.error.code, 'cannot_change_self');
  assert.equal((await patch(admin.user.id, { role: 'user' })).body.error.code, 'cannot_change_self');
  assert.equal((await patch('0123456789abcdef01234567', { disabled: true })).status, 404);
  assert.equal((await patch(ravi.user.id, {})).status, 400);
  assert.equal((await patch(ravi.user.id, { role: 'superuser' })).status, 400);
});

test('disabling someone signs them out everywhere, including open connections; enabling lets them back', async () => {
  const admin = await boss();
  const ravi = await signUp('Ravi');
  const socket = await new Promise((resolve, reject) => {
    const s = connect(t.base, { auth: { token: ravi.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
  const dropped = new Promise((resolve) => socket.once('disconnect', resolve));
  await t.api('PATCH', `/api/admin/users/${ravi.user.id}`, { token: admin.token, body: { disabled: true } });
  assert.equal(await dropped, 'io server disconnect');
  assert.equal((await t.api('GET', '/api/me', { token: ravi.token })).body.error.code, 'account_disabled');
  const login = await t.api('POST', '/api/auth/login', { body: { email: ravi.user.email, password: 'correct horse 1' } });
  assert.equal(login.status, 403);

  await t.api('PATCH', `/api/admin/users/${ravi.user.id}`, { token: admin.token, body: { disabled: false } });
  assert.equal((await t.api('POST', '/api/auth/login', { body: { email: ravi.user.email, password: 'correct horse 1' } })).status, 200);
  assert.equal((await User.findById(ravi.user.id)).disabledAt, null);
});

test('feedback review shows the rating, comment and excerpts of the rated reply and its question', async () => {
  const admin = await boss();
  const asha = await signUp('Asha');
  const chat = (await t.api('POST', '/api/chats', { token: asha.token, body: {} })).body.chat;
  const q = await Message.create({ conversation: chat.id, role: 'user', author: asha.user.id, content: 'What is the capital of Australia?' });
  const r = await Message.create({ conversation: chat.id, parent: q._id, role: 'assistant', content: 'Sydney.', model: 'gemini-x' });
  const good = await Message.create({ conversation: chat.id, parent: q._id, role: 'assistant', content: 'Canberra.' });
  await t.api('PUT', `/api/chats/${chat.id}/messages/${r._id}/feedback`, { token: asha.token, body: { rating: 'down', comment: 'Wrong, it is Canberra' } });
  await t.api('PUT', `/api/chats/${chat.id}/messages/${good._id}/feedback`, { token: asha.token, body: { rating: 'up' } });

  const down = await t.api('GET', '/api/admin/feedback?rating=down', { token: admin.token });
  const row = down.body.feedback.find((f) => f.chatId === chat.id);
  assert.equal(row.rating, 'down');
  assert.equal(row.comment, 'Wrong, it is Canberra');
  assert.equal(row.reply, 'Sydney.');
  assert.equal(row.question, 'What is the capital of Australia?');
  assert.equal(row.model, 'gemini-x');
  assert.equal(row.by.name, 'Asha');
  assert.ok(down.body.feedback.every((f) => f.rating === 'down'));
  const all = await t.api('GET', '/api/admin/feedback', { token: admin.token });
  assert.ok(all.body.feedback.filter((f) => f.chatId === chat.id).length === 2);
});
