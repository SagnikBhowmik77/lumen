import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { flushMemories } from '../src/services/memory.service.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushTitles } from '../src/services/title.service.js';
import { flushSuggestions } from '../src/services/suggestions.service.js';
import { Conversation, Message } from '../src/models/index.js';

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

// The fake AI answers "A:<the question it was asked last>", so each reply shows what it answered.
const isBackground = (call) => Boolean(backgroundKind(call));
let fake;
const useEcho = () => {
  fake = fakeGemini((call) => {
    if (isBackground(call)) return extrasResponse();
    const last = call.body.input.at(-1).content[0].text;
    return sseResponse(replyEvents(`A:${last}`));
  });
  __setGeminiFetch(fake.fn, async () => {});
};
const chatCalls = () => fake.calls.filter((c) => !isBackground(c));

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `br${++seq}@example.com`, password: 'correct horse 1' } })).body;
const newChat = async (token) => (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
const send = (token, chatId, content) => t.api('POST', `/api/chats/${chatId}/messages`, { token, body: { content } });
const edit = (token, chatId, messageId, content) => t.api('POST', `/api/chats/${chatId}/messages/${messageId}/edit`, { token, body: { content } });
const branch = (token, chatId, messageId, index) => t.api('POST', `/api/chats/${chatId}/branch`, { token, body: { messageId, index } });
const contents = (res) => res.body.messages.map((m) => m.content);

// A chat with q1 a1 q2 a2.
async function twoTurns() {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  useEcho();
  await send(token, chat.id, 'q1');
  const res = await send(token, chat.id, 'q2');
  assert.deepEqual(contents(res), ['q1', 'A:q1', 'q2', 'A:q2']);
  return { token, user, chat, msgs: res.body.messages };
}

test('editing the last question adds a new version and answers it', async () => {
  const { token, chat, msgs } = await twoTurns();
  const res = await edit(token, chat.id, msgs[2].id, 'q2 edited');
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(contents(res), ['q1', 'A:q1', 'q2 edited', 'A:q2 edited']);
  assert.deepEqual(res.body.messages[2].branch, { index: 1, count: 2 });
  assert.equal(res.body.messages[2].parent, msgs[1].id);
  // The AI saw the conversation up to the edit, with the new wording, not the old question.
  assert.deepEqual(chatCalls().at(-1).body.input.map((s) => s.content[0].text), ['q1', 'A:q1', 'q2 edited']);
  // Nothing was deleted.
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 6);
});

test('editing an early question starts a fresh branch; switching back restores the whole old conversation', async () => {
  const { token, chat, msgs } = await twoTurns();
  const edited = await edit(token, chat.id, msgs[0].id, 'q1 v2');
  assert.deepEqual(contents(edited), ['q1 v2', 'A:q1 v2']);
  assert.deepEqual(edited.body.messages[0].branch, { index: 1, count: 2 });
  assert.deepEqual(chatCalls().at(-1).body.input.map((s) => s.content[0].text), ['q1 v2']);

  // ‹ 1/2: back to the original first question, and everything that followed it.
  const back = await branch(token, chat.id, edited.body.messages[0].id, 0);
  assert.equal(back.status, 200);
  assert.deepEqual(contents(back), ['q1', 'A:q1', 'q2', 'A:q2']);
  assert.deepEqual(back.body.messages[0].branch, { index: 0, count: 2 });
  // It is saved: opening the chat later shows the same branch.
  assert.deepEqual(contents(await t.api('GET', `/api/chats/${chat.id}`, { token })), ['q1', 'A:q1', 'q2', 'A:q2']);

  // Carrying on from the restored branch continues it, not the other one.
  const more = await send(token, chat.id, 'q3');
  assert.deepEqual(contents(more), ['q1', 'A:q1', 'q2', 'A:q2', 'q3', 'A:q3']);
  assert.equal(more.body.messages[4].parent, msgs[3].id);
  assert.deepEqual(chatCalls().at(-1).body.input.map((s) => s.content[0].text), ['q1', 'A:q1', 'q2', 'A:q2', 'q3']);

  // 2/2 ›: forward again.
  const forward = await branch(token, chat.id, msgs[0].id, 1);
  assert.deepEqual(contents(forward), ['q1 v2', 'A:q1 v2']);
});

test('reply versions made by Regenerate can be switched too', async () => {
  const { token, chat, msgs } = await twoTurns();
  const regen = await t.api('POST', `/api/chats/${chat.id}/messages/${msgs[3].id}/regenerate`, { token });
  assert.equal(regen.status, 201);
  assert.deepEqual(regen.body.messages[3].branch, { index: 1, count: 2 });
  const first = await branch(token, chat.id, regen.body.messages[3].id, 0);
  assert.equal(first.body.messages[3].id, msgs[3].id);
  assert.deepEqual(first.body.messages[3].branch, { index: 0, count: 2 });
});

test('only questions, and only your own, can be edited', async () => {
  const owner = await signUp('Owner');
  const member = await signUp('Member');
  const chat = await newChat(owner.token);
  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  useEcho();
  const res = await send(owner.token, chat.id, 'Owner question');
  const [question, answer] = res.body.messages;

  const notMine = await edit(member.token, chat.id, question.id, 'Hijacked');
  assert.equal(notMine.status, 403);
  assert.equal(notMine.body.error.code, 'not_your_message');
  const aReply = await edit(owner.token, chat.id, answer.id, 'Rewrite the answer');
  assert.equal(aReply.status, 400);
  assert.equal(aReply.body.error.code, 'not_a_question');
  const stranger = await signUp('Stranger');
  assert.equal((await edit(stranger.token, chat.id, question.id, 'x')).status, 404);
  assert.equal((await edit(owner.token, chat.id, question.id, '   ')).status, 400);
  // Refused edits used nothing: the chat still has just its two messages.
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 2);
});

test('switching checks the version exists and waits for a running reply', async () => {
  const { token, chat, msgs } = await twoTurns();
  const tooFar = await branch(token, chat.id, msgs[0].id, 1);
  assert.equal(tooFar.status, 400);
  assert.equal(tooFar.body.error.code, 'no_such_version');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/branch`, { token, body: { messageId: msgs[0].id, index: -1 } })).status, 400);

  await Conversation.updateOne({ _id: chat.id }, { replyingSince: new Date() });
  const busy = await branch(token, chat.id, msgs[0].id, 0);
  assert.equal(busy.status, 409);
  assert.equal(busy.body.error.code, 'reply_in_progress');
});

test('over the live connection: edit streams a new answer, and a switch reaches the other devices', async () => {
  const { token, chat, msgs } = await twoTurns();
  const open = () => new Promise((resolve, reject) => {
    const s = connect(t.base, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
    sockets.push(s);
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
  const ask = (s, event, payload) => new Promise((resolve) => s.emit(event, payload, resolve));
  const phone = await open();
  const laptop = await open();
  await ask(laptop, 'chat:join', { chatId: chat.id });

  const done = new Promise((resolve) => laptop.once('reply:done', resolve));
  const ack = await ask(phone, 'message:edit', { chatId: chat.id, messageId: msgs[2].id, content: 'q2 from phone' });
  assert.equal(ack.ok, true);
  assert.equal((await done).message.content, 'A:q2 from phone');

  const switched = new Promise((resolve) => laptop.once('chat:branch', resolve));
  const res = await ask(phone, 'chat:branch', { chatId: chat.id, messageId: msgs[2].id, index: 0 });
  assert.equal(res.ok, true);
  assert.deepEqual(res.messages.map((m) => m.content), ['q1', 'A:q1', 'q2', 'A:q2']);
  const event = await switched;
  assert.equal(event.activeLeaf, msgs[3].id);
  assert.equal(event.by.name, 'Asha');

  const bad = await ask(phone, 'chat:branch', { chatId: chat.id, messageId: msgs[2].id, index: 5 });
  assert.equal(bad.error.code, 'no_such_version');
});
