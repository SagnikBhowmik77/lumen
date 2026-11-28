import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { config } from '../src/config.js';
import { dayIn } from '../src/dates.js';
import { AbuseAlert, Conversation, Feedback, Job, JourneySession, Message, ModelUsage, Notification, Usage, User } from '../src/models/index.js';
import { __resetExperiments, variantIndex } from '../src/services/experiments.service.js';
import { cleanPath, scanAbuse, sendAnnouncement } from '../src/services/adminTools.service.js';
import { quotaForecast, retention } from '../src/services/insights.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); __resetExperiments(); });

let seq = 0;
const signUp = async (name = 'Asha') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `po${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, email: r.user.email, id: (await User.findOne({ email: r.user.email }))._id };
};
const admin = async () => {
  const a = await signUp('Admin');
  await User.updateOne({ _id: a.id }, { $set: { role: 'admin' } });
  return a;
};
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const DAY = 86_400_000;

test('every phase O admin route is for admins only', async () => {
  const me = await signUp();
  for (const [m, p] of [['GET', '/api/admin/insights/quota'], ['GET', '/api/admin/insights/retention'], ['POST', '/api/admin/insights/downvotes'], ['GET', '/api/admin/rooms/live'],
    ['GET', '/api/admin/experiments'], ['GET', '/api/admin/abuse'], ['POST', '/api/admin/abuse/scan'], ['GET', '/api/admin/journeys'], ['GET', '/api/admin/announcements'], ['GET', '/api/admin/playground']]) {
    assert.equal((await t.api(m, p, { token: me.token, body: m === 'POST' ? {} : undefined })).status, 403, p);
  }
});

test('👎 comments are grouped into themes by one AI request, cached, and nothing is lost', async () => {
  const a = await admin();
  const u = await signUp('Ravi');
  const chat = await Conversation.create({ owner: u.id, title: 'x' });
  const comments = ['Too long, I wanted a short answer', 'Way too long', 'Wrong year for the Battle of Plassey', 'The date was wrong', 'It answered in English, I wrote in Bengali'];
  for (const c of comments) {
    const m = await Message.create({ conversation: chat._id, role: 'assistant', content: 'r', status: 'complete' });
    await Feedback.create({ message: m._id, conversation: chat._id, user: u.id, rating: 'down', comment: c });
  }
  const f = fakeGemini(() => sseResponse(replyEvents('{"themes":[{"label":"Too long","comments":[5,4],"fix":"Answer briefly first"},{"label":"Wrong facts","comments":[3,2,99],"fix":"Check dates"}]}')));
  __setGeminiFetch(f.fn, async () => {});
  const r = (await t.api('POST', '/api/admin/insights/downvotes', { token: a.token, body: { days: 30 } })).body;
  assert.equal(r.total, 5);
  assert.deepEqual(r.themes.map((x) => [x.label, x.count]), [['Too long', 2], ['Wrong facts', 2], ['Other', 1]]);
  assert.equal(r.themes[2].examples[0], 'It answered in English, I wrote in Bengali');
  assert.deepEqual(r.themes[0].examples, ['Too long, I wanted a short answer', 'Way too long']);
  assert.match(textOf(f.calls[0]), /1\. It answered in English/);
  // The same comments again: no second AI request.
  await t.api('POST', '/api/admin/insights/downvotes', { token: a.token, body: {} });
  assert.equal(f.calls.length, 1);
});

test('quota forecast: today\'s pace against the count a model reached on a day it ran out', async () => {
  const model = config.ai.gemini.model;
  const now = new Date();
  const today = dayIn(now, 'America/Los_Angeles');
  const yesterday = dayIn(new Date(now - DAY), 'America/Los_Angeles');
  await ModelUsage.deleteMany({});
  await ModelUsage.create([{ day: yesterday, model, requests: 20, exhaustedAt: new Date(now - DAY / 2) }, { day: today, model, requests: 19 }]);
  const r = await quotaForecast(now);
  const m = r.models.find((x) => x.model === model);
  assert.deepEqual([m.role, m.usedToday, m.knownLimit, m.averagePerDay, m.exhausted], ['main', 19, 20, 20, false]);
  assert.ok(m.projectedToday >= 19);
  if (r.hoursLeft > 0.5) assert.ok(m.runsOutAt && new Date(m.runsOutAt) > now);
  assert.ok(new Date(r.resetsAt) > now);
});

test('retention: DAU/WAU/MAU and day-1 / day-7 return by sign-up day', async () => {
  await Usage.deleteMany({});
  const now = new Date();
  const day = (n) => dayIn(new Date(now - n * DAY), config.timeZone);
  const old = await User.create({ name: 'Old', email: `old${Date.now()}@example.com`, passwordHash: 'x', createdAt: new Date(now - 9 * DAY) });
  const also = await User.create({ name: 'Also', email: `also${Date.now()}@example.com`, passwordHash: 'x', createdAt: new Date(now - 9 * DAY) });
  // Old came back the next day and a week later; Also never came back.
  await Usage.create([{ user: old._id, day: day(8), messages: 2 }, { user: old._id, day: day(2), messages: 1 }, { user: old._id, day: day(0), messages: 1 }, { user: also._id, day: day(9), messages: 1 }]);
  const r = await retention(now);
  const cohort = r.cohorts.find((c) => c.day === day(9));
  assert.deepEqual([cohort.size >= 2, cohort.d1 >= 1, cohort.d7 >= 1, cohort.d1Ready, cohort.d7Ready], [true, true, true, true, true]);
  assert.ok(r.dau >= 1 && r.wau >= 1 && r.mau >= 2);
  assert.equal(r.dauPerDay.length, 14);
  assert.ok(r.day1.rate > 0 && r.day1.rate <= 1);
});

test('A/B test: stable variants, instruction in the prompt, no answer cache, results by 👍 rate', async () => {
  const a = await admin();
  const exp = (await t.api('POST', '/api/admin/experiments', { token: a.token, body: { name: 'Short first', variants: [{ label: 'Control' }, { label: 'Short', instruction: 'TESTVARIANT: start with a one-line answer.' }] } })).body.experiment;
  assert.deepEqual(exp.variants.map((v) => v.key), ['A', 'B']);
  assert.equal((await t.api('POST', '/api/admin/experiments', { token: a.token, body: { name: 'Another', variants: [{ label: 'x' }, { label: 'y' }] } })).body.error.code, 'test_running');

  // Find people in each variant.
  const people = [];
  while (!people.some((p) => p.v === 0) || !people.some((p) => p.v === 1)) {
    const p = await signUp(`P${seq}`);
    people.push({ ...p, v: variantIndex(exp.id, p.id, 2) });
  }
  const f = fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents('Answer.'))));
  __setGeminiFetch(f.fn, async () => {});
  for (const p of [people.find((x) => x.v === 0), people.find((x) => x.v === 1)]) {
    for (let i = 0; i < 2; i++) {
      const chat = (await t.api('POST', '/api/chats', { token: p.token, body: {} })).body.chat;
      const sent = (await t.api('POST', `/api/chats/${chat.id}/messages`, { token: p.token, body: { content: 'What is osmosis?' } })).body;
      await t.api('PUT', `/api/chats/${chat.id}/messages/${sent.reply.id}/feedback`, { token: p.token, body: { rating: p.v === 1 ? 'up' : (i ? 'up' : 'down') } });
    }
  }
  await flushBackground();
  const chatCalls = f.calls.filter((c) => !backgroundKind(c));
  // Same question twice per person, yet every reply went to the AI (caches are off during a test).
  assert.equal(chatCalls.length, 4);
  assert.equal(chatCalls.filter((c) => /TESTVARIANT/.test(c.body.system_instruction)).length, 2);
  assert.equal(await Message.countDocuments({ 'experiment.id': exp.id }), 4);
  const r = (await t.api('GET', `/api/admin/experiments/${exp.id}`, { token: a.token })).body;
  const [A, B] = r.variants;
  assert.deepEqual([A.replies, A.up, A.down, A.upRate, B.replies, B.up, B.upRate], [2, 1, 1, 0.5, 2, 2, 1]);
  assert.equal(r.verdict.state, 'collecting');
  assert.equal((await t.api('POST', `/api/admin/experiments/${exp.id}/stop`, { token: a.token })).body.experiment.status, 'stopped');
  assert.equal((await t.api('POST', `/api/admin/experiments/${exp.id}/stop`, { token: a.token })).status, 404);
});

test('abuse: repeated wrong passwords and message bursts raise one alert each and admins hear', async () => {
  const a = await admin();
  const victim = await signUp('Victim');
  for (let i = 0; i < config.abuse.loginFailures; i++) await t.api('POST', '/api/auth/login', { body: { email: victim.email, password: 'wrong password 1' } });
  const chat = await Conversation.create({ owner: victim.id, title: 'b' });
  await Message.insertMany(Array.from({ length: config.abuse.burstMessages }, () => ({ conversation: chat._id, role: 'user', author: victim.id, content: 'spam' })));
  const scan = (await t.api('POST', '/api/admin/abuse/scan', { token: a.token })).body;
  assert.ok(scan.created >= 2);
  const alerts = (await t.api('GET', '/api/admin/abuse', { token: a.token })).body.alerts.filter((x) => x.user?.id === String(victim.id));
  assert.deepEqual(alerts.map((x) => x.kind).sort(), ['login_failures', 'message_burst']);
  assert.match(alerts.find((x) => x.kind === 'login_failures').detail, /wrong passwords for po\d+@example\.com/);
  assert.ok(await Notification.exists({ user: a.id, kind: 'abuse' }));
  // The same hour: no duplicates.
  await scanAbuse();
  assert.equal(await AbuseAlert.countDocuments({ user: victim.id }), 2);
  const done = (await t.api('PATCH', `/api/admin/abuse/${alerts[0].id}`, { token: a.token, body: { status: 'resolved' } })).body.alert;
  assert.equal(done.status, 'resolved');
});

test('journey: labels and pages only, ids and tokens removed, off when the person says so', async () => {
  const a = await admin();
  const me = await signUp('Journey');
  const now = Date.now();
  const steps = [
    { t: now - 3000, type: 'page', name: '', path: '/join/abcdef123456?x=1' },
    { t: now - 2000, type: 'click', name: 'Settings', path: '/' },
    { t: now - 1000, type: 'click', name: 'Email me at asha@example.com 98765 43210', path: '/share/tok123' },
  ];
  assert.equal((await t.api('POST', '/api/me/journey', { token: me.token, body: { session: 'tab-aaaa1111', steps } })).status, 204);
  assert.equal((await t.api('POST', '/api/me/journey', { token: me.token, body: { session: 'x', steps } })).status, 400);
  const list = (await t.api('GET', `/api/admin/journeys?email=${me.email}`, { token: a.token })).body.journeys;
  assert.deepEqual([list.length, list[0].steps, list[0].user.name], [1, 3, 'Journey']);
  const j = (await t.api('GET', '/api/admin/journeys/tab-aaaa1111', { token: a.token })).body;
  assert.deepEqual(j.steps.map((s) => [s.type, s.name, s.path]), [['page', '', '/join/:token'], ['click', 'Settings', '/'], ['click', 'Email me at [email] # #', '/share/:token']]);
  assert.equal(cleanPath('/x/6b0624ae404864b9eb873a94/y'), '/x/:id/y');
  // Switched off: nothing is kept.
  await t.api('PATCH', '/api/me/settings', { token: me.token, body: { journeyLog: false } });
  await t.api('POST', '/api/me/journey', { token: me.token, body: { session: 'tab-bbbb2222', steps } });
  assert.equal(await JourneySession.countDocuments({ session: 'tab-bbbb2222' }), 0);
});

test('announcements: audience counts, send now to a segment, schedule and cancel', async () => {
  const a = await admin();
  const x = await signUp('Xena'); const y = await signUp('Yash');
  const size = (await t.api('GET', `/api/admin/announcements/audience?segment=emails&emails=${x.email},${y.email},nobody@example.com`, { token: a.token })).body.people;
  assert.equal(size, 2);
  const now = (await t.api('POST', '/api/admin/announcements', { token: a.token, body: { title: 'Exam week tips', body: 'New study mode!', url: '/learn', segment: 'emails', emails: [x.email] } })).body.announcement;
  assert.deepEqual([now.status, now.sentCount], ['sent', 1]);
  const n = await Notification.findOne({ user: x.id, kind: 'announcement' }).lean();
  assert.deepEqual([n.title, n.url], ['📣 Exam week tips', '/learn']);
  assert.equal(await Notification.countDocuments({ user: y.id, kind: 'announcement' }), 0);
  assert.equal((await t.api('POST', '/api/admin/announcements', { token: a.token, body: { title: 'Bad link', segment: 'all', url: 'https://evil.example.com' } })).status, 400);

  const later = (await t.api('POST', '/api/admin/announcements', { token: a.token, body: { title: 'Maintenance on Sunday', segment: 'admins', sendAt: new Date(Date.now() + 2 * DAY).toISOString() } })).body.announcement;
  assert.equal(later.status, 'scheduled');
  assert.ok(await Job.exists({ uniqueKey: `announce:${later.id}`, status: 'pending' }));
  assert.equal((await t.api('DELETE', `/api/admin/announcements/${later.id}`, { token: a.token })).body.announcement.status, 'cancelled');
  assert.ok(!(await Job.exists({ uniqueKey: `announce:${later.id}`, status: 'pending' })));
  // A cancelled one is never sent, even if its job still ran.
  assert.equal((await sendAnnouncement(later.id)).status, 'cancelled');
});

test('live room monitor: counts only, no titles or messages', async () => {
  const a = await admin();
  const host = await signUp('Hostname Person'); const guest = await signUp('Guest');
  const room = await Conversation.create({ owner: host.id, title: 'Secret plans', room: { enabled: true, members: [{ user: guest.id }], settings: { aiLimit: 20 } }, lastMessageAt: new Date() });
  await Message.create([{ conversation: room._id, role: 'user', author: guest.id, content: 'hello' }, { conversation: room._id, role: 'assistant', content: 'hi', status: 'complete' }]);
  const r = (await t.api('GET', '/api/admin/rooms/live', { token: a.token })).body.rooms.find((x) => x.id === String(room._id));
  assert.deepEqual([r.host, r.members, r.messagesLastHour, r.aiRepliesToday, r.aiLimit, r.online], ['Hostname', 2, 1, 1, 20, 0]);
  assert.ok(!JSON.stringify(r).includes('Secret') && !JSON.stringify(r).includes('hello'));
});

test('prompt playground: one or two system prompts on a chosen model; nothing saved', async () => {
  const a = await admin();
  const models = (await t.api('GET', '/api/admin/playground', { token: a.token })).body.models;
  assert.ok(models.includes(config.ai.gemini.fastModel));
  const f = fakeGemini((c) => sseResponse(replyEvents(/PIRATE/.test(c.body.system_instruction) ? 'Arr!' : 'Hello.')));
  __setGeminiFetch(f.fn, async () => {});
  const before = await Message.countDocuments({});
  const r = (await t.api('POST', '/api/admin/playground', { token: a.token, body: { system: 'Be plain.', systemB: 'PIRATE voice.', message: 'Greet me', model: config.ai.gemini.fastModel } })).body;
  assert.deepEqual(r.results.map((x) => x.text), ['Hello.', 'Arr!']);
  assert.ok(f.calls.every((c) => c.body.model === config.ai.gemini.fastModel));
  assert.equal(await Message.countDocuments({}), before);
  assert.equal((await t.api('POST', '/api/admin/playground', { token: a.token, body: { system: 'x', message: 'y', model: 'gpt-4' } })).body.error.code, 'unknown_model');
});

test('deleting an account removes its journey', async () => {
  const me = await signUp('Gone');
  await t.api('POST', '/api/me/journey', { token: me.token, body: { session: 'tab-gone0001', steps: [{ t: Date.now(), type: 'page', path: '/' }] } });
  assert.equal(await JourneySession.countDocuments({ user: me.id }), 1);
  await t.api('DELETE', '/api/me', { token: me.token, body: { password: 'correct horse 1', mode: 'now' } });
  assert.equal(await JourneySession.countDocuments({ user: me.id }), 0);
});
