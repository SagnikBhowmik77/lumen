import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { afterWants, backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { detectLanguage } from '../src/ai/language.js';
import { flushTitles } from '../src/services/title.service.js';
import { flushSuggestions } from '../src/services/suggestions.service.js';
import { flushMemories, mentionsSelf, parseFacts, MEMORY_LIMIT } from '../src/services/memory.service.js';
import { Conversation, Memory, Message, Persona, User } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushTitles();
  await flushSuggestions();
  await flushMemories();
  __setGeminiFetch(null, null);
});

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `pm${++seq}@example.com`, password: 'correct horse 1' } })).body;
const newChat = async (token, body = {}) => (await t.api('POST', '/api/chats', { token, body })).body.chat;

// `facts` is what the fake memory extractor "notices".
let fake;
const use = ({ answer = 'Noted.', facts = '[]' } = {}) => {
  fake = fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse({ memories: JSON.parse(facts) });
    return sseResponse(replyEvents(answer));
  });
  __setGeminiFetch(fake.fn, async () => {});
};
const memoryCalls = () => fake.calls.filter((c) => afterWants(c).includes('memories'));
const chatCalls = () => fake.calls.filter((c) => !backgroundKind(c));

// --- personas ---------------------------------------------------------------------------------

test('personas: create, list, edit and delete my own', async () => {
  const { token } = await signUp();
  const created = await t.api('POST', '/api/personas', { token, body: { name: 'Exam Coach', emoji: '🎓', tone: 'encouraging', category: 'study', instructions: 'Quiz me.' } });
  assert.equal(created.status, 201);
  const p = created.body.persona;
  assert.equal(p.name, 'Exam Coach');
  assert.equal(p.tone, 'encouraging');

  const list = await t.api('GET', '/api/personas', { token });
  assert.deepEqual(list.body.personas.map((x) => x.name), ['Exam Coach']);
  assert.ok(list.body.builtIns.length >= 5);
  assert.equal(list.body.defaultPersona, null);

  const edited = await t.api('PATCH', `/api/personas/${p.id}`, { token, body: { description: 'For finals', tone: 'formal' } });
  assert.equal(edited.body.persona.description, 'For finals');
  assert.equal(edited.body.persona.tone, 'formal');
  assert.equal(edited.body.persona.instructions, 'Quiz me.');

  for (const body of [{}, { name: '' }, { tone: 'grumpy' }, { colour: 'red' }]) {
    assert.equal((await t.api('PATCH', `/api/personas/${p.id}`, { token, body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await t.api('POST', '/api/personas', { token, body: { emoji: '🙂' } })).status, 400);
  const dup = await t.api('POST', '/api/personas', { token, body: { name: 'exam coach' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'persona_exists');
});

test('built-in personas are added as my own editable copies', async () => {
  const { token } = await signUp();
  const first = await t.api('POST', '/api/personas/built-in/tutor', { token });
  assert.equal(first.status, 201);
  assert.equal(first.body.persona.name, 'Study Tutor');
  assert.equal(first.body.persona.emoji, '📚');
  assert.match(first.body.persona.instructions, /step by step/);
  const second = await t.api('POST', '/api/personas/built-in/tutor', { token });
  assert.equal(second.body.persona.name, 'Study Tutor 2');
  assert.equal((await t.api('POST', '/api/personas/built-in/nope', { token })).status, 404);
});

test('deleting a persona clears it from my chats and my default', async () => {
  const { token, user } = await signUp();
  const p = (await t.api('POST', '/api/personas', { token, body: { name: 'Temp' } })).body.persona;
  await t.api('PATCH', '/api/me/settings', { token, body: { defaultPersona: p.id } });
  const chat = await newChat(token);
  assert.equal(chat.persona.id, p.id);
  const res = await t.api('DELETE', `/api/personas/${p.id}`, { token });
  assert.deepEqual(res.body, { chatsUpdated: 1 });
  assert.equal((await Conversation.findById(chat.id)).persona, null);
  assert.equal((await User.findById(user.id)).settings.defaultPersona, null);
  assert.equal((await t.api('DELETE', `/api/personas/${p.id}`, { token })).status, 404);
});

test('other people\'s personas are invisible', async () => {
  const a = await signUp();
  const b = await signUp('Ravi');
  const theirs = await Persona.create({ owner: b.user.id, name: 'Secret' });
  assert.equal((await t.api('GET', '/api/personas', { token: a.token })).body.personas.length, 0);
  assert.equal((await t.api('PATCH', `/api/personas/${theirs._id}`, { token: a.token, body: { name: 'Mine' } })).status, 404);
  assert.equal((await t.api('DELETE', `/api/personas/${theirs._id}`, { token: a.token })).status, 404);
});

// --- memories ---------------------------------------------------------------------------------

test('memories: add, list (newest first), edit, delete and clear', async () => {
  const { token } = await signUp();
  const one = await t.api('POST', '/api/memories', { token, body: { text: ' I am vegetarian ' } });
  assert.equal(one.status, 201);
  assert.equal(one.body.memory.text, 'I am vegetarian');
  assert.equal(one.body.memory.source, 'manual');
  await t.api('POST', '/api/memories', { token, body: { text: 'I study CS at KIIT' } });

  const list = await t.api('GET', '/api/memories', { token });
  assert.deepEqual(list.body.memories.map((m) => m.text), ['I study CS at KIIT', 'I am vegetarian']);
  assert.equal(list.body.enabled, true);
  assert.equal(list.body.limit, MEMORY_LIMIT);

  const edited = await t.api('PATCH', `/api/memories/${one.body.memory.id}`, { token, body: { text: 'I am vegan' } });
  assert.equal(edited.body.memory.text, 'I am vegan');
  assert.equal((await t.api('DELETE', `/api/memories/${one.body.memory.id}`, { token })).status, 204);
  assert.equal((await t.api('DELETE', `/api/memories/${one.body.memory.id}`, { token })).status, 404);
  assert.deepEqual((await t.api('DELETE', '/api/memories', { token })).body, { deleted: 1 });
  assert.equal((await t.api('POST', '/api/memories', { token, body: { text: '' } })).status, 400);
});

test('memory is limited, and private to its owner', async () => {
  const { token, user } = await signUp();
  const other = await signUp('Ravi');
  await Memory.insertMany(Array.from({ length: MEMORY_LIMIT }, (_, i) => ({ user: user.id, text: `Fact ${i}` })));
  const full = await t.api('POST', '/api/memories', { token, body: { text: 'One too many' } });
  assert.equal(full.status, 409);
  assert.equal(full.body.error.code, 'memory_full');
  const mine = await Memory.findOne({ user: user.id });
  assert.equal((await t.api('PATCH', `/api/memories/${mine._id}`, { token: other.token, body: { text: 'x' } })).status, 404);
  assert.equal((await t.api('GET', '/api/memories', { token: other.token })).body.memories.length, 0);
});

test('Lumen notices facts I tell it, skips secrets and repeats, and tells my devices', async () => {
  const { token, user } = await signUp();
  const chat = await newChat(token);
  use({ facts: '["I am vegetarian", "My password is hunter2", "I study CS at KIIT", "I am vegetarian."]' });
  const res = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: "I'm vegetarian and I study CS at KIIT. Suggest a lunch." } });
  assert.equal(res.status, 201);
  await flushMemories();
  const saved = await Memory.find({ user: user.id }).sort({ createdAt: 1, _id: 1 });
  assert.deepEqual(saved.map((m) => m.text), ['I am vegetarian', 'I study CS at KIIT']);
  assert.ok(saved.every((m) => m.source === 'chat' && String(m.conversation) === chat.id));
  // One request asked for chips and memories together, and facts come only from the person's words.
  assert.equal(fake.calls.filter((c) => backgroundKind(c)).length, 1);
  const prompt = memoryCalls()[0].body.input[0].content[0].text;
  assert.match(prompt, /with these keys: title, suggestions, memories\./);
  assert.match(prompt, /User: I'm vegetarian and I study CS at KIIT/);
  assert.match(prompt, /taken ONLY from the User's message \(never from the Assistant\)/);

  // Next time, already-known facts are not saved twice.
  use({ facts: '["I study CS at KIIT", "I live in Kolkata"]' });
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'I live in Kolkata, by the way.' } });
  await flushMemories();
  assert.match(memoryCalls()[0].body.input[0].content[0].text, /\d\. I study CS at KIIT/);
  assert.deepEqual((await Memory.find({ user: user.id }).sort({ createdAt: 1, _id: 1 })).map((m) => m.text), ['I am vegetarian', 'I study CS at KIIT', 'I live in Kolkata']);

  // And the memories are used in the next reply.
  use();
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'What should I cook tonight?' } });
  assert.match(chatCalls()[0].body.system_instruction, /- I live in Kolkata/);
});

test('no extraction when memory is off, or when the message is not about me', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  use({ facts: '["I like tea"]' });
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'What is the capital of France?' } });
  await flushMemories();
  assert.equal(memoryCalls().length, 0);

  await t.api('PATCH', '/api/me/settings', { token, body: { memoryEnabled: false } });
  use({ facts: '["I like tea"]' });
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'I really like tea, remember that.' } });
  await flushMemories();
  assert.equal(memoryCalls().length, 0);
  assert.equal((await t.api('GET', '/api/memories', { token })).body.enabled, false);
});

test('memory helpers: secrets and repeats are dropped, only self-talk triggers a call', () => {
  assert.deepEqual(parseFacts('```json\n["I am 21", "My OTP is 482913", "My card number is 4111 1111", "Call me Sagu"]\n```', ['I am 21 years old']), ['Call me Sagu']);
  assert.deepEqual(parseFacts('nothing to add'), []);
  assert.deepEqual(parseFacts('[1, "ok", "I love cricket"]'), ['I love cricket']);
  assert.equal(mentionsSelf('What is the capital of France?'), false);
  assert.equal(mentionsSelf('I am preparing for GATE'), true);
  assert.equal(mentionsSelf('আমি কলকাতায় থাকি'), true);
  assert.equal(mentionsSelf('mera naam Sagnik hai'), true);
  assert.equal(mentionsSelf('hi'), false);
});

// --- language ---------------------------------------------------------------------------------

test('the language of each message is detected', () => {
  assert.equal(detectLanguage('বাইনারি সার্চ ট্রি কী?'), 'bn');
  assert.equal(detectLanguage('मुझे रिकर्शन समझाओ'), 'hi');
  assert.equal(detectLanguage('Bhai ek line mein batao, recursion kya hota hai?'), 'hinglish');
  assert.equal(detectLanguage('ami kemon achi bolo to, ekta golpo bolo'), 'banglish');
  assert.equal(detectLanguage('What is a binary search tree?'), 'en');
  assert.equal(detectLanguage('Explain DSA, please: বাংলায় বলো আমাকে পুরোটা'), 'bn');
  assert.equal(detectLanguage('こんにちは、元気ですか'), 'ja');
  assert.equal(detectLanguage('?!'), null);
});

test('the detected language is saved and made explicit for the AI', async () => {
  const { token } = await signUp();
  const chat = await newChat(token);
  use({ answer: 'বাইনারি সার্চ ট্রি হলো…' });
  const res = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'বাইনারি সার্চ ট্রি কী?' } });
  assert.equal((await Message.findById(res.body.messages[0].id)).language, 'bn');
  assert.match(chatCalls()[0].body.system_instruction, /latest message is in Bengali \(Bangla script\)/);

  // A fixed language in settings wins over detection.
  await t.api('PATCH', '/api/me/settings', { token, body: { language: 'en' } });
  use();
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'আর একটু বলো' } });
  const system = chatCalls()[0].body.system_instruction;
  assert.match(system, /Always reply in English/);
  assert.doesNotMatch(system, /latest message is in/);
});

test('options list the languages, tones and categories for the app', async () => {
  const { token } = await signUp();
  const res = await t.api('GET', '/api/ai/options', { token });
  assert.equal(res.status, 200);
  const bengali = res.body.languages.find((l) => l.code === 'bn');
  assert.equal(bengali.name, 'Bengali');
  assert.equal(res.body.languages[0].code, 'auto');
  assert.ok(res.body.tones.includes('encouraging'));
  assert.ok(res.body.categories.includes('study'));
});
