import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { __setWebFetch } from '../src/services/webSearch.service.js';
import { cleanMode, seemsFrustrated } from '../src/services/modes.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); __setWebFetch(null); });

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `pg${++seq}@example.com`, password: 'correct horse 1' } })).body;
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const replies = (f) => f.calls.filter((c) => !backgroundKind(c));

function fake(answer = 'A reply.') {
  const f = fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse();
    if ((call.body.tools ?? []).some((x) => x.type === 'google_search')) return jsonResponse(429, { error: { message: 'You exceeded your current quota' } });
    if (/^This was a practice session/.test(textOf(call))) {
      return sseResponse(replyEvents('```json\n{"score": 7.5, "summary": "Good answers, a bit short.", "strengths": ["Clear intro"], "improve": ["Give an example", "Ask a question back"]}\n```'));
    }
    return sseResponse(replyEvents(typeof answer === 'function' ? answer(call) : answer));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const newChat = async (token, body = {}) => (await t.api('POST', '/api/chats', { token, body })).body.chat;
const say = (token, chat, content) => t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content } });

test('mode options are checked; frustration is spotted in English, Bengali and Hindi', () => {
  assert.deepEqual(cleanMode({ id: 'exam', options: { board: 'WBBSE', marks: '5' } }), { id: 'exam', options: { board: 'WBBSE', marks: 5 } });
  assert.equal(cleanMode({ id: 'none' }), null);
  assert.throws(() => cleanMode({ id: 'exam', options: { board: 'XYZ', marks: 5 } }), /board|Invalid/i);
  assert.throws(() => cleanMode({ id: 'wizard' }), /does not exist/);
  assert.throws(() => cleanMode({ id: 'roleplay', options: { scenario: 'custom' } }), /Describe the situation/);
  for (const s of ['this is STILL WRONG and USELESS', 'why is it not working???', 'kaj korche na', 'যন্ত্রটা কাজ করছে না', 'ye bilkul bekaar hai']) assert.equal(seemsFrustrated(s), true, s);
  for (const s of ['What is photosynthesis?', 'Thanks! That works.', 'I love NASA and ISRO']) assert.equal(seemsFrustrated(s), false, s);
});

test('exam mode shapes the answer by board and marks; the mode shows in the chat and "why"; never cached', async () => {
  const { token } = await signUp();
  const f = fake();
  const chat = await newChat(token);
  const bad = await t.api('PATCH', `/api/chats/${chat.id}`, { token, body: { mode: { id: 'exam', options: { board: 'CBSE', marks: 4 } } } });
  assert.equal(bad.body.error.code, 'bad_mode_options');
  const set = await t.api('PATCH', `/api/chats/${chat.id}`, { token, body: { mode: { id: 'exam', options: { board: 'CBSE', marks: 5 } } } });
  assert.deepEqual(set.body.chat.mode, { id: 'exam', options: { board: 'CBSE', marks: 5 } });
  const sent = await say(token, chat, 'Explain photosynthesis');
  assert.match(replies(f)[0].body.system_instruction, /EXAM PREP MODE for CBSE.*5-mark question: about 120-150 words/s);
  const why = (await t.api('GET', `/api/chats/${chat.id}/messages/${sent.body.reply.id}/why`, { token })).body.why;
  assert.ok(why.notes.includes('Mode: 📝 Exam prep'));
  // Same question again in a new exam chat: asked again, not served from the cache.
  const other = await newChat(token, { mode: { id: 'exam', options: { board: 'CBSE', marks: 5 } } });
  assert.equal(other.mode.id, 'exam');
  await say(token, other, 'Explain photosynthesis');
  assert.equal(replies(f).length, 2);
  // Back to a normal chat.
  assert.equal((await t.api('PATCH', `/api/chats/${chat.id}`, { token, body: { mode: null } })).body.chat.mode, null);
  const options = (await t.api('GET', '/api/ai/options', { token })).body;
  assert.ok(options.modes.some((m) => m.id === 'debate' && m.scored));
  assert.ok(options.boards.includes('WBBSE'));
});

test('devil\'s advocate, emoji level and a calmer answer when someone is fed up', async () => {
  const { token } = await signUp();
  const f = fake();
  await t.api('PATCH', '/api/me/settings', { token, body: { emojiLevel: 'none' } });
  const chat = await newChat(token);
  await t.api('PATCH', `/api/chats/${chat.id}`, { token, body: { devilsAdvocate: true } });
  const sent = await say(token, chat, 'This is useless, it is still not working!!!');
  const system = replies(f)[0].body.system_instruction;
  assert.match(system, /DEVIL'S ADVOCATE IS ON/);
  assert.match(system, /Do not use any emoji/);
  assert.match(system, /seems frustrated/);
  const why = (await t.api('GET', `/api/chats/${chat.id}/messages/${sent.body.reply.id}/why`, { token })).body.why;
  assert.ok(why.notes.includes('You seemed frustrated, so it kept this answer short and calm'));
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.chat.devilsAdvocate, true);
});

test('WhatsApp-forward check always searches (Wikipedia on the free key) and cites sources', async () => {
  const { token } = await signUp();
  fake('Verdict: ❌ False');
  __setWebFetch(async (url) => jsonResponse(200, url.includes('list=search')
    ? { query: { search: [{ pageid: 1, title: '5G' }] } }
    : { query: { pages: { 1: { pageid: 1, title: '5G', fullurl: 'https://en.wikipedia.org/wiki/5G', extract: '5G is a mobile network standard.' } } } }));
  const chat = await newChat(token, { mode: { id: 'forward_check' } });
  const sent = await say(token, chat, 'Forwarded: 5G towers spread viruses, share with everyone!');
  assert.equal(sent.body.reply.searchProvider, 'wikipedia');
  assert.equal(sent.body.reply.sources[0].url, 'https://en.wikipedia.org/wiki/5G');
});

test('End & score: practice modes only, after two turns; a new mode clears the score', async () => {
  const { token } = await signUp();
  fake('Tell me about yourself.');
  const chat = await newChat(token, { mode: { id: 'roleplay', options: { scenario: 'job_interview' } } });
  await say(token, chat, 'Hello, I am ready.');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/score`, { token })).body.error.code, 'too_short');
  await say(token, chat, 'I am a CS graduate from KIIT who loves backend work.');
  const scored = await t.api('POST', `/api/chats/${chat.id}/score`, { token });
  assert.equal(scored.status, 200);
  assert.equal(scored.body.modeResult.score, 7.5);
  assert.deepEqual(scored.body.modeResult.improve, ['Give an example', 'Ask a question back']);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}`, { token })).body.chat.modeResult.score, 7.5);
  const reset = await t.api('PATCH', `/api/chats/${chat.id}`, { token, body: { mode: { id: 'study' } } });
  assert.equal(reset.body.chat.modeResult, null);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/score`, { token })).body.error.code, 'not_scored');
});

test('persona duel: two personas answer the same question, each with its own voice', async () => {
  const { token } = await signUp();
  const f = fake((call) => (/Study Tutor/.test(call.body.system_instruction) ? 'Tutor answer' : 'Plain answer'));
  const mine = (await t.api('POST', '/api/personas', { token, body: { name: 'Grumpy Uncle', emoji: '👴', tone: 'formal', instructions: 'Answer like a grumpy uncle.' } })).body.persona;
  const duel = await t.api('POST', '/api/ai/duel', { token, body: { question: 'Should I learn Rust?', a: 'builtin:tutor', b: mine.id } });
  assert.equal(duel.status, 200);
  assert.deepEqual(duel.body.answers.map((x) => [x.persona.name, x.text]), [['Study Tutor', 'Tutor answer'], ['Grumpy Uncle', 'Plain answer']]);
  assert.match(replies(f)[1].body.system_instruction, /grumpy uncle/);
  assert.equal((await t.api('POST', '/api/ai/duel', { token, body: { question: 'Hi there', a: '', b: '' } })).body.error.code, 'same_persona');
  assert.equal((await t.api('POST', '/api/ai/duel', { token, body: { question: 'Hi there', a: '', b: 'builtin:nobody' } })).status, 404);
  const usage = (await t.api('GET', '/api/ai/usage', { token })).body;
  assert.equal(JSON.stringify(usage).includes('"used":2') || JSON.stringify(usage).includes('"messages":2'), true, JSON.stringify(usage));
});

test('shareable personas: a public link, copied into someone else\'s list, revocable', async () => {
  const asha = await signUp('Asha Das');
  const ravi = await signUp('Ravi');
  const p = (await t.api('POST', '/api/personas', { token: asha.token, body: { name: 'Physics Didi', emoji: '⚛️', instructions: 'Explain physics with Kolkata examples.' } })).body.persona;
  const { token: link } = (await t.api('POST', `/api/personas/${p.id}/share`, { token: asha.token })).body;
  assert.match(link, /^[\w-]{16}$/);
  // Same link when shared again.
  assert.equal((await t.api('POST', `/api/personas/${p.id}/share`, { token: asha.token })).body.token, link);
  const view = await t.api('GET', `/api/personas/shared/${link}`);
  assert.deepEqual([view.status, view.body.persona.name, view.body.persona.by], [200, 'Physics Didi', 'Asha']);
  assert.equal(view.body.persona.owner, undefined);
  await t.api('POST', '/api/personas', { token: ravi.token, body: { name: 'Physics Didi' } });
  const copy = await t.api('POST', `/api/personas/shared/${link}/copy`, { token: ravi.token });
  assert.deepEqual([copy.status, copy.body.persona.name], [201, 'Physics Didi 2']);
  assert.equal((await t.api('POST', `/api/personas/shared/${link}/copy`, { token: asha.token })).body.error.code, 'own_persona');
  assert.equal((await t.api('POST', `/api/personas/${p.id}/share`, { token: ravi.token })).status, 404);
  await t.api('DELETE', `/api/personas/${p.id}/share`, { token: asha.token });
  assert.equal((await t.api('GET', `/api/personas/shared/${link}`)).status, 404);
});
