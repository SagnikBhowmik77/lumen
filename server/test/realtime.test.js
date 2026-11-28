import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startTestServer } from './helpers.js';
import { afterWants, backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse, slowSseResponse } from './fakeGemini.js';
import { flushMemories } from '../src/services/memory.service.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushTitles } from '../src/services/title.service.js';
import { flushSuggestions, parseSuggestions } from '../src/services/suggestions.service.js';
import { recoverInterrupted } from '../src/services/reply.service.js';
import { Conversation, Message, User, Usage } from '../src/models/index.js';

let t;
const sockets = [];
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  while (sockets.length) sockets.pop().close();
  await flushTitles();
  await flushSuggestions();
  await flushMemories();
  __setGeminiFetch(null, null);
});

// --- fake Gemini ------------------------------------------------------------------------------
const isSuggest = (call) => afterWants(call).includes('suggestions');
const use = (answer) => {
  const fake = fakeGemini((call, n) => {
    if (backgroundKind(call)) return extrasResponse({ title: 'Streaming Test', suggestions: ['What next?', 'Show an example', 'Explain simpler'] });
    return typeof answer === 'function' ? answer(call, n) : sseResponse(replyEvents(answer, { pieces: 5 }));
  });
  __setGeminiFetch(fake.fn, async () => {});
  return { ...fake, chatCalls: () => fake.calls.filter((c) => !backgroundKind(c)) };
};
const LONG = 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen.';
const slow = () => (call) => slowSseResponse(replyEvents(LONG, { pieces: 16 }), call.signal, 25);

// --- sockets ----------------------------------------------------------------------------------
const open = (token) => new Promise((resolve, reject) => {
  const s = connect(t.base, { auth: token === undefined ? {} : { token }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(s);
  s.once('connect', () => resolve(s));
  s.once('connect_error', reject);
});
const ask = (s, event, payload) => new Promise((resolve) => s.emit(event, payload, resolve));
const next = (s, event, pred = () => true, ms = 4000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { s.off(event, handler); reject(new Error(`timed out waiting for ${event}`)); }, ms);
  function handler(payload) {
    if (!pred(payload)) return;
    clearTimeout(timer);
    s.off(event, handler);
    resolve(payload);
  }
  s.on(event, handler);
});
const record = (s, event) => {
  const list = [];
  s.on(event, (p) => list.push(p));
  return list;
};

let seq = 0;
const signUp = async (name = 'Asha') => {
  const res = await t.api('POST', '/api/auth/register', { body: { name, email: `rt${++seq}@example.com`, password: 'correct horse 1' } });
  return res.body;
};
const newChat = async (token, body = {}) => (await t.api('POST', '/api/chats', { token, body })).body.chat;

// ---------------------------------------------------------------------------------------------

test('only signed-in people can connect', async () => {
  await assert.rejects(open(), (err) => err.data?.code === 'auth_required');
  await assert.rejects(open('abc.def.ghi'), (err) => err.data?.code === 'invalid_token');
  const { token } = await signUp();
  const s = await open(token);
  assert.ok(s.connected);
});

test('joining checks access to the chat', async () => {
  const me = await signUp();
  const other = await signUp('Other');
  const mine = await newChat(me.token);
  const theirs = await newChat(other.token);
  const s = await open(me.token);
  assert.deepEqual(await ask(s, 'chat:join', { chatId: mine.id }), { ok: true, replying: false });
  const refused = await ask(s, 'chat:join', { chatId: theirs.id });
  assert.equal(refused.ok, false);
  assert.equal(refused.error.code, 'chat_not_found');
  const bad = await ask(s, 'chat:join', { chatId: 'nope' });
  assert.equal(bad.error.code, 'validation_failed');
});

test('a reply streams piece by piece, then the chips and the title arrive', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  const s = await open(token);
  const answer = 'Hello there, this is a streamed answer.';
  use(answer);

  const deltas = record(s, 'reply:delta');
  const gotNew = next(s, 'message:new');
  const gotStart = next(s, 'reply:start');
  const gotDone = next(s, 'reply:done');
  const gotChips = next(s, 'reply:suggestions');
  const gotTitle = next(s, 'chat:title');
  const gotUpdated = next(s, 'chat:updated');

  const ack = await ask(s, 'message:send', { chatId: chat.id, content: 'Stream me something' });
  assert.equal(ack.ok, true);
  const asked = await gotNew;
  assert.equal(asked.message.id, ack.messageId);
  assert.equal(asked.message.content, 'Stream me something');
  assert.equal(asked.message.author.name, 'Asha');
  const start = await gotStart;
  assert.equal(start.message.status, 'streaming');
  assert.deepEqual(start.message.branch, { index: 0, count: 1 });
  const done = await gotDone;
  assert.equal(done.message.status, 'complete');
  assert.equal(done.message.content, answer);
  assert.ok(deltas.length >= 3, `expected several pieces, got ${deltas.length}`);
  assert.equal(deltas.map((d) => d.text).join(''), answer);
  assert.ok(deltas.every((d) => d.messageId === start.message.id));

  const chips = await gotChips;
  assert.deepEqual(chips.suggestions, ['What next?', 'Show an example', 'Explain simpler']);
  assert.equal((await gotTitle).title, 'Streaming Test');
  const updated = await gotUpdated;
  assert.equal(updated.chat.id, chat.id);
  assert.equal(updated.chat.messageCount, 2);
  assert.equal(updated.chat.isOwner, undefined);
  // Saved too: chips are on the reply when the chat is opened later.
  const view = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.deepEqual(view.body.messages[1].suggestions, chips.suggestions);
});

test('another open device sees the same stream', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  const phone = await open(token);
  const laptop = await open(token);
  await ask(laptop, 'chat:join', { chatId: chat.id });
  use('Seen everywhere.');
  const deltas = record(laptop, 'reply:delta');
  const done = next(laptop, 'reply:done');
  await ask(phone, 'message:send', { chatId: chat.id, content: 'Hi from my phone' });
  assert.equal((await done).message.content, 'Seen everywhere.');
  assert.equal(deltas.map((d) => d.text).join(''), 'Seen everywhere.');
});

test('Stop keeps what was written so far', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  const s = await open(token);
  use(slow());
  const firstPiece = next(s, 'reply:delta');
  const done = next(s, 'reply:done');
  await ask(s, 'message:send', { chatId: chat.id, content: 'Count slowly' });
  await firstPiece;
  assert.deepEqual(await ask(s, 'reply:stop', { chatId: chat.id }), { ok: true, stopped: true });
  const final = (await done).message;
  assert.equal(final.status, 'stopped');
  assert.ok(final.content.length > 0 && final.content.length < LONG.length, final.content);
  assert.equal((await Message.findById(final.id)).status, 'stopped');
  // It used the AI, so it counts.
  assert.equal((await Usage.findOne({ user: user.id })).messages, 1);
  // Nothing left to stop; the chat is free again.
  assert.deepEqual(await ask(s, 'reply:stop', { chatId: chat.id }), { ok: true, stopped: false });
  assert.equal((await Conversation.findById(chat.id)).replyingSince, null);
});

test('Regenerate writes a new version next to the old one', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  const s = await open(token);
  use('First version.');
  let done = next(s, 'reply:done');
  const sent = await ask(s, 'message:send', { chatId: chat.id, content: 'Tell me a joke' });
  const first = (await done).message;

  const fake = use('Second version.');
  done = next(s, 'reply:done');
  const ack = await ask(s, 'message:regenerate', { chatId: chat.id, messageId: first.id });
  assert.equal(ack.ok, true);
  const second = (await done).message;
  assert.equal(ack.messageId, second.id);
  assert.equal(second.content, 'Second version.');
  assert.equal(second.parent, sent.messageId);
  assert.deepEqual(second.branch, { index: 1, count: 2 });
  // The AI was given the same question again, not a duplicate of it.
  assert.deepEqual(fake.chatCalls()[0].body.input.map((x) => x.content[0].text), ['Tell me a joke']);

  const view = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.deepEqual(view.body.messages.map((m) => m.content), ['Tell me a joke', 'Second version.']);
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 3);
  assert.equal(view.body.chat.messageCount, 3);

  const onQuestion = await ask(s, 'message:regenerate', { chatId: chat.id, messageId: sent.messageId });
  assert.equal(onQuestion.error.code, 'not_a_reply');
});

test('problems before anything is saved come back on the acknowledgement', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  const s = await open(token);

  // Busy: a second message while the first is still being answered.
  use(slow());
  const done = next(s, 'reply:done');
  await ask(s, 'message:send', { chatId: chat.id, content: 'Slow one' });
  const busy = await ask(s, 'message:send', { chatId: chat.id, content: 'Too soon' });
  assert.equal(busy.ok, false);
  assert.equal(busy.error.code, 'reply_in_progress');
  await done;

  // Daily limit.
  await User.updateOne({ _id: user.id }, { dailyMessageLimit: 1 });
  const limited = await ask(s, 'message:send', { chatId: chat.id, content: 'One more' });
  assert.equal(limited.error.code, 'daily_limit_reached');
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 2);

  assert.equal((await ask(s, 'message:send', { chatId: chat.id, content: '   ' })).error.code, 'validation_failed');
});

test('typing is relayed to the others in the chat only', async () => {
  const owner = await signUp('Owner');
  const member = await signUp('Member');
  const outsider = await signUp('Outsider');
  const chat = await newChat(owner.token);
  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  const a = await open(owner.token);
  const b = await open(member.token);
  const c = await open(outsider.token);
  await ask(a, 'chat:join', { chatId: chat.id });
  await ask(b, 'chat:join', { chatId: chat.id });
  const ownEcho = record(a, 'typing');
  const outsiderSaw = record(c, 'typing');

  const seen = next(b, 'typing');
  a.emit('typing', { chatId: chat.id, typing: true });
  assert.deepEqual(await seen, { chatId: chat.id, user: { id: owner.user.id, name: 'Owner' }, typing: true });
  // Someone who never joined (and can't) cannot broadcast into the chat.
  c.emit('typing', { chatId: chat.id, typing: true });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(ownEcho.length, 0);
  assert.equal(outsiderSaw.length, 0);
});

test('logging out stops an open connection from acting', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  const s = await open(token);
  await t.api('POST', '/api/auth/logout', { token });
  const res = await ask(s, 'chat:join', { chatId: chat.id });
  assert.equal(res.error.code, 'token_revoked');
});

test('the REST routes stream to open devices, and Stop works over REST with the right permissions', async () => {
  const owner = await signUp('Owner');
  const member = await signUp('Member');
  const chat = await newChat(owner.token);
  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  const watcher = await open(owner.token);
  await ask(watcher, 'chat:join', { chatId: chat.id });

  use('Sent over REST.');
  const done = next(watcher, 'reply:done');
  const rest = await t.api('POST', `/api/chats/${chat.id}/messages`, { token: owner.token, body: { content: 'From Postman' } });
  assert.equal(rest.status, 201);
  assert.equal((await done).message.content, 'Sent over REST.');

  // The member starts a slow reply; the owner may stop it, a stranger may not see the chat at all.
  use(slow());
  const m = await open(member.token);
  const firstPiece = next(watcher, 'reply:delta');
  const stopped = next(watcher, 'reply:done');
  await ask(m, 'message:send', { chatId: chat.id, content: 'Member asks slowly' });
  await firstPiece;
  const stranger = await signUp('Stranger');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/stop`, { token: stranger.token })).status, 404);
  const res = await t.api('POST', `/api/chats/${chat.id}/stop`, { token: owner.token });
  assert.deepEqual(res.body, { stopped: true });
  assert.equal((await stopped).message.status, 'stopped');
});

test('a member cannot stop someone else\'s reply in a room they do not own', async () => {
  const owner = await signUp('Owner');
  const member = await signUp('Member');
  const chat = await newChat(owner.token);
  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  const s = await open(owner.token);
  use(slow());
  const firstPiece = next(s, 'reply:delta');
  const done = next(s, 'reply:done');
  await ask(s, 'message:send', { chatId: chat.id, content: 'Owner asks slowly' });
  await firstPiece;
  const res = await t.api('POST', `/api/chats/${chat.id}/stop`, { token: member.token });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'not_your_reply');
  assert.equal((await done).message.status, 'complete');
});

test('with follow-ups switched off, no chips are made', async () => {
  const { token } = await signUp();
  await t.api('PATCH', '/api/me/settings', { token, body: { followUps: false } });
  const chat = await newChat(token, { title: 'No extras' });
  const s = await open(token);
  const fake = use('Plain answer.');
  const done = next(s, 'reply:done');
  await ask(s, 'message:send', { chatId: chat.id, content: 'Hi' });
  await done;
  await flushSuggestions();
  assert.equal(fake.calls.filter(isSuggest).length, 0);
});

test('replies cut off by a restart are marked so they can be regenerated', async () => {
  const { user } = await signUp();
  const chat = await Conversation.create({ owner: user.id, replyingSince: new Date() });
  const q = await Message.create({ conversation: chat._id, role: 'user', content: 'Hi' });
  const r = await Message.create({ conversation: chat._id, parent: q._id, role: 'assistant', status: 'streaming', content: 'Half' });
  assert.ok(await recoverInterrupted() >= 1);
  const fixed = await Message.findById(r._id);
  assert.equal(fixed.status, 'error');
  assert.equal(fixed.error.code, 'ai_interrupted');
  assert.equal((await Conversation.findById(chat._id)).replyingSince, null);
});

test('follow-up suggestions are parsed from JSON, code fences or lists', () => {
  assert.deepEqual(parseSuggestions('```json\n["A one", "B two", "C three", "D four"]\n```'), ['A one', 'B two', 'C three']);
  assert.deepEqual(parseSuggestions('1. **What is X?**\n2. "How does Y work?"\n- Why Z'), ['What is X?', 'How does Y work?', 'Why Z']);
  assert.deepEqual(parseSuggestions('["ok", "ok", "This one is fine"]'), ['This one is fine']);
  assert.deepEqual(parseSuggestions(''), []);
});
