import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { cleanFactCheck, firstJson, scriptOf } from '../src/services/trust.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `pe${++seq}@example.com`, password: 'correct horse 1' } })).body;
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const ANSWER = 'The Howrah Bridge opened in 1943. It is about 705 metres long.';

// A fake Gemini: the chat reply, a fact checker, a transliterator and a parents' explainer.
function fake(check, answer = ANSWER) {
  return fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse();
    const p = textOf(call);
    if (/^Check the ANSWER/.test(p)) return sseResponse(replyEvents(typeof check === 'string' ? check : JSON.stringify(check)));
    if (/Roman \(English\) letters/.test(p)) return sseResponse(replyEvents('Howrah Bridge 1943-e khule chhilo.'));
    if (/in Bengali script/.test(p)) return sseResponse(replyEvents('হাওড়া ব্রিজ ১৯৪৩-এ খুলেছিল।'));
    if (/to my parents/.test(p)) return sseResponse(replyEvents('*হাওড়া ব্রিজ* ১৯৪৩ সালে খুলেছিল।'));
    return sseResponse(replyEvents(answer));
  });
}

async function chatWithReply(token, f, content = 'When did the Howrah Bridge open?') {
  __setGeminiFetch(f.fn, async () => {});
  const chat = (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content } });
  await flushBackground();
  return { chat, question: sent.body.message, reply: sent.body.reply };
}

test('fact check helpers: JSON in prose, flagged phrases must be in the reply', () => {
  assert.deepEqual(firstJson('Here you go: ```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(firstJson('no json'), null);
  const c = cleanFactCheck({ verdict: 'agree', confidence: 'high', summary: 'ok', flags: [{ quote: 'about 705 metres', reason: 'approx' }, { quote: 'not in the reply', reason: 'x' }] }, ANSWER);
  assert.deepEqual(c.flags.map((f) => f.quote), ['about 705 metres']);
  // "Disagree" without a named issue is only "unsure".
  assert.equal(cleanFactCheck({ verdict: 'disagree' }, ANSWER).verdict, 'unsure');
  assert.equal(cleanFactCheck({ verdict: 'maybe' }, ANSWER), null);
  assert.deepEqual([scriptOf('ami bhalo'), scriptOf('আমি ভালো'), scriptOf('मैं ठीक')], ['roman', 'bengali', 'devanagari']);
});

test('cross-model fact check: a different model checks, the badge is saved and reused', async () => {
  const { token } = await signUp();
  const f = fake({ verdict: 'disagree', confidence: 'medium', summary: 'The length is slightly off.', issues: [{ claim: '705 metres', correction: 'About 705 m including approaches; the main span is 457 m.' }], flags: [{ quote: 'about 705 metres', reason: 'depends on what is measured' }] });
  const { chat, reply } = await chatWithReply(token, f);
  const url = `/api/chats/${chat.id}/messages/${reply.id}/fact-check`;
  const res = await t.api('POST', url, { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.factCheck.verdict, 'disagree');
  assert.equal(res.body.factCheck.issues[0].claim, '705 metres');
  assert.equal(res.body.factCheck.flags.length, 1);
  // The checker was asked on a model other than the one that wrote the reply.
  const checkCall = f.calls.find((c) => /^Check the ANSWER/.test(textOf(c)));
  assert.notEqual(checkCall.body.model, reply.model ?? config.ai.gemini.model);
  assert.equal(res.body.factCheck.sameModel, false);
  // Asking again uses the saved check: no new AI request.
  const before = f.calls.length;
  assert.equal((await t.api('POST', url, { token })).body.cached, true);
  assert.equal(f.calls.length, before);
  // The badge travels with the chat.
  const full = await t.api('GET', `/api/chats/${chat.id}`, { token });
  const shown = full.body.messages.find((m) => m.id === reply.id);
  assert.deepEqual(shown.factCheck, { verdict: 'disagree', confidence: 'medium', issues: 1, flags: 1 });
  // Questions are not replies; unreadable checker answers are an honest error.
  const q = full.body.messages.find((m) => m.role === 'user');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/${q.id}/fact-check`, { token })).body.error.code, 'not_a_reply');
  const other = await chatWithReply(token, fake('I think it is fine.'), 'Another question');
  assert.equal((await t.api('POST', `/api/chats/${other.chat.id}/messages/${other.reply.id}/fact-check`, { token })).body.error.code, 'check_failed');
});

test('"Why did it say that?": persona, memories, language and notes; memories only for their owner', async () => {
  const owner = await signUp('Asha');
  await t.api('POST', '/api/memories', { token: owner.token, body: { text: 'I live in Siliguri' } });
  const { chat, reply } = await chatWithReply(owner.token, fake({ verdict: 'agree' }));
  const why = (await t.api('GET', `/api/chats/${chat.id}/messages/${reply.id}/why`, { token: owner.token })).body.why;
  assert.equal(why.recorded, true);
  assert.deepEqual(why.memories, ['I live in Siliguri']);
  assert.match(why.language, /matched your message/);
  assert.ok(why.model);
  assert.equal(why.factCheck, null);

  // Someone else in the room never sees the owner's memories.
  const friend = await signUp('Ravi');
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: owner.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: friend.token });
  const theirs = (await t.api('GET', `/api/chats/${chat.id}/messages/${reply.id}/why`, { token: friend.token })).body.why;
  assert.deepEqual([theirs.memories, theirs.memoriesHidden], [[], true]);
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/messages/${reply.id}/why`, { token: (await signUp('Stranger')).token })).status, 404);
});

test('script toggle and "explain to my parents": cached, checked input, switchable', async () => {
  const { token } = await signUp();
  // Plain English has no other script: refused with a pointer to Translate, no AI request.
  const english = await chatWithReply(token, fake({ verdict: 'agree' }));
  const refused = await t.api('POST', `/api/chats/${english.chat.id}/messages/${english.reply.id}/script`, { token, body: { to: 'devanagari' } });
  assert.deepEqual([refused.status, refused.body.error.code], [400, 'english_text']);
  // Banglish (Bengali in English letters) can be shown in Bengali script.
  const f = fake({ verdict: 'agree' }, 'Howrah Bridge 1943-e khule chhilo, ami jani eta khub sundor.');
  const { chat, reply } = await chatWithReply(token, f, 'Howrah Bridge kobe khulechhilo?');
  const base = `/api/chats/${chat.id}/messages/${reply.id}`;
  // Already in Roman letters: nothing to do, no AI request.
  const same = await t.api('POST', `${base}/script`, { token, body: { to: 'roman' } });
  assert.equal(same.body.unchanged, true);
  const bn = await t.api('POST', `${base}/script`, { token, body: { to: 'bengali' } });
  assert.equal(bn.status, 200, JSON.stringify(bn.body));
  assert.deepEqual([bn.body.script, bn.body.text], ['bengali', 'হাওড়া ব্রিজ ১৯৪৩-এ খুলেছিল।']);
  const n = f.calls.length;
  await t.api('POST', `${base}/script`, { token, body: { to: 'bengali' } });
  assert.equal(f.calls.length, n);
  assert.equal((await t.api('POST', `${base}/script`, { token, body: { to: 'klingon' } })).status, 400);

  const parents = await t.api('POST', `${base}/parents`, { token, body: { language: 'bn' } });
  assert.equal(parents.body.text, '*হাওড়া ব্রিজ* ১৯৪৩ সালে খুলেছিল।');
  assert.match(textOf(f.calls.at(-1)), /simple Bengali .*WhatsApp/s);
  assert.equal((await t.api('POST', `${base}/parents`, { token, body: { language: 'fr' } })).status, 400);

  // Voice settings: a voice per language, merged (setting one keeps the others).
  await t.api('PATCH', '/api/me/settings', { token, body: { voice: { voices: { bn: 'Google বাংলা' } } } });
  const me = await t.api('PATCH', '/api/me/settings', { token, body: { voice: { voices: { hi: 'Google हिन्दी' }, listenLang: 'bn-IN', rate: 1.25 } } });
  assert.deepEqual(me.body.user.settings.voice.voices, { en: '', bn: 'Google বাংলা', hi: 'Google हिन्दी' });
  assert.equal(me.body.user.settings.voice.listenLang, 'bn-IN');
});
