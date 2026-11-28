import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, embeddingResponse, extrasResponse, fakeGemini, isEmbedCall, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { ChatVector, Conversation, KnowledgeItem, QuestionVector, User } from '../src/models/index.js';
import { __resetBrain, __setPageFetch, indexQuestions, privateAddress } from '../src/services/brain.service.js';

let t;
let f;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); __setPageFetch(null); __resetBrain(); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pq${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
// Fake Gemini: embeddings from word counts; replies say which question they answer.
function ai(reply = (text) => `Answer about: ${text}`) {
  f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    const text = c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
    return sseResponse(replyEvents(reply(text, c)));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const chatCalls = () => f.calls.filter((c) => !isEmbedCall(c) && !backgroundKind(c));
async function ask(me, content, chatId) {
  const id = chatId ?? (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat.id;
  const r = (await t.api('POST', `/api/chats/${id}/messages`, { token: me.token, body: { content } })).body;
  return { chatId: id, reply: r.reply };
}

test('ask my past chats: questions are indexed in one batch, found by meaning with their answers', async () => {
  const me = await signUp();
  ai();
  const a = await ask(me, 'resume tips for software jobs');
  const b = await ask(me, 'best biryani recipe kolkata style');
  await ask(me, 'resume format for software jobs');
  const embedsBefore = f.calls.filter(isEmbedCall).length;
  assert.equal((await t.api('POST', '/api/brain/index', { token: me.token })).body.indexed, 3);
  assert.equal(f.calls.filter(isEmbedCall).length - embedsBefore, 1, 'all three in one request');
  assert.equal((await t.api('POST', '/api/brain/index', { token: me.token })).body.indexed, 0);
  assert.deepEqual((await t.api('GET', '/api/brain/status', { token: me.token })).body, { indexed: 3, questions: 3, knowledge: 0, folders: 0 });

  const found = (await t.api('GET', '/api/brain/search?q=resume%20tips', { token: me.token })).body.results;
  assert.equal(found[0].question, 'resume tips for software jobs');
  assert.equal(found[0].chatId, a.chatId);
  assert.match(found[0].answer, /Answer about: resume tips/);
  assert.ok(!found.some((r) => r.chatId === b.chatId));
  // Another person finds nothing of mine; a trashed chat drops out.
  const other = await signUp('Ravi');
  assert.equal((await t.api('GET', '/api/brain/search?q=resume%20tips', { token: other.token })).body.results.length, 0);
  await t.api('DELETE', `/api/chats/${a.chatId}`, { token: me.token });
  assert.ok(!(await t.api('GET', '/api/brain/search?q=resume%20tips', { token: me.token })).body.results.some((r) => r.chatId === a.chatId));

  // One answer written from the matches, citing them.
  ai(() => 'You were told to keep it to one page [1].');
  const ans = (await t.api('POST', '/api/brain/answer', { token: me.token, body: { q: 'my resume format for jobs' } })).body;
  assert.equal(ans.answer, 'You were told to keep it to one page [1].');
  assert.equal(ans.sources[0].question, 'resume format for software jobs');
  const prompt = chatCalls().at(-1).body.input.at(-1).content[0].text;
  assert.match(prompt, /\[1\] \(\d{4}-\d{2}-\d{2}, chat ".+"\)\nQ: resume format for software jobs/);
});

test('you asked this before: the same question finds the old answer; a different one does not', async () => {
  const me = await signUp();
  ai();
  await ask(me, 'how many bones are in the human body');
  await indexQuestions(me.id);
  const hit = (await t.api('POST', '/api/brain/similar', { token: me.token, body: { text: 'How many bones are in the human body?' } })).body.match;
  assert.equal(hit.question, 'how many bones are in the human body');
  assert.match(hit.answer, /Answer about: how many bones/);
  assert.ok(hit.score >= 0.88);
  assert.equal((await t.api('POST', '/api/brain/similar', { token: me.token, body: { text: 'what is the capital of japan' } })).body.match, null);
  // The check's embedding is reused when that question is indexed later (no second request).
  const before = f.calls.filter(isEmbedCall).length;
  await ask(me, 'what is the capital of japan');
  await indexQuestions(me.id);
  assert.equal(f.calls.filter(isEmbedCall).length, before);
});

test('related chats: chats whose questions point the same way', async () => {
  const me = await signUp();
  ai();
  const a = await ask(me, 'resume tips for software jobs');
  const b = await ask(me, 'resume format for software jobs');
  const c = await ask(me, 'best biryani recipe kolkata style');
  await indexQuestions(me.id);
  const rel = (await t.api('GET', `/api/brain/related/${a.chatId}`, { token: me.token })).body.chats;
  assert.deepEqual(rel.map((r) => r.id), [b.chatId]);
  assert.ok(!rel.some((r) => r.id === c.chatId));
  assert.equal(await ChatVector.countDocuments({ user: me.id }), 3);
  // Deleting a chat for good removes its vectors.
  await t.api('DELETE', `/api/chats/${b.chatId}?forever=true`, { token: me.token });
  assert.equal(await QuestionVector.countDocuments({ chat: b.chatId }), 0);
  assert.equal(await ChatVector.countDocuments({ chat: b.chatId }), 0);
});

test('knowledge base: notes and links are used in replies when relevant (and named in Why)', async () => {
  const me = await signUp();
  ai();
  const note = (await t.api('POST', '/api/brain/knowledge', { token: me.token, body: { kind: 'note', title: 'Office network', text: 'office network name LumenNet', tags: ['work'] } })).body.item;
  assert.deepEqual([note.kind, note.indexed, note.useInAnswers], ['note', true, true]);
  __setPageFetch(async () => new Response('<html><head><title>Exam timetable 2027</title><script>bad()</script></head><body><h1>Board exam timetable</h1><p>Physics exam on 12 March</p></body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }),
    async () => [{ address: '93.184.216.34', family: 4 }]);
  const link = (await t.api('POST', '/api/brain/knowledge', { token: me.token, body: { kind: 'link', url: 'https://example.com/timetable' } })).body.item;
  assert.deepEqual([link.title, link.hasPageText], ['Exam timetable 2027', true]);
  assert.ok(!(await KnowledgeItem.findById(link.id)).pageText.includes('bad()'));

  // Never this machine or a private network.
  for (const url of ['http://127.0.0.1/admin', 'http://localhost:8760/api', 'http://[::1]/', 'ftp://example.com/x']) {
    assert.equal((await t.api('POST', '/api/brain/knowledge', { token: me.token, body: { kind: 'link', url } })).status, 400, url);
  }
  __setPageFetch(null, async () => [{ address: '10.0.0.5', family: 4 }]);
  assert.equal((await t.api('POST', '/api/brain/knowledge', { token: me.token, body: { kind: 'link', url: 'https://intranet.example.com/' } })).body.error.code, 'private_url');
  assert.deepEqual(['169.254.169.254', '192.168.1.1', '::ffff:127.0.0.1', 'fd00::1'].map(privateAddress), [true, true, true, true]);
  assert.equal(privateAddress('8.8.8.8'), false);

  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  const r = (await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'what is the office network name' } })).body;
  const sys = chatCalls().at(-1).body.system_instruction;
  assert.match(sys, /From the person's own knowledge base[\s\S]*\[K1\] <untrusted source="Office network">\noffice network name LumenNet/);
  assert.ok(!sys.includes('Exam timetable'));
  const why = (await t.api('GET', `/api/chats/${chat.id}/messages/${r.reply.id}/why`, { token: me.token })).body.why;
  assert.ok(why.notes.includes('From your knowledge base: Office network'));
  // Switched off for that item: not used.
  await t.api('PATCH', `/api/brain/knowledge/${note.id}`, { token: me.token, body: { useInAnswers: false } });
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'office network name again please' } });
  assert.ok(!chatCalls().at(-1).body.system_instruction.includes('LumenNet'));
  assert.deepEqual((await t.api('GET', '/api/brain/knowledge?q=timetable', { token: me.token })).body.items.map((i) => i.id), [link.id]);
  assert.equal((await t.api('DELETE', `/api/brain/knowledge/${link.id}`, { token: me.token })).status, 204);
});

test('smart folders by meaning, tags and category; tag colours one at a time', async () => {
  const me = await signUp();
  ai();
  const a = await ask(me, 'resume tips for software jobs');
  const b = await ask(me, 'best biryani recipe kolkata style');
  await indexQuestions(me.id);
  const folder = (await t.api('POST', '/api/brain/folders', { token: me.token, body: { name: 'Job hunt', emoji: '💼', query: 'resume software jobs', threshold: 0.5 } })).body.folder;
  const inside = (await t.api('GET', `/api/brain/folders/${folder.id}/chats`, { token: me.token })).body.chats;
  assert.deepEqual(inside.map((c) => c.id), [a.chatId]);
  await t.api('PATCH', `/api/chats/${b.chatId}`, { token: me.token, body: { tags: ['food'] } });
  const byTag = (await t.api('POST', '/api/brain/folders', { token: me.token, body: { name: 'Food', tags: ['food'] } })).body.folder;
  assert.deepEqual((await t.api('GET', `/api/brain/folders/${byTag.id}/chats`, { token: me.token })).body.chats.map((c) => c.id), [b.chatId]);
  assert.equal((await t.api('POST', '/api/brain/folders', { token: me.token, body: { name: 'Empty' } })).body.error.code, 'empty_rule');
  assert.equal((await t.api('GET', '/api/brain/folders', { token: me.token })).body.folders.length, 2);

  let s = (await t.api('PATCH', '/api/me/settings', { token: me.token, body: { tagColors: { food: 'orange', work: 'sky' } } })).body.user.settings;
  assert.deepEqual(s.tagColors, { food: 'orange', work: 'sky' });
  s = (await t.api('PATCH', '/api/me/settings', { token: me.token, body: { tagColors: { work: '' } } })).body.user.settings;
  assert.deepEqual(s.tagColors, { food: 'orange' });
  assert.equal((await t.api('PATCH', '/api/me/settings', { token: me.token, body: { tagColors: { food: 'neon' } } })).status, 400);
  s = (await t.api('PATCH', '/api/me/settings', { token: me.token, body: { brain: { askedBefore: false } } })).body.user.settings;
  assert.deepEqual(s.brain, { askedBefore: false, useKnowledge: true });
});

test('deleting an account removes its brain data', async () => {
  const me = await signUp('Gone');
  ai();
  await ask(me, 'question to forget later please');
  await indexQuestions(me.id);
  await t.api('POST', '/api/brain/knowledge', { token: me.token, body: { kind: 'snippet', title: 'Code', text: 'console.log(1)' } });
  await t.api('DELETE', '/api/me', { token: me.token, body: { password: 'correct horse 1', mode: 'now' } });
  for (const M of [QuestionVector, ChatVector, KnowledgeItem]) assert.equal(await M.countDocuments({ user: me.id }), 0);
  assert.equal(await Conversation.countDocuments({ owner: me.id }), 0);
});

test('long questions and long pages fit (found live: text clipped with … went 1 over the limit)', async () => {
  const me = await signUp('Long');
  ai();
  await ask(me, `explain this long question ${'word '.repeat(200)}`);
  assert.equal(await indexQuestions(me.id), 1);
  const page = `<html><head><title>${'T'.repeat(300)}</title></head><body><nav>Jump to content Main menu</nav><main><p>${'Real content here. '.repeat(600)}</p></main><footer>Footer links</footer></body></html>`;
  __setPageFetch(async () => new Response(page, { status: 200, headers: { 'content-type': 'text/html' } }), async () => [{ address: '93.184.216.34', family: 4 }]);
  const item = (await t.api('POST', '/api/brain/knowledge', { token: me.token, body: { kind: 'link', url: 'https://example.com/long' } })).body.item;
  const saved = await KnowledgeItem.findById(item.id).lean();
  assert.ok(saved.pageText.length <= 6000 && saved.title.length <= 120);
  assert.ok(saved.pageText.startsWith('Real content here.'));
  assert.ok(!saved.pageText.includes('Main menu') && !saved.pageText.includes('Footer links'));
});

test('search by topic: "what did Lumen say about…" wrappers are dropped before matching', async () => {
  const { topicOf } = await import('../src/services/brain.service.js');
  assert.equal(topicOf('What did Lumen say about my resume?'), 'my resume');
  assert.equal(topicOf('what did you tell me about JavaScript closures'), 'JavaScript closures');
  assert.equal(topicOf('Find my old chats about the Darjeeling trip'), 'the Darjeeling trip');
  assert.equal(topicOf('When did I ask about biryani?'), 'biryani');
  assert.equal(topicOf('resume tips'), 'resume tips');
  assert.equal(topicOf('আমার সিভি নিয়ে কী বলেছিল?'), 'আমার সিভি নিয়ে কী বলেছিল');
});
