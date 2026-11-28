import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, embeddingResponse, extrasResponse, fakeGemini, isEmbedCall, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { flushDocuments } from '../src/services/document.service.js';
import { CreditEntry, Job, Message, Notification, QueuedQuestion, Usage, User } from '../src/models/index.js';
import { runDueJobs } from '../src/services/jobs.service.js';
import { nextMidnight } from '../src/dates.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); await flushDocuments(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha', extra = {}) => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pk${++seq}@example.com`, password: 'correct horse 1', ...extra } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const main = (f) => f.calls.filter((c) => !backgroundKind(c) && !isEmbedCall(c));
function fake(answer = 'An answer.', { fail = false } = {}) {
  const f = fakeGemini((call) => {
    if (isEmbedCall(call)) return embeddingResponse(call);
    if (backgroundKind(call)) return extrasResponse();
    if (fail) return jsonResponse(500, { error: { message: 'boom' } });
    return sseResponse(replyEvents(answer));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const newChat = async (token) => (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
const say = (token, chat, content) => t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content } });
async function runJobs(kind, userId) {
  await Job.updateMany({ kind, user: userId, status: 'pending' }, { $set: { runAt: new Date(Date.now() - 1000) } });
  await runDueJobs(new Date());
}

test('earned messages: helpful feedback (capped, once per reply), used after the daily limit, given back if the reply fails', async () => {
  const me = await signUp();
  await User.updateOne({ _id: me.id }, { $set: { dailyMessageLimit: 1 } });
  fake();
  const chat = await newChat(me.token);
  const first = await say(me.token, chat, 'Explain heaps');
  // A short comment earns nothing; a helpful one earns 1, once for the same reply.
  const rate = (id, comment) => t.api('PUT', `/api/chats/${chat.id}/messages/${id}/feedback`, { token: me.token, body: { rating: 'down', comment } });
  assert.equal((await rate(first.body.reply.id, 'meh')).body.feedback.earned, 0);
  assert.equal((await rate(first.body.reply.id, 'The example skipped how sift-down works step by step.')).body.feedback.earned, 1);
  assert.equal((await rate(first.body.reply.id, 'The example skipped how sift-down works, again said.')).body.feedback.earned, 0);
  // Over the limit: the credit is used; then the limit error comes back.
  const second = await say(me.token, chat, 'And tries?');
  assert.equal(second.status, 201);
  const usage = (await t.api('GET', '/api/ai/usage', { token: me.token })).body.usage ?? (await t.api('GET', '/api/ai/usage', { token: me.token })).body;
  assert.deepEqual([usage.credits, usage.bonusUsed, usage.used], [0, 1, 1]);
  assert.equal((await say(me.token, chat, 'And graphs?')).body.error.code, 'daily_limit_reached');
  // A failed reply paid with a credit gives the credit back.
  await User.updateOne({ _id: me.id }, { $set: { credits: 1 } });
  fake('x', { fail: true });
  await say(me.token, chat, 'Will this fail?');
  assert.equal((await User.findById(me.id)).credits, 1);
  // Daily cap: 3 helpful comments a day.
  fake();
  await User.updateOne({ _id: me.id }, { $set: { dailyMessageLimit: null } });
  const replies = [];
  for (let i = 0; i < 4; i++) replies.push((await say(me.token, await newChat(me.token), `Question number ${i}`)).body.reply.id);
  let total = 0;
  for (const id of replies) total += (await t.api('PUT', `/api/chats/${(await Message.findById(id)).conversation}/messages/${id}/feedback`, { token: me.token, body: { rating: 'up', comment: 'Clear and useful, thanks for the example!' } })).body.feedback.earned;
  assert.equal(total, 2, 'one more today (3 a day in all)');
});

test('referrals: a link code; both sides earn; no self-referral; notification to the referrer', async () => {
  const asha = await signUp('Asha');
  const view = (await t.api('GET', '/api/quota/credits', { token: asha.token })).body;
  assert.match(view.referralCode, /^[a-z0-9]{8}$/);
  assert.equal((await t.api('GET', '/api/quota/credits', { token: asha.token })).body.referralCode, view.referralCode);
  assert.ok(view.rules.some((r) => r.reason === 'referral' && r.amount === 10));
  const ravi = await signUp('Ravi', { ref: view.referralCode.toUpperCase() });
  assert.equal((await User.findById(ravi.id)).credits, 5);
  assert.equal((await User.findById(asha.id)).credits, 10);
  assert.equal(String((await User.findById(ravi.id)).referredBy), String(asha.id));
  assert.match((await Notification.findOne({ user: asha.id, kind: 'credits' }).lean()).title, /\+10 messages/);
  await signUp('Nobody', { ref: 'zzzzzzzz' });
  assert.equal((await User.findById(asha.id)).credits, 10);
  const hist = (await t.api('GET', '/api/quota/credits', { token: asha.token })).body.history;
  assert.equal(hist[0].reason, 'referral');
  assert.equal((await t.api('POST', '/api/auth/register', { body: { name: 'X', email: 'pkx@example.com', password: 'correct horse 1', ref: 'bad code!' } })).status, 400);
});

test('room invites earn the host messages once per new person', async () => {
  const host = await signUp('Host');
  const chat = await newChat(host.token);
  const invite = (await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: host.token })).body.token;
  const friend = await signUp('Friend');
  await t.api('POST', `/api/rooms/join/${invite}`, { token: friend.token });
  assert.equal((await User.findById(host.id)).credits, 2);
  await t.api('DELETE', `/api/chats/${chat.id}/room/members/${friend.id}`, { token: friend.token });
  await t.api('POST', `/api/rooms/join/${invite}`, { token: friend.token });
  assert.equal((await User.findById(host.id)).credits, 2, 'the same person again earns nothing');
  assert.equal(await CreditEntry.countDocuments({ user: host.id, reason: 'room_invite' }), 1);
});

test('send at reset: a question queued at the daily limit is answered after midnight, with a notification', async () => {
  const me = await signUp();
  await User.updateOne({ _id: me.id }, { $set: { dailyMessageLimit: 1 } });
  const f = fake('Queued answer.');
  const chat = await newChat(me.token);
  await say(me.token, chat, 'First');
  assert.equal((await say(me.token, chat, 'Second')).body.error.code, 'daily_limit_reached');
  const q = (await t.api('POST', '/api/quota/queue', { token: me.token, body: { chatId: chat.id, content: 'What is a trie?' } })).body.queued;
  const reset = nextMidnight(new Date(), config.timeZone);
  assert.ok(Math.abs(new Date(q.runAt) - reset - 60_000) < 5000, 'right after the daily reset');
  // Still at the limit when it runs: tried again at the next reset.
  await runJobs('queued-question', me.id);
  let row = await QueuedQuestion.findById(q.id).lean();
  assert.deepEqual([row.status, row.attempts], ['pending', 1]);
  // After the reset (a new day's usage): answered in the chat.
  await Usage.deleteMany({ user: me.id });
  await runJobs('queued-question', me.id);
  row = await QueuedQuestion.findById(q.id).lean();
  assert.equal(row.status, 'sent');
  const reply = await Message.findById(row.reply).lean();
  assert.equal(reply.content, 'Queued answer.');
  assert.equal(textOf(main(f).at(-1)), 'What is a trie?');
  const n = await Notification.findOne({ user: me.id, kind: 'queue' }).lean();
  assert.equal(n.url, `/?chat=${chat.id}#m-${row.reply}`);
  // Cancel one.
  const q2 = (await t.api('POST', '/api/quota/queue', { token: me.token, body: { chatId: chat.id, content: 'Later' } })).body.queued;
  assert.equal((await t.api('DELETE', `/api/quota/queue/${q2.id}`, { token: me.token })).body.queued.status, 'cancelled');
  assert.equal((await t.api('GET', `/api/quota/queue?chatId=${chat.id}`, { token: me.token })).body.queue.length, 1);
});

test('low-quota mode: short answers from the fast model, no extras; automatic when few messages are left', async () => {
  const me = await signUp();
  const f = fake();
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { lowQuota: 'on' } });
  const chat = await newChat(me.token);
  const r = await say(me.token, chat, 'Explain recursion');
  await flushBackground();
  const call = main(f)[0];
  assert.equal(call.body.model, config.ai.gemini.fastModel);
  assert.equal(call.body.generation_config.max_output_tokens, 900);
  assert.match(call.body.system_instruction, /LOW-QUOTA MODE/);
  assert.equal(f.calls.filter(backgroundKind).length, 0, 'no title/chips/memory request');
  const why = (await t.api('GET', `/api/chats/${chat.id}/messages/${r.body.reply.id}/why`, { token: me.token })).body.why;
  assert.ok(why.notes.some((n) => /Low-quota mode \(switched on/.test(n)));

  // Auto: with 3 or fewer messages left it switches on by itself.
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { lowQuota: 'auto' } });
  await User.updateOne({ _id: me.id }, { $set: { dailyMessageLimit: 4 } });
  await say(me.token, chat, 'And base cases?');
  assert.equal(main(f).at(-1).body.model, config.ai.gemini.fastModel);
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { lowQuota: 'off' } });
  await say(me.token, chat, 'And tail calls?');
  assert.equal(main(f).at(-1).body.model, config.ai.gemini.model);
});

test('the same public file: the first question is answered once for everyone; no names in shared answers', async () => {
  const f = fake('The library closes at 8 pm (p. 1).');
  const text = Buffer.from('College handbook\nThe library opens at 9 am and closes at 8 pm on weekdays.\n');
  async function withFile(name, buffer) {
    const u = await signUp(name);
    const chat = await newChat(u.token);
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: 'text/plain' }), 'handbook.txt');
    form.append('chatId', chat.id);
    await fetch(`${t.base}/api/documents`, { method: 'POST', headers: { authorization: `Bearer ${u.token}` }, body: form });
    await flushDocuments();
    return { ...u, chat };
  }
  const a = await withFile('Asha Das', text);
  const b = await withFile('Ravi Sen', text);
  const c = await withFile('Mitu Roy', Buffer.from('A different handbook. The library closes at 6 pm.\n'));
  const ra = await say(a.token, a.chat, 'When does the library close?');
  assert.ok(ra.body.reply.citations.length > 0);
  assert.doesNotMatch(main(f)[0].body.system_instruction, /Asha/);
  const rb = await say(b.token, b.chat, 'when does the library close');
  assert.equal(rb.body.reply.content, 'The library closes at 8 pm (p. 1).');
  assert.equal(main(f).length, 1, 'answered from the shared answer');
  assert.ok(rb.body.reply.citations.length > 0, 'citations point at their own copy');
  await say(c.token, c.chat, 'When does the library close?');
  assert.equal(main(f).length, 2, 'a different file is not shared');
});
