import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { config } from '../src/config.js';
import { ApiKey, Badge, BridgeLink, Conversation, Notification, Usage, User, Webhook } from '../src/models/index.js';
import { __setWebhookFetch, deliverDigest } from '../src/services/developer.service.js';
import { __resetBridgeCache, __setBridgeFetch, handleIncoming, parts, telegramUpdate } from '../src/services/bridges.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground();
  __setGeminiFetch(null, null); __setWebhookFetch(null); __setBridgeFetch(null); __resetBridgeCache();
  Object.assign(config.bridges.telegram, { botToken: '', webhookSecret: '' });
  Object.assign(config.bridges.whatsapp, { token: '', phoneNumberId: '', verifyToken: '', appSecret: '', displayNumber: '' });
});

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pn${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const replies = (text = 'Paris is the capital of France.') => __setGeminiFetch(fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents(text)))).fn, async () => {});
const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error('timed out');
};
const messagesUsed = async (id) => (await Usage.find({ user: id }).lean()).reduce((n, u) => n + u.messages, 0);
const DISCORD = 'https://discord.com/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz_ABC-123';
const SLACK = 'https://hooks.slack.com/services/T0001ABCD/B0002EFGH/abcdefghijklmnop1234';

test('gallery: publish, list, vote (not your own), use, search, delete, and admins hide', async () => {
  const a = await signUp('Asha'); const b = await signUp('Ravi');
  const p = (await t.api('POST', '/api/community/gallery', { token: a.token, body: { title: 'Exam planner', text: 'Make me a 7-day revision plan for {subject} with daily goals.', category: 'study' } })).body.prompt;
  assert.deepEqual([p.author, p.mine, p.votes], ['Asha', true, 0]);
  assert.equal((await t.api('POST', '/api/community/gallery', { token: b.token, body: { title: 'Copy', text: 'Make me a 7-day revision plan for {subject} with daily goals.' } })).body.error.code, 'already_shared');
  assert.equal((await t.api('POST', `/api/community/gallery/${p.id}/vote`, { token: a.token })).body.error.code, 'own_prompt');
  const voted = (await t.api('POST', `/api/community/gallery/${p.id}/vote`, { token: b.token })).body.prompt;
  assert.deepEqual([voted.votes, voted.voted, voted.mine], [1, true, false]);
  assert.equal((await t.api('POST', `/api/community/gallery/${p.id}/vote`, { token: b.token })).body.prompt.votes, 0);
  assert.equal((await t.api('POST', `/api/community/gallery/${p.id}/use`, { token: b.token })).body.prompt.uses, 1);
  assert.equal((await t.api('GET', '/api/community/gallery?q=revision', { token: b.token })).body.prompts.length, 1);
  assert.equal((await t.api('GET', '/api/community/gallery?category=coding', { token: b.token })).body.prompts.length, 0);
  assert.equal((await t.api('DELETE', `/api/community/gallery/${p.id}`, { token: b.token })).status, 403);
  assert.equal((await t.api('POST', `/api/admin/gallery/${p.id}/hide`, { token: b.token })).status, 403);
  await User.updateOne({ _id: b.id }, { $set: { role: 'admin' } });
  assert.equal((await t.api('POST', `/api/admin/gallery/${p.id}/hide`, { token: b.token })).status, 204);
  assert.equal((await t.api('GET', '/api/community/gallery', { token: a.token })).body.prompts.some((x) => x.id === p.id), false);
});

test('badges are earned from real activity, saved once, and announced once', async () => {
  const me = await signUp();
  let r = (await t.api('GET', '/api/community/badges', { token: me.token })).body;
  assert.equal(r.badges.length, 12);
  assert.equal(r.badges.filter((b) => b.earned).length, 0);
  await Conversation.create({ owner: me.id, title: 'One' });
  r = (await t.api('GET', '/api/community/badges', { token: me.token })).body;
  assert.deepEqual(r.newlyEarned, ['first_chat']);
  assert.ok(r.badges.find((b) => b.key === 'first_chat').earnedAt);
  r = (await t.api('GET', '/api/community/badges', { token: me.token })).body;
  assert.deepEqual(r.newlyEarned, []);
  assert.equal(await Badge.countDocuments({ user: me.id }), 1);
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'badge' }), 1);
});

test('what\'s new: a new account starts caught up; admin notes show as unseen until marked seen', async () => {
  const me = await signUp();
  let r = (await t.api('GET', '/api/community/whats-new', { token: me.token })).body;
  assert.ok(r.entries.length >= 4);
  assert.deepEqual(r.unseen, []);
  const admin = await signUp('Admin');
  await User.updateOne({ _id: admin.id }, { $set: { role: 'admin' } });
  assert.equal((await t.api('POST', '/api/admin/whats-new', { token: me.token, body: { title: 'Nope' } })).status, 403);
  const entry = (await t.api('POST', '/api/admin/whats-new', { token: admin.token, body: { title: 'Dark mode for the gallery', body: 'Now it is easier on the eyes.' } })).body.entry;
  r = (await t.api('GET', '/api/community/whats-new', { token: me.token })).body;
  assert.deepEqual(r.unseen, [entry.id]);
  assert.equal(r.entries[0].id, entry.id);
  assert.equal((await t.api('POST', '/api/community/whats-new/seen', { token: me.token })).status, 204);
  assert.deepEqual((await t.api('GET', '/api/community/whats-new', { token: me.token })).body.unseen, []);
});

test('idea board: post (author votes), vote toggle, admin status reply notifies author and voters', async () => {
  const a = await signUp('Asha'); const b = await signUp('Ravi'); const admin = await signUp('Admin');
  await User.updateOne({ _id: admin.id }, { $set: { role: 'admin' } });
  const idea = (await t.api('POST', '/api/community/ideas', { token: a.token, body: { title: 'Dark mode for PDFs', details: 'Reading at night hurts.' } })).body.idea;
  assert.deepEqual([idea.votes, idea.voted, idea.status], [1, true, 'open']);
  assert.equal((await t.api('POST', `/api/community/ideas/${idea.id}/vote`, { token: b.token })).body.idea.votes, 2);
  assert.equal((await t.api('PATCH', `/api/admin/ideas/${idea.id}`, { token: a.token, body: { status: 'planned' } })).status, 403);
  const done = (await t.api('PATCH', `/api/admin/ideas/${idea.id}`, { token: admin.token, body: { status: 'planned', adminReply: 'Coming next month.' } })).body.idea;
  assert.deepEqual([done.status, done.adminReply], ['planned', 'Coming next month.']);
  for (const who of [a, b]) assert.equal(await Notification.countDocuments({ user: who.id, kind: 'idea' }), 1);
  assert.equal((await t.api('GET', '/api/community/ideas?status=planned', { token: b.token })).body.ideas.length, 1);
  assert.equal((await t.api('POST', '/api/community/ideas', { token: a.token, body: { title: 'x' } })).status, 400);
});

test('API keys: shown once, hashed, work on /api/v1 as the owner, and stop when deleted', async () => {
  const me = await signUp();
  const created = (await t.api('POST', '/api/developer/keys', { token: me.token, body: { name: 'My script' } })).body.key;
  assert.match(created.key, /^lmn_[0-9a-f]{8}_[\w-]{32}$/);
  const row = await ApiKey.findById(created.id).lean();
  assert.equal(row.hash, crypto.createHash('sha256').update(created.key).digest('hex'));
  assert.ok(!JSON.stringify(row).includes(created.key));
  const list = (await t.api('GET', '/api/developer/keys', { token: me.token })).body.keys;
  assert.equal(list.length, 1);
  assert.ok(!('key' in list[0]));

  const key = { authorization: `Bearer ${created.key}` };
  assert.equal((await t.api('GET', '/api/v1/me', { headers: key })).body.name, 'Asha');
  assert.equal((await t.api('GET', '/api/v1/me')).body.error.code, 'api_key_required');
  assert.equal((await t.api('GET', '/api/v1/me', { headers: { authorization: `Bearer ${created.key.slice(0, -1)}${created.key.endsWith('x') ? 'y' : 'x'}` } })).status, 401);
  // A normal app token is not an API key.
  assert.equal((await t.api('GET', '/api/v1/me', { token: me.token })).status, 401);

  replies();
  const ask = (await t.api('POST', '/api/v1/ask', { headers: key, body: { question: 'Capital of France?' } })).body;
  assert.equal(ask.answer, 'Paris is the capital of France.');
  const chat = (await t.api('POST', '/api/v1/chats', { headers: key, body: { title: 'From my script' } })).body.chat;
  const sent = (await t.api('POST', `/api/v1/chats/${chat.id}/messages`, { headers: key, body: { content: 'And of Italy?' } })).body;
  assert.equal(sent.reply.status, 'complete');
  assert.equal(await messagesUsed(me.id), 2);
  assert.equal((await t.api('GET', `/api/v1/chats/${chat.id}`, { headers: key })).body.messages.length, 2);
  assert.equal((await t.api('GET', '/api/v1/chats', { headers: key })).body.total, 1);
  // Someone else's chat is not reachable with my key.
  const other = await signUp('Ravi');
  const theirs = (await t.api('POST', '/api/chats', { token: other.token, body: {} })).body.chat;
  assert.equal((await t.api('GET', `/api/v1/chats/${theirs.id}`, { headers: key })).status, 404);

  assert.equal((await t.api('DELETE', `/api/developer/keys/${created.id}`, { token: me.token })).status, 204);
  assert.equal((await t.api('GET', '/api/v1/me', { headers: key })).status, 401);
  // Disabled accounts' keys stop too.
  const k2 = (await t.api('POST', '/api/developer/keys', { token: me.token, body: { name: 'Two' } })).body.key;
  await User.updateOne({ _id: me.id }, { $set: { disabledAt: new Date() } });
  assert.equal((await t.api('GET', '/api/v1/me', { headers: { authorization: `Bearer ${k2.key}` } })).body.error.code, 'account_disabled');
});

test('webhooks: only real Discord/Slack URLs, stored encrypted, test + chat summary posted in each format', async () => {
  const me = await signUp();
  for (const url of ['https://evil.example.com/api/webhooks/1/abc', 'http://discord.com/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz', 'https://discord.com.evil.io/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz', 'https://127.0.0.1/x']) {
    assert.equal((await t.api('POST', '/api/developer/webhooks', { token: me.token, body: { url } })).body.error.code, 'bad_webhook_url', url);
  }
  const d = (await t.api('POST', '/api/developer/webhooks', { token: me.token, body: { url: DISCORD, events: ['chat_summary', 'daily_digest'] } })).body.webhook;
  const s = (await t.api('POST', '/api/developer/webhooks', { token: me.token, body: { url: SLACK, name: 'Team' } })).body.webhook;
  assert.deepEqual([d.kind, s.kind, s.name], ['discord', 'slack', 'Team']);
  const stored = await Webhook.findById(d.id).lean();
  assert.ok(!stored.urlCipher.includes('discord') && !JSON.stringify(d).includes('abcdefghijklmnop'));

  const posts = [];
  __setWebhookFetch(async (url, init) => { posts.push({ url, body: JSON.parse(init.body) }); return new Response(null, { status: 204 }); });
  assert.equal((await t.api('POST', `/api/developer/webhooks/${d.id}/test`, { token: me.token })).body.status, 'ok (204)');
  assert.equal(posts[0].url, DISCORD);
  assert.match(posts[0].body.content, /^\*\*👋 Lumen is connected\*\*/);
  assert.deepEqual(posts[0].body.allowed_mentions, { parse: [] });

  replies();
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  assert.equal((await t.api('POST', `/api/developer/webhooks/${s.id}/summary`, { token: me.token, body: { chatId: chat.id } })).body.error.code, 'empty_chat');
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'Capital of France?' } });
  await flushBackground();
  replies('- **Asked:** capital of France\n- Answer: Paris');
  const sum = (await t.api('POST', `/api/developer/webhooks/${s.id}/summary`, { token: me.token, body: { chatId: chat.id } })).body;
  assert.equal(sum.status, 'ok (204)');
  const slack = posts.at(-1);
  assert.equal(slack.url, SLACK);
  assert.match(slack.body.text, /\*Asked:\*/);
  assert.ok(!slack.body.text.includes('**'));

  // Slack refusing it is reported, and recorded on the webhook.
  __setWebhookFetch(async () => new Response('no', { status: 404 }));
  assert.equal((await t.api('POST', `/api/developer/webhooks/${s.id}/test`, { token: me.token })).body.error.code, 'webhook_failed');
  assert.equal((await t.api('GET', '/api/developer/webhooks', { token: me.token })).body.webhooks.find((h) => h.id === s.id).lastStatus, 'failed (404)');

  // Daily digest goes only to webhooks that ticked it.
  posts.length = 0;
  __setWebhookFetch(async (url, init) => { posts.push({ url, body: JSON.parse(init.body) }); return new Response(null, { status: 204 }); });
  assert.equal(await deliverDigest(me.id, { day: '2026-11-25', items: [{ icon: '⏰', text: 'Reminder at 5 pm' }] }), 1);
  assert.deepEqual(posts.map((p) => p.url), [DISCORD]);
  // Someone else cannot use my webhook.
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', `/api/developer/webhooks/${d.id}/test`, { token: other.token })).status, 404);
});

test('bridges stay off without keys', async () => {
  const me = await signUp();
  const st = (await t.api('GET', '/api/bridges', { token: me.token })).body;
  assert.deepEqual([st.telegram.configured, st.whatsapp.configured], [false, false]);
  assert.equal((await t.api('POST', '/api/bridges/telegram/code', { token: me.token })).body.error.code, 'bridge_off');
  assert.equal((await t.api('POST', '/api/bridges/telegram/webhook', { body: { update_id: 1 } })).status, 404);
  assert.equal((await fetch(`${t.base}/api/bridges/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1`)).status, 404);
});

test('Telegram: secret checked, link with a one-time code, chat with the same limit, /new and /unlink', async () => {
  Object.assign(config.bridges.telegram, { botToken: '123:ABC', webhookSecret: 'tg-secret-123' });
  const sent = [];
  __setBridgeFetch(async (url, init) => {
    const method = url.split('/').at(-1);
    const body = JSON.parse(init.body);
    if (method === 'getMe') return Response.json({ ok: true, result: { username: 'LumenTestBot' } });
    sent.push({ method, body });
    return Response.json({ ok: true, result: {} });
  });
  const me = await signUp();
  const code = (await t.api('POST', '/api/bridges/telegram/code', { token: me.token })).body;
  assert.match(code.code, /^[A-HJKMNP-Z2-9]{8}$/);
  assert.equal(code.link, `https://t.me/LumenTestBot?start=${code.code}`);

  assert.equal((await t.api('POST', '/api/bridges/telegram/webhook', { body: { update_id: 1 }, headers: { 'x-telegram-bot-api-secret-token': 'wrong' } })).status, 401);
  const secret = { 'x-telegram-bot-api-secret-token': 'tg-secret-123' };
  const update = (id, text) => ({ update_id: id, message: { message_id: id, chat: { id: 555, type: 'private' }, from: { first_name: 'Asha', username: 'asha' }, text } });
  // Not linked yet: the bot explains how.
  await telegramUpdate(secret, update(10, 'hello'));
  assert.match(sent.at(-1).body.text, /Connect Telegram/);
  assert.match(await handleIncoming('telegram', '555', '/start AAAAAAAA'), /wrong or has expired/);
  // Through the real webhook route (lower case works too).
  assert.equal((await t.api('POST', '/api/bridges/telegram/webhook', { body: update(11, `/start ${code.code.toLowerCase()}`), headers: secret })).status, 200);
  await waitFor(() => sent.some((s) => /Linked to Asha/.test(s.body.text)));
  assert.equal(sent.at(-1).body.chat_id, '555');
  // The code works once.
  assert.match(await handleIncoming('telegram', '777', `/start ${code.code}`), /wrong or has expired/);
  assert.equal((await t.api('GET', '/api/bridges', { token: me.token })).body.telegram.links[0].label, 'Asha @asha');

  replies();
  await telegramUpdate(secret, update(12, 'Telegram test: name a river in Kolkata?'));
  assert.equal(sent.at(-1).body.text, 'Paris is the capital of France.');
  // The same update delivered twice is answered once.
  const count = sent.length;
  await telegramUpdate(secret, update(12, 'Telegram test: name a river in Kolkata?'));
  assert.equal(sent.length, count);
  const link = await BridgeLink.findOne({ provider: 'telegram', externalId: '555' });
  const chat = await Conversation.findById(link.chat);
  assert.equal(String(chat.owner), String(me.id));
  assert.equal(await messagesUsed(me.id), 1);

  assert.match(await handleIncoming('telegram', '555', '/new'), /New chat/);
  await handleIncoming('telegram', '555', 'Another?');
  assert.notEqual(String((await BridgeLink.findById(link._id)).chat), String(chat._id));
  // Over the daily limit: told kindly, nothing thrown.
  await User.updateOne({ _id: me.id }, { $set: { dailyMessageLimit: 0 } });
  assert.match(await handleIncoming('telegram', '555', 'More?'), /^⚠️ /);
  assert.match(await handleIncoming('telegram', '555', '/unlink'), /Disconnected/);
  assert.equal(await BridgeLink.countDocuments({ user: me.id }), 0);
});

test('WhatsApp: verify handshake, signed webhook only, link and reply through the Cloud API', async () => {
  Object.assign(config.bridges.whatsapp, { token: 'wa-token', phoneNumberId: '1098765', verifyToken: 'verify-me', appSecret: 'app-secret', displayNumber: '919800000000' });
  const ok = await fetch(`${t.base}/api/bridges/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=4242`);
  assert.deepEqual([ok.status, await ok.text()], [200, '4242']);
  assert.equal((await fetch(`${t.base}/api/bridges/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`)).status, 403);

  const sent = [];
  __setBridgeFetch(async (url, init) => { sent.push({ url, auth: init.headers.Authorization, body: JSON.parse(init.body) }); return Response.json({ messages: [{ id: 'x' }] }); });
  const me = await signUp();
  const code = (await t.api('POST', '/api/bridges/whatsapp/code', { token: me.token })).body;
  assert.equal(code.link, `https://wa.me/919800000000?text=${encodeURIComponent(`link ${code.code}`)}`);
  const payload = (id, text) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { contacts: [{ wa_id: '919811111111', profile: { name: 'Asha' } }], messages: [{ id, from: '919811111111', type: 'text', text: { body: text } }] } }] }] });
  const post = (body, sig) => {
    const raw = JSON.stringify(body);
    return fetch(`${t.base}/api/bridges/whatsapp/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig ?? `sha256=${crypto.createHmac('sha256', 'app-secret').update(raw).digest('hex')}` }, body: raw });
  };
  assert.equal((await post(payload('w1', `link ${code.code}`), 'sha256=00')).status, 401);
  assert.equal((await post(payload('w1', `link ${code.code}`))).status, 200);
  await waitFor(() => sent.length === 1);
  assert.equal(sent[0].url, 'https://graph.facebook.com/v21.0/1098765/messages');
  assert.equal(sent[0].auth, 'Bearer wa-token');
  assert.deepEqual([sent[0].body.to, sent[0].body.type], ['919811111111', 'text']);
  assert.match(sent[0].body.text.body, /Linked to Asha/);
  replies();
  await post(payload('w2', 'Capital of France?'));
  await waitFor(() => sent.length === 2);
  assert.equal(sent[1].body.text.body, 'Paris is the capital of France.');
  assert.equal((await BridgeLink.findOne({ provider: 'whatsapp' })).label, 'Asha');
});

test('long replies are split for the apps, on line breaks where possible', () => {
  const text = `${'a'.repeat(3000)}\n${'b'.repeat(3000)}`;
  assert.deepEqual(parts(text).map((x) => x.length), [3000, 3000]);
  assert.equal(parts('x'.repeat(9000)).length, 3);
});

test('deleting an account removes its community, developer and bridge data, and its votes', async () => {
  const a = await signUp('Asha'); const b = await signUp('Ravi');
  const p = (await t.api('POST', '/api/community/gallery', { token: b.token, body: { title: 'Story starter', text: 'Write a short story that begins with a lost key.' } })).body.prompt;
  await t.api('POST', `/api/community/gallery/${p.id}/vote`, { token: a.token });
  await t.api('POST', '/api/community/ideas', { token: a.token, body: { title: 'More voices please' } });
  await t.api('POST', '/api/developer/keys', { token: a.token, body: { name: 'k' } });
  await t.api('POST', '/api/developer/webhooks', { token: a.token, body: { url: DISCORD } });
  await BridgeLink.create({ user: a.id, provider: 'telegram', externalId: '999' });
  assert.equal((await t.api('DELETE', '/api/me', { token: a.token, body: { password: 'correct horse 1', mode: 'now' } })).status, 200);
  for (const M of [ApiKey, Webhook, BridgeLink, Badge]) assert.equal(await M.countDocuments({ user: a.id }), 0);
  assert.equal((await t.api('GET', '/api/community/gallery', { token: b.token })).body.prompts[0].votes, 0);
  assert.equal((await t.api('GET', '/api/community/ideas', { token: b.token })).body.ideas.some((i) => i.title === 'More voices please'), false);
});
