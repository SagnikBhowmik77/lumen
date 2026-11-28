import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { afterWants, backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse, jsonResponse } from './fakeGemini.js';
import { flushMemories } from '../src/services/memory.service.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushTitles, cleanTitle, provisionalTitle } from '../src/services/title.service.js';
import { flushSuggestions } from '../src/services/suggestions.service.js';
import { historyTurns } from '../src/services/reply.service.js';
import { Conversation, Message, Persona, User, Usage } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushTitles(); await flushSuggestions(); await flushMemories(); __setGeminiFetch(null, null); });

const isTitleCall = (call) => afterWants(call).includes('title');
// Chat replies come from `answer`; the after-reply request gets `title` and some chips.
const use = (answer, title = 'Heaps Explained') => {
  const fake = fakeGemini((call, n) => {
    if (backgroundKind(call)) return extrasResponse({ title, suggestions: ['Tell me more', 'Give an example', 'Why?'] });
    return typeof answer === 'function' ? answer(call, n) : sseResponse(replyEvents(answer));
  });
  __setGeminiFetch(fake.fn, async () => {});
  return { ...fake, chatCalls: () => fake.calls.filter((c) => !backgroundKind(c)) };
};

let seq = 0;
const signUp = async (name = 'Asha') => {
  const res = await t.api('POST', '/api/auth/register', { body: { name, email: `msg${++seq}@example.com`, password: 'correct horse 1' } });
  return res.body;
};
const newChat = async (token, body = {}) => (await t.api('POST', '/api/chats', { token, body })).body.chat;
const send = (token, chatId, content) => t.api('POST', `/api/chats/${chatId}/messages`, { token, body: { content } });

test('sending a message saves it and the AI reply, and titles the chat', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  const fake = use('A heap is a complete binary tree with the heap property.');
  const res = await send(token, chat.id, 'What is a heap in data structures?');
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.reply.status, 'complete');
  assert.equal(res.body.reply.content, 'A heap is a complete binary tree with the heap property.');
  assert.equal(res.body.reply.model, config.ai.gemini.model);
  assert.deepEqual(res.body.messages.map((m) => m.role), ['user', 'assistant']);
  assert.equal(res.body.messages[0].author.id, user.id);
  assert.equal(res.body.chat.messageCount, 2);
  assert.equal(res.body.chat.replying, false);
  // A title straight away: the provisional one, or already the AI's (the fake AI is very fast)...
  assert.ok(['What is a heap in data structures?', 'Heaps Explained'].includes(res.body.chat.title), res.body.chat.title);
  assert.equal(res.body.usage.used, 1);
  assert.deepEqual(fake.chatCalls()[0].body.input, [{ type: 'user_input', content: [{ type: 'text', text: 'What is a heap in data structures?' }] }]);

  // ...replaced by the AI's title in the background.
  await flushTitles();
  const after1 = await t.api('GET', `/api/chats/${chat.id}`, { token });
  assert.equal(after1.body.chat.title, 'Heaps Explained');
  assert.equal(after1.body.chat.titleSource, 'auto');
  // Title requests use the fast model and do not count towards the daily limit.
  assert.equal((await Usage.findOne({ user: user.id })).messages, 1);
});

test('later messages carry the conversation so far, and only the first one is titled', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  let answers = 0;
  const fake = use(() => sseResponse(replyEvents(++answers === 1 ? 'OK, noted: 47.' : '50')));
  await send(token, chat.id, 'My favourite number is 47.');
  await flushTitles();
  const res = await send(token, chat.id, 'What is it plus 3?');
  assert.equal(res.body.reply.content, '50');
  assert.deepEqual(res.body.messages.map((m) => m.content), ['My favourite number is 47.', 'OK, noted: 47.', 'What is it plus 3?', '50']);
  const input = fake.chatCalls()[1].body.input;
  assert.deepEqual(input.map((s) => [s.type, s.content[0].text]), [
    ['user_input', 'My favourite number is 47.'],
    ['model_output', 'OK, noted: 47.'],
    ['user_input', 'What is it plus 3?'],
  ]);
  assert.equal(fake.calls.filter(isTitleCall).length, 1);
  // Each message hangs off the previous one.
  const [q1, a1, q2, a2] = res.body.messages;
  assert.equal(q1.parent, null);
  assert.equal(a1.parent, q1.id);
  assert.equal(q2.parent, a1.id);
  assert.equal(a2.parent, q2.id);
});

test('a title I typed is never replaced by the AI', async () => {
  const { token } = await signUp();
  const chat = await newChat(token, { title: 'My own title' });
  use('Sure.');
  await send(token, chat.id, 'Hello there');
  await flushTitles();
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.chat.title, 'My own title');
});

test('the chat\'s persona and my bot name shape the reply', async () => {
  const { token, user } = await signUp();
  await t.api('PATCH', '/api/me/settings', { token, body: { botName: 'Mira' } });
  const tutor = await Persona.create({ owner: user.id, name: 'Tutor', tone: 'encouraging', instructions: 'Always give one example.' });
  const chat = await newChat(token, { personaId: String(tutor._id) });
  const fake = use('Example: 2 + 2 = 4.');
  await send(token, chat.id, 'Teach me addition');
  const system = fake.chatCalls()[0].body.system_instruction;
  assert.match(system, /You are Mira/);
  assert.match(system, /persona "Tutor"/);
  assert.match(system, /Always give one example/);
});

test('when the AI fails the question stays, the reply shows the error, and the message is not counted', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  use(() => jsonResponse(403, { error: { message: 'API key not valid' } }));
  const res = await send(token, chat.id, 'First try');
  assert.equal(res.status, 201);
  assert.equal(res.body.reply.status, 'error');
  assert.equal(res.body.reply.error.code, 'ai_bad_key');
  assert.deepEqual(res.body.messages.map((m) => m.content), ['First try', '']);
  const usage = await Usage.findOne({ user: user.id });
  assert.equal(usage.messages, 0);
  assert.equal(usage.failures, 1);

  // The failed reply is left out next time; the two questions reach the AI as one turn.
  const fake = use('Got both.');
  const again = await send(token, chat.id, 'Second try');
  assert.equal(again.body.reply.status, 'complete');
  assert.deepEqual(fake.chatCalls()[0].body.input, [
    { type: 'user_input', content: [{ type: 'text', text: 'First try\n\nSecond try' }] },
  ]);
});

test('only one reply at a time per chat', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  use(async () => { await gate; return sseResponse(replyEvents('Done.')); });
  const first = send(token, chat.id, 'Slow question');
  // Wait until the first request holds the chat.
  for (let i = 0; i < 50 && !(await Conversation.findById(chat.id)).replyingSince; i++) await new Promise((r) => setTimeout(r, 10));
  const second = await send(token, chat.id, 'Impatient question');
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'reply_in_progress');
  release();
  assert.equal((await first).status, 201);
  // Free again afterwards.
  use('Now it works.');
  assert.equal((await send(token, chat.id, 'Next question')).status, 201);
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 4);
});

test('at the daily limit nothing is saved', async () => {
  const { token, user } = await signUp();
  await User.updateOne({ _id: user.id }, { dailyMessageLimit: 1 });
  const chat = await newChat(token);
  use('One.');
  assert.equal((await send(token, chat.id, 'One')).status, 201);
  const res = await send(token, chat.id, 'Two');
  assert.equal(res.status, 429);
  assert.equal(res.body.error.code, 'daily_limit_reached');
  assert.equal(await Message.countDocuments({ conversation: chat.id }), 2);
  assert.equal((await Conversation.findById(chat.id)).replyingSince, null, 'the chat is not left locked');
});

test('room members can send messages; strangers cannot', async () => {
  const owner = await signUp('Owner');
  const member = await signUp('Member');
  const stranger = await signUp('Stranger');
  const chat = await newChat(owner.token);
  await Conversation.updateOne({ _id: chat.id }, { $set: { 'room.enabled': true, 'room.members': [{ user: member.user.id }] } });
  use('Hi both!');
  const res = await send(member.token, chat.id, 'Hello from the member');
  assert.equal(res.status, 201);
  assert.equal(res.body.messages[0].author.name, 'Member');
  assert.equal((await send(stranger.token, chat.id, 'Let me in')).status, 404);
});

test('messages are validated', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  for (const content of ['', '   ', 'x'.repeat(8001)]) {
    assert.equal((await send(token, chat.id, content)).status, 400);
  }
});

test('quota: at most one extra request per reply, and none when nothing is needed', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  const fake = use('Sure.');
  // First reply in a new chat: title + chips + memories (the person talks about themselves) in ONE request.
  await send(token, chat.id, 'I am learning Rust and I live in Pune. Where do I start?');
  await flushTitles();
  const extras = fake.calls.filter((c) => backgroundKind(c));
  assert.equal(extras.length, 1);
  assert.deepEqual(afterWants(extras[0]), ['title', 'suggestions', 'memories']);
  // Later reply, chips switched off, nothing personal: no extra request at all.
  await t.api('PATCH', '/api/me/settings', { token, body: { followUps: false } });
  await send(token, chat.id, 'What is a borrow checker?');
  await flushTitles();
  assert.equal(fake.calls.filter((c) => backgroundKind(c)).length, 1);
  assert.equal(fake.chatCalls().length, 2);
});

test('after-reply extras: a broken or partial JSON answer is handled safely', async () => {
  const { parseExtras, extrasWanted } = await import('../src/services/afterReply.service.js');
  assert.deepEqual(parseExtras('```json\n{"title": "Rust Basics", "suggestions": ["a b c"]}\n```'), { title: 'Rust Basics', suggestions: ['a b c'] });
  assert.deepEqual(parseExtras('not json at all'), {});
  assert.deepEqual(parseExtras('["an", "array"]'), {});
  const user = { settings: { followUps: true, memoryEnabled: true } };
  assert.deepEqual(extrasWanted(user, { isFirst: false, titleSource: 'auto', questionId: null, question: 'I like tea' }), { title: false, suggestions: true, memories: false });
});

test('helpers: titles are cleaned up, provisional titles are cut at a word', () => {
  assert.equal(cleanTitle('**Title: "Heaps Explained."**\nextra'), 'Heaps Explained');
  assert.equal(cleanTitle('  “হিপ ডেটা স্ট্রাকচার।” '), 'হিপ ডেটা স্ট্রাকচার');
  assert.equal(cleanTitle('\n\n'), '');
  assert.equal(provisionalTitle('  short   one '), 'short one');
  const long = provisionalTitle('How do I reverse a singly linked list in C without using any extra memory at all?');
  assert.ok(long.length <= 61 && long.endsWith('…') && !long.includes('  '));
  assert.deepEqual(historyTurns([
    { role: 'user', content: 'a', status: 'complete' },
    { role: 'assistant', content: '', status: 'error' },
    { role: 'user', content: 'b', status: 'complete' },
    { role: 'assistant', content: 'partial', status: 'stopped' },
  ]), [{ role: 'user', text: 'a\n\nb' }, { role: 'assistant', text: 'partial' }]);
});
