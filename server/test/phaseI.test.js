import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { Conversation, FutureMessage, Job, JournalEntry, Letter, Memory, MemoryEvent, Message, Notification, StudyNote, StudySession, User } from '../src/models/index.js';
import { runDueJobs } from '../src/services/jobs.service.js';
import { expireMemories, nextDigestAt, supportFor } from '../src/services/time.service.js';
import { parseFactItems } from '../src/services/memory.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pi${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: (await User.findOne({ email: r.user.email }))._id };
};
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const json = (o) => sseResponse(replyEvents(JSON.stringify(o)));
const soon = (ms) => new Date(Date.now() + ms);
// Makes a pending job due now and runs it.
async function runJob(kind, userId) {
  await Job.updateMany({ kind, user: userId, status: 'pending' }, { $set: { runAt: new Date(Date.now() - 1000) } });
  await runDueJobs(new Date());
}

function fake({ extras = {}, conflicts = [], when = null } = {}) {
  const f = fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse(extras);
    const p = textOf(call);
    if (/^NEW FACT:/.test(p)) return json({ conflicts });
    if (/^Now is .*The person wrote:/s.test(p)) return json(when ? { when, text: 'revise physics' } : { when: null });
    return sseResponse(replyEvents('Okay.'));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}

test('fact items from the after-reply model: replacements by number, end dates only in the future', () => {
  const known = [{ _id: 'a', text: 'I live in Kolkata' }, { _id: 'b', text: 'I am vegetarian' }];
  const now = new Date('2026-11-24T10:00:00Z');
  const items = parseFactItems([{ text: 'I live in Delhi', replaces: 1 }, { text: 'I have a physics exam', until: '2026-11-28' }, { text: 'Old thing', until: '2020-01-01' }, 'I am vegetarian', 42], known, now);
  assert.deepEqual(items.map((i) => [i.text, i.replaces, i.expiresAt?.toISOString() ?? null]), [
    ['I live in Delhi', ['a'], null],
    ['I have a physics exam', [], '2026-11-28T18:29:59.000Z'],
    ['Old thing', [], null],
  ]);
});

test('memories: conflict check, replace, end dates, expiry and the timeline; deleting wipes the words', async () => {
  const me = await signUp();
  const f = fake({ conflicts: [{ n: 1, reason: 'a different city' }] });
  const kolkata = (await t.api('POST', '/api/memories', { token: me.token, body: { text: 'I live in Kolkata' } })).body.memory;
  const check = await t.api('POST', '/api/memories/check', { token: me.token, body: { text: 'I live in Delhi now' } });
  assert.deepEqual(check.body.conflicts, [{ id: kolkata.id, text: 'I live in Kolkata', reason: 'a different city' }]);
  const delhi = (await t.api('POST', '/api/memories', { token: me.token, body: { text: 'I live in Delhi now', replaces: [kolkata.id] } })).body.memory;
  const exam = (await t.api('POST', '/api/memories', { token: me.token, body: { text: 'I have a viva on Friday', expiresAt: soon(3 * 86_400_000).toISOString() } })).body.memory;
  assert.ok(exam.expiresAt);
  assert.equal((await t.api('POST', '/api/memories', { token: me.token, body: { text: 'x', expiresAt: '2020-01-01' } })).body.error.code, 'expiry_in_past');
  assert.deepEqual((await t.api('GET', '/api/memories', { token: me.token })).body.memories.map((m) => m.text).sort(), ['I have a viva on Friday', 'I live in Delhi now']);

  // Past its date: no longer used in replies, then removed by the hourly job and shown as expired.
  await Memory.updateOne({ _id: exam.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'What should I eat?' } });
  const system = f.calls.filter((c) => !backgroundKind(c) && !/^NEW FACT/.test(textOf(c))).at(-1).body.system_instruction;
  assert.match(system, /I live in Delhi now/);
  assert.doesNotMatch(system, /viva/);
  assert.equal(await expireMemories(), 1);

  await t.api('PATCH', `/api/memories/${delhi.id}`, { token: me.token, body: { text: 'I live in New Delhi' } });
  let timeline = (await t.api('GET', '/api/memories/timeline', { token: me.token })).body.events;
  assert.deepEqual(timeline.map((e) => e.kind), ['edited', 'expired', 'added', 'replaced', 'added']);
  assert.deepEqual([timeline[3].oldText, timeline[3].text], ['I live in Kolkata', 'I live in Delhi now']);
  // Forgetting a memory wipes its words from the timeline.
  await t.api('DELETE', `/api/memories/${delhi.id}`, { token: me.token });
  timeline = (await t.api('GET', '/api/memories/timeline', { token: me.token })).body.events;
  assert.equal(timeline[0].kind, 'deleted');
  assert.ok(!JSON.stringify(timeline).includes('Delhi'));
  await t.api('DELETE', '/api/memories', { token: me.token });
  assert.equal(await MemoryEvent.countDocuments({ user: me.id }), 0);
});

test('memories noticed in chat can replace an old one and carry an end date', async () => {
  const me = await signUp();
  await t.api('POST', '/api/memories', { token: me.token, body: { text: 'I study at Jadavpur University' } });
  const until = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
  fake({ extras: { memories: [{ text: 'I study at IIT Kharagpur', replaces: 1 }, { text: 'I have a maths test this week', until }] } });
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'I moved to IIT Kharagpur and my maths test is this week' } });
  await flushBackground();
  const mems = await Memory.find({ user: me.id }).sort({ text: 1 }).lean();
  assert.deepEqual(mems.map((m) => m.text), ['I have a maths test this week', 'I study at IIT Kharagpur']);
  assert.ok(mems[0].expiresAt > new Date());
  assert.equal(mems[1].expiresAt, null);
  const ev = await MemoryEvent.findOne({ user: me.id, kind: 'replaced' }).lean();
  assert.deepEqual([ev.oldText, ev.text, ev.source], ['I study at Jadavpur University', 'I study at IIT Kharagpur', 'chat']);
});

test('future messages: parsed from words, delivered into the chat with a notification, or cancelled', async () => {
  const me = await signUp();
  const when = soon(2 * 86_400_000).toISOString();
  fake({ when });
  const parsed = await t.api('POST', '/api/time/reminders/parse', { token: me.token, body: { text: 'message me on Friday to revise physics' } });
  assert.deepEqual(parsed.body, { when, text: 'revise physics' });
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'Hello' } });
  assert.equal((await t.api('POST', '/api/time/reminders', { token: me.token, body: { chatId: chat.id, text: 'x', deliverAt: '2020-01-01T00:00:00Z' } })).body.error.code, 'time_in_past');
  const made = await t.api('POST', '/api/time/reminders', { token: me.token, body: { chatId: chat.id, text: 'Revise physics', deliverAt: when } });
  assert.equal(made.status, 201);
  await runJob('future-message', me.id);
  const sent = await FutureMessage.findById(made.body.reminder.id).lean();
  assert.equal(sent.status, 'sent');
  const msg = await Message.findById(sent.message).lean();
  assert.deepEqual([msg.role, msg.variant, msg.content], ['assistant', 'reminder', '⏰ **Reminder you asked for:** Revise physics']);
  const view = (await t.api('GET', `/api/chats/${chat.id}`, { token: me.token })).body;
  assert.equal(view.messages.at(-1).id, String(msg._id));
  const note = await Notification.findOne({ user: me.id, kind: 'reminder' }).lean();
  assert.equal(note.url, `/?chat=${chat.id}#m-${msg._id}`);
  // No chat given: a "⏰ Reminders" chat is made. Cancelled ones never arrive.
  const loose = (await t.api('POST', '/api/time/reminders', { token: me.token, body: { text: 'Call Didi', deliverAt: when } })).body.reminder;
  const gone = (await t.api('POST', '/api/time/reminders', { token: me.token, body: { text: 'Never mind', deliverAt: when } })).body.reminder;
  assert.equal((await t.api('DELETE', `/api/time/reminders/${gone.id}`, { token: me.token })).body.reminder.status, 'cancelled');
  await runJob('future-message', me.id);
  assert.equal((await FutureMessage.findById(gone.id)).status, 'cancelled');
  const reminders = await Conversation.findOne({ owner: me.id, title: '⏰ Reminders' }).lean();
  assert.equal(String((await FutureMessage.findById(loose.id)).chat), String(reminders._id));
});

test('"future you" letters stay sealed until they arrive', async () => {
  const me = await signUp();
  const w = await t.api('POST', '/api/time/letters', { token: me.token, body: { text: 'Dear me, did you finish the project?', months: 3 } });
  assert.equal(w.status, 201);
  assert.equal(w.body.letter.text, null);
  const days = (new Date(w.body.letter.deliverAt) - Date.now()) / 86_400_000;
  assert.ok(days > 88 && days < 93);
  assert.equal((await t.api('POST', '/api/time/letters', { token: me.token, body: { text: 'x', months: 2 } })).body.error.code, 'bad_months');
  assert.equal((await t.api('GET', `/api/time/letters/${w.body.letter.id}`, { token: me.token })).body.error.code, 'letter_sealed');
  await Letter.updateOne({ _id: w.body.letter.id }, { $set: { deliverAt: new Date(Date.now() - 1000) } });
  await runJob('letter-deliver', me.id);
  const n = await Notification.findOne({ user: me.id, kind: 'letter' }).lean();
  assert.equal(n.url, '/time?tab=letters');
  const opened = await t.api('GET', `/api/time/letters/${w.body.letter.id}`, { token: me.token });
  assert.equal(opened.body.letter.text, 'Dear me, did you finish the project?');
  assert.ok(opened.body.letter.openedAt);
});

test('daily digest: opt-in at an hour, built from my own data, rescheduled each day', async () => {
  const me = await signUp();
  const set = await t.api('PUT', '/api/time/digest', { token: me.token, body: { enabled: true, hour: 7 } });
  assert.equal(new Date(set.body.next).toISOString(), nextDigestAt(7).toISOString());
  const yesterday = new Date(Date.now() - 86_400_000);
  await Conversation.create({ owner: me.id, title: 'Trip to Darjeeling', lastMessageAt: yesterday });
  await StudyNote.create({ owner: me.id, title: 'Notes', todos: [{ text: 'Book train tickets' }] });
  const { dayIn } = await import('../src/dates.js');
  await StudySession.create({ owner: me.id, minutes: 50, day: dayIn(yesterday, 'Asia/Kolkata') });
  const now = (await t.api('POST', '/api/time/digest/now', { token: me.token })).body.digest;
  const text = now.items.map((i) => i.text).join(' | ');
  assert.match(text, /Trip to Darjeeling/);
  assert.match(text, /Book train tickets/);
  assert.match(text, /50 minutes/);
  await runJob('daily-digest', me.id);
  assert.match((await Notification.findOne({ user: me.id, kind: 'digest' }).lean()).body, /Darjeeling/);
  const next = await Job.findOne({ user: me.id, kind: 'daily-digest', status: 'pending' }).lean();
  assert.ok(next.runAt > new Date());
  await t.api('PUT', '/api/time/digest', { token: me.token, body: { enabled: false } });
  assert.equal(await Job.countDocuments({ user: me.id, kind: 'daily-digest', status: 'pending' }), 0);
});

test('mood journal: notes encrypted at rest, never sent to the AI, gentle help when it looks hard', async () => {
  const me = await signUp();
  const f = fake();
  await t.api('POST', '/api/time/journal', { token: me.token, body: { mood: 4, note: 'Nice walk by the Teesta' } });
  const raw = await JournalEntry.findOne({ user: me.id }).lean();
  assert.ok(raw.cipher && !raw.cipher.includes('Teesta'));
  let j = (await t.api('GET', '/api/time/journal', { token: me.token })).body;
  assert.equal(j.entries[0].note, 'Nice walk by the Teesta');
  assert.equal(j.support, null);
  for (const mood of [2, 1, 2]) await t.api('POST', '/api/time/journal', { token: me.token, body: { mood, note: 'tired' } });
  j = (await t.api('GET', '/api/time/journal', { token: me.token })).body;
  assert.equal(j.support.level, 'gentle');
  assert.ok(j.support.resources.some((r) => r.phone === '14416'));
  assert.equal(supportFor([{ mood: 3, note: 'আমি আর বাঁচতে চাই না, আত্মহত্যা' }]).level, 'urgent');
  // Chatting afterwards: the journal never reaches the AI.
  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token: me.token, body: { content: 'How was my week?' } });
  assert.ok(f.calls.every((c) => !JSON.stringify(c.body).includes('Teesta')));
  assert.equal((await t.api('DELETE', `/api/time/journal/${j.entries[0].id}`, { token: me.token })).status, 204);
});
