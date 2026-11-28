import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { Job, Message, Notification } from '../src/models/index.js';
import { mentionsAi, splitBill, STORY_POLL } from '../src/services/roomTools.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name) => (await t.api('POST', '/api/auth/register', { body: { name, email: `pj${++seq}@example.com`, password: 'correct horse 1' } })).body;
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const json = (o) => sseResponse(replyEvents(JSON.stringify(o)));

function fake() {
  const f = fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse();
    const p = textOf(call);
    if (/missed these \d+ messages/.test(p)) return sseResponse(replyEvents('- Trip moved to Saturday\n- **For you:** book the cab'));
    if (/^The group needs to decide|^Find the main open decision/.test(p)) {
      return json({ question: 'Where to eat', options: [{ text: 'Arsalan', pros: 'biryani', cons: 'crowded' }, { text: 'Peter Cat', pros: 'chelo kebab', cons: 'queue' }], note: 'Both are on Park Street.' });
    }
    if (/^Write today's recap/.test(p)) return sseResponse(replyEvents('- Decided on Arsalan\n- Ravi books the table'));
    if (/^Read this bill/.test(p)) return json({ items: [{ name: 'Biryani', amount: 600 }, { name: 'Kebab', amount: 400 }, { name: 'Bad', amount: 'x' }], tax: 100, discount: 0, total: 1100 });
    return sseResponse(replyEvents('Sure.'));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const replies = (f) => f.calls.filter((c) => !backgroundKind(c));

async function room() {
  const host = await signUp('Asha Das');
  const friend = await signUp('Ravi Sen');
  const chat = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: host.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: friend.token });
  return { host, friend, chat };
}
const say = (who, chat, content, extra = {}) => t.api('POST', `/api/chats/${chat.id}/messages`, { token: who.token, body: { content, ...extra } });
const settings = (who, chat, body) => t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: who.token, body });

test('@mentions and bill arithmetic', () => {
  assert.equal(mentionsAi('@Lumen when is the train?'), true);
  assert.equal(mentionsAi('hey @ai help'), true);
  assert.equal(mentionsAi('ask @mira', ['Mira']), true);
  assert.equal(mentionsAi('email me at a@lumenx.com'), false);
  assert.equal(mentionsAi('lumen is nice'), false);
  const s = splitBill({ items: [{ name: 'Biryani', amount: 600, people: ['Asha', 'Ravi'] }, { name: 'Kebab', amount: 400, people: ['Ravi'] }, { name: 'Water', amount: 100 }], tax: 110 }, ['Asha', 'Ravi', 'Mitu'], 'Asha');
  const by = Object.fromEntries(s.shares.map((x) => [x.person, x]));
  assert.equal(s.total, 1210);
  assert.equal(s.shares.reduce((n, x) => n + x.amount, 0), 1210, 'shares add up to the bill exactly');
  assert.equal(by.Ravi.amount, Math.round(((300 + 400 + 100 / 3) / 1100) * 1210));
  assert.equal(by.Asha.owes, 0);
  assert.equal(by.Mitu.owes, by.Mitu.amount);
});

test('host decides when the AI answers: @mention only, host only, paused, and a daily room limit', async () => {
  const { host, friend, chat } = await room();
  const f = fake();
  assert.equal((await settings(friend, chat, { aiMode: 'mention' })).status, 403);
  assert.equal((await settings(host, chat, { aiMode: 'mention' })).body.settings.aiMode, 'mention');
  let r = await say(friend, chat, 'anyone up for dinner?');
  assert.deepEqual([r.status, r.body.reply, r.body.skipped, r.body.message.content], [201, null, 'not_mentioned', 'anyone up for dinner?']);
  assert.equal(replies(f).length, 0);
  r = await say(friend, chat, '@lumen suggest a place on Park Street');
  assert.equal(r.body.reply.content, 'Sure.');
  // The AI saw who said what, including the message it did not answer.
  assert.match(textOf(replies(f)[0]), /Ravi Sen: @lumen suggest/);
  assert.match(JSON.stringify(replies(f)[0].body.input), /Ravi Sen: anyone up for dinner\?/);

  await settings(host, chat, { aiMode: 'host' });
  assert.equal((await say(friend, chat, 'what about rain?')).body.skipped, 'host_only');
  assert.ok((await say(host, chat, 'what about rain?')).body.reply);
  await settings(host, chat, { aiMode: 'paused' });
  assert.equal((await say(host, chat, 'hello?')).body.skipped, 'ai_paused');
  await settings(host, chat, { aiMode: 'always', aiLimit: 3 });
  assert.ok((await say(friend, chat, 'one more')).body.reply);
  assert.equal((await say(friend, chat, 'and another')).body.skipped, 'room_ai_limit');
  // Chat view and the room's info show the rules.
  const info = (await t.api('GET', `/api/chats/${chat.id}/room`, { token: friend.token })).body.room;
  assert.deepEqual([info.settings.aiMode, info.settings.aiLimit], ['always', 3]);
});

test('anonymous questions: only when the host allows; nobody (not even the AI) sees who asked', async () => {
  const { host, friend, chat } = await room();
  const f = fake();
  assert.equal((await say(friend, chat, 'is the exam hard?', { anonymous: true })).body.error.code, 'anonymous_off');
  await settings(host, chat, { allowAnonymous: true });
  const r = await say(friend, chat, 'is the exam hard?', { anonymous: true });
  assert.ok(r.body.reply);
  const asked = (await t.api('GET', `/api/chats/${chat.id}`, { token: host.token })).body.messages.find((m) => m.content === 'is the exam hard?');
  assert.deepEqual([asked.author, asked.anonymous], [null, true]);
  assert.match(textOf(replies(f)[0]), /^Anonymous: is the exam hard\?/);
  // Members are listed for the AI, but nothing ties this question to Ravi.
  assert.doesNotMatch(replies(f)[0].body.system_instruction, /latest message is from Ravi/);
  assert.match(replies(f)[0].body.system_instruction, /latest message is from Anonymous/);
  assert.doesNotMatch(textOf(replies(f)[0]), /Ravi Sen: is the exam/);
});

test('templates set the AI rules and starter to-dos; the shared list is live for everyone', async () => {
  const { host, friend, chat } = await room();
  const f = fake();
  const applied = await t.api('POST', `/api/chats/${chat.id}/room/template`, { token: host.token, body: { template: 'trip' } });
  assert.equal(applied.body.settings.aiMode, 'mention');
  assert.ok(applied.body.todos.some((x) => x.text === 'Fix the dates'));
  await say(friend, chat, '@ai cheapest way to Darjeeling?');
  assert.match(replies(f)[0].body.system_instruction, /Room instructions from the host: This is a group planning a trip/);
  let todos = (await t.api('POST', `/api/chats/${chat.id}/todos`, { token: friend.token, body: { text: 'Pack warm clothes' } })).body.todos;
  const mine = todos.find((x) => x.text === 'Pack warm clothes');
  assert.equal(mine.by, 'Ravi Sen');
  todos = (await t.api('PATCH', `/api/chats/${chat.id}/todos/${todos[0].id}`, { token: friend.token, body: { done: true } })).body.todos;
  assert.equal(todos.find((x) => x.done).doneBy, 'Ravi Sen');
  const hostsItem = todos.find((x) => x.by === 'Asha Das');
  assert.equal((await t.api('DELETE', `/api/chats/${chat.id}/todos/${hostsItem.id}`, { token: friend.token })).body.error.code, 'not_yours');
  assert.equal((await t.api('DELETE', `/api/chats/${chat.id}/todos/${mine.id}`, { token: friend.token })).status, 200);
  const stranger = await signUp('Mitu');
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/todos`, { token: stranger.token })).status, 404);
});

test('catch me up (private), decision helper with a poll, and the evening recap', async () => {
  const { host, friend, chat } = await room();
  const f = fake();
  await say(friend, chat, 'I am in');
  await say(host, chat, 'Trip moved to Saturday');
  await say(host, chat, 'Ravi Sen can you book the cab?');
  const cu = await t.api('POST', `/api/chats/${chat.id}/room/catch-up`, { token: friend.token });
  assert.equal(cu.body.count, 5, 'only what came after my last message: the reply to it, then two questions and their replies');
  assert.match(cu.body.summary, /For you/);
  assert.match(textOf(f.calls.at(-1)), /Asha Das: Trip moved to Saturday/);
  assert.doesNotMatch(textOf(f.calls.at(-1)), /I am in/);

  const d = await t.api('POST', `/api/chats/${chat.id}/room/decide`, { token: friend.token, body: { question: 'Where do we eat?' } });
  assert.equal(d.status, 201);
  const poll = await t.api('GET', `/api/chats/${chat.id}/messages/${d.body.messageId}/polls/0`, { token: host.token });
  assert.deepEqual(poll.body.poll.options.map((o) => o.text), ['Arsalan', 'Peter Cat']);
  const msg = await Message.findById(d.body.messageId).lean();
  assert.match(msg.content, /Let's decide: Where to eat/);

  await settings(host, chat, { recap: true });
  const job = await Job.findOne({ uniqueKey: `recap:${chat.id}`, status: 'pending' }).lean();
  assert.ok(job.runAt > new Date());
  const rc = await t.api('POST', `/api/chats/${chat.id}/room/recap`, { token: host.token });
  assert.equal(rc.status, 201);
  assert.match((await Message.findById(rc.body.messageId).lean()).content, /Today's recap/);
  assert.equal(await Notification.countDocuments({ kind: 'recap' }), 2);
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/room/recap`, { token: friend.token })).status, 403);
  await t.api('DELETE', `/api/chats/${chat.id}/room`, { token: host.token });
  assert.equal(await Job.countDocuments({ uniqueKey: `recap:${chat.id}`, status: 'pending' }), 0);
});

test('bill splitter: the AI reads the bill, the split is exact, posted to the room without an AI reply', async () => {
  const { host, friend, chat } = await room();
  const f = fake();
  const read = await t.api('POST', `/api/chats/${chat.id}/bill/read`, { token: friend.token, body: { text: 'Biryani 600\nKebab 400\nGST 100\nTotal 1100' } });
  assert.deepEqual(read.body.bill, { items: [{ name: 'Biryani', amount: 600 }, { name: 'Kebab', amount: 400 }], subtotal: 1000, tax: 100, discount: 0, total: 1100 });
  const before = replies(f).length;
  const split = await t.api('POST', `/api/chats/${chat.id}/bill/split`, { token: friend.token, body: {
    items: [{ name: 'Biryani', amount: 600, people: ['Asha Das', 'Ravi Sen'] }, { name: 'Kebab', amount: 400, people: ['Ravi Sen'] }],
    tax: 100, people: ['Asha Das', 'Ravi Sen'], paidBy: 'Ravi Sen', post: true,
  } });
  assert.deepEqual(split.body.split.shares.map((x) => [x.person, x.amount, x.owes]), [['Asha Das', 330, 330], ['Ravi Sen', 770, 0]]);
  const last = (await t.api('GET', `/api/chats/${chat.id}`, { token: host.token })).body.messages.at(-1);
  assert.match(last.content, /Bill split.*paid by Ravi Sen/s);
  assert.match(last.content, /\| Asha Das \| ₹330 \| owes Ravi Sen ₹330 \|/);
  assert.equal(replies(f).length, before, 'posting the split asks the AI nothing');
  assert.equal((await t.api('POST', `/api/chats/${chat.id}/bill/split`, { token: friend.token, body: { items: [{ name: 'x', amount: 1 }], people: ['A'], paidBy: 'B' } })).body.error.code, 'payer_not_listed');
});

test('story choices become a poll the room votes on', async () => {
  const { host, friend, chat } = await room();
  fakeGemini(() => null);
  __setGeminiFetch(fakeGemini((call) => (backgroundKind(call) ? extrasResponse() : sseResponse(replyEvents('The door creaked.\n\n```choices\n["Go in", "Run", "Shout"]\n```')))).fn, async () => {});
  const r = await say(host, chat, 'Start a story');
  const url = `/api/chats/${chat.id}/messages/${r.body.reply.id}/polls/${STORY_POLL}`;
  const poll = (await t.api('GET', url, { token: friend.token })).body.poll;
  assert.deepEqual([poll.question, poll.options.map((o) => o.text)], ['What happens next?', ['Go in', 'Run', 'Shout']]);
  await t.api('POST', `${url}/vote`, { token: friend.token, body: { option: 1 } });
  const after = (await t.api('POST', `${url}/vote`, { token: host.token, body: { option: 1 } })).body.poll;
  assert.equal(after.options[1].votes, 2);
});
