import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { calendarLinks, cleanEvent } from '../src/services/extras.service.js';
import { Message } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `ex${++seq}@example.com`, password: 'correct horse 1' } })).body;
const newChat = async (token) => (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
const promptOf = (call) => call.body.input?.[0]?.content?.[0]?.text ?? '';
const use = (answer) => {
  const fake = fakeGemini((call) => (backgroundKind(call) ? extrasResponse() : sseResponse(replyEvents(typeof answer === 'function' ? answer(call) : answer))));
  __setGeminiFetch(fake.fn, async () => {});
  return { ...fake, mainCalls: () => fake.calls.filter((c) => !backgroundKind(c)) };
};

test('the same first question in a new chat is answered from the cache; follow-ups are not', async () => {
  const { token } = await signUp();
  const fake = use('Paris is the capital of France.');
  const a = await newChat(token);
  const first = await t.api('POST', `/api/chats/${a.id}/messages`, { token, body: { content: 'What is the capital of France?' } });
  assert.equal(first.status, 201);
  await flushBackground();
  const b = await newChat(token);
  const second = await t.api('POST', `/api/chats/${b.id}/messages`, { token, body: { content: 'what is the capital of france' } });
  assert.equal(second.body.reply.content, 'Paris is the capital of France.');
  assert.equal(fake.mainCalls().length, 1);
  assert.equal((await Message.findById(second.body.reply.id)).fromCache, true);
  // The chat still gets its title and chips.
  await flushBackground();
  assert.ok(fake.calls.filter(backgroundKind).length >= 2);

  // A follow-up depends on the conversation, so it always goes to the model.
  await t.api('POST', `/api/chats/${b.id}/messages`, { token, body: { content: 'What is the capital of France?' } });
  assert.equal(fake.mainCalls().length, 2);
  // Phase K: someone else asking the same first question gets the shared answer (no AI request)…
  const other = await signUp('Ravi');
  const shared = await t.api('POST', `/api/chats/${(await newChat(other.token)).id}/messages`, { token: other.token, body: { content: 'What is the capital of France?' } });
  assert.equal(shared.body.reply.content, 'Paris is the capital of France.');
  assert.equal(fake.mainCalls().length, 2);
  // …unless they switched sharing off: then they get their own answer.
  const third = await signUp('Mitu');
  await t.api('PATCH', '/api/me/settings', { token: third.token, body: { shareAnswers: false } });
  await t.api('POST', `/api/chats/${(await newChat(third.token)).id}/messages`, { token: third.token, body: { content: 'What is the capital of France?' } });
  assert.equal(fake.mainCalls().length, 3);
});

test('translate a reply: fast model, Markdown kept, cached; unknown languages and other people\'s chats refused', async () => {
  const { token } = await signUp();
  const fake = use((call) => (call.body.model === config.ai.gemini.fastModel && /^Translate the text below into/.test(promptOf(call))
    ? '**নমস্কার**, কেমন আছেন?' : '**Hello**, how are you?'));
  const chat = await newChat(token);
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'Say hello' } });
  const url = `/api/chats/${chat.id}/messages/${sent.body.reply.id}/translate`;

  const res = await t.api('POST', url, { token, body: { language: 'bn' } });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.translation, { language: 'bn', text: '**নমস্কার**, কেমন আছেন?' });
  const asked = fake.calls.find((c) => /^Translate the text below into Bengali/.test(promptOf(c)));
  assert.match(promptOf(asked), /\*\*Hello\*\*, how are you\?/);
  const callsBefore = fake.calls.length;
  assert.equal((await t.api('POST', url, { token, body: { language: 'bn' } })).body.translation.text, '**নমস্কার**, কেমন আছেন?');
  assert.equal(fake.calls.length, callsBefore);

  assert.equal((await t.api('POST', url, { token, body: { language: 'klingon' } })).body.error.code, 'unknown_language');
  assert.equal((await t.api('POST', url, { token, body: { language: 'auto' } })).status, 400);
  const stranger = await signUp('Ravi');
  assert.equal((await t.api('POST', url, { token: stranger.token, body: { language: 'bn' } })).status, 404);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/messages/0123456789abcdef01234567/translate`, { token, body: { language: 'bn' } })).status, 404);
});

test('calendar: a dated plan becomes a Google Calendar link and an .ics file; no plan gives null', async () => {
  const { token } = await signUp();
  let event = { title: 'Dinner with Riya', start: '2026-12-05T19:30:00+05:30', end: '2026-12-05T21:00:00+05:30', allDay: false, location: 'Park Street, Kolkata', details: 'Book a table' };
  use((call) => (/^Today is/.test(promptOf(call)) ? JSON.stringify({ event }) : 'Sure, dinner on 5 December at 7:30 PM on Park Street.'));
  const chat = await newChat(token);
  const sent = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'Plan dinner' } });
  const res = await t.api('POST', `/api/chats/${chat.id}/messages/${sent.body.reply.id}/calendar`, { token });
  assert.equal(res.status, 200);
  assert.equal(res.body.event.title, 'Dinner with Riya');
  const link = new URL(res.body.googleUrl);
  assert.equal(link.origin + link.pathname, 'https://calendar.google.com/calendar/render');
  assert.equal(link.searchParams.get('action'), 'TEMPLATE');
  assert.equal(link.searchParams.get('text'), 'Dinner with Riya');
  assert.equal(link.searchParams.get('dates'), '20261205T140000Z/20261205T153000Z');
  assert.equal(link.searchParams.get('location'), 'Park Street, Kolkata');
  assert.match(res.body.ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(res.body.ics, /DTSTART:20261205T140000Z\r\n/);
  assert.match(res.body.ics, /LOCATION:Park Street\\, Kolkata\r\n/);

  event = null;
  const q2 = await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'Thanks' } });
  const none = await t.api('POST', `/api/chats/${chat.id}/messages/${q2.body.reply.id}/calendar`, { token });
  assert.deepEqual(none.body, { event: null });
});

test('cleanEvent checks what the model returned; all-day events end the next day in links', () => {
  assert.equal(cleanEvent({}), null);
  assert.equal(cleanEvent({ event: null }), null);
  assert.equal(cleanEvent({ event: { title: 'X', start: 'next Tuesday' } }), null);
  assert.equal(cleanEvent({ event: { title: '  ', start: '2026-12-01' } }), null);
  const timed = cleanEvent({ event: { title: 'Call', start: '2026-12-01T10:00:00+05:30', end: '2026-12-01T09:00:00+05:30' } });
  assert.equal(timed.end, '2026-12-01T05:30:00.000Z'); // a bad end becomes one hour after the start
  const day = cleanEvent({ event: { title: 'Trip', start: '2026-12-24', end: '2026-12-26', allDay: true } });
  assert.deepEqual([day.allDay, day.start, day.end], [true, '2026-12-24', '2026-12-26']);
  const { googleUrl, ics } = calendarLinks(day);
  assert.equal(new URL(googleUrl).searchParams.get('dates'), '20261224/20261227');
  assert.match(ics, /DTEND;VALUE=DATE:20261227/);
});
