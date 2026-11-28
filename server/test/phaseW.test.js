// Phase W: special modes — kids mode (parent PIN, locked settings, blocked rooms / community,
// kids filter, guardian switch), bedtime stories, simple mode for elders, exam-day mode.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, isEmbedCall, embeddingResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { runExamDay } from '../src/services/special.service.js';
import { ExamPlan, Job, KidsLock, Notification, Story, Usage, User } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const PASSWORD = 'correct horse 1';
const signUp = async (name = 'Asha Das') => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pw${++seq}@example.com`, password: PASSWORD } })).body;
  return { ...r, id: String((await User.findOne({ email: r.user.email }))._id) };
};
const lastText = (c) => c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
function ai(reply = () => 'Sure.') {
  const f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(lastText(c), c.body.system_instruction ?? '')));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const chatCalls = (f) => f.calls.filter((c) => !backgroundKind(c) && !isEmbedCall(c));
const messages = async (id) => (await Usage.findOne({ user: id }))?.messages ?? 0;
async function say(who, content) {
  const chat = (await t.api('POST', '/api/chats', { token: who.token, body: {} })).body.chat;
  return t.api('POST', `/api/chats/${chat.id}/messages`, { token: who.token, body: { content } });
}
const sp = (who, method, path, body) => t.api(method, `/api/special${path}`, { token: who.token, body });

test('kids mode: a PIN to start, the kids filter and voice, locked settings, blocked rooms and community; PIN or password to leave', async () => {
  const me = await signUp();
  const f = ai();
  assert.equal((await sp(me, 'POST', '/kids', {})).status, 400);
  const on = await sp(me, 'POST', '/kids', { pin: '2468' });
  assert.equal(on.status, 200);
  assert.equal(on.body.special.mode, 'kids');
  assert.equal(on.body.user.settings.special.mode, 'kids');
  assert.equal(on.body.special.pinSet, true);
  assert.ok(!JSON.stringify(on.body).includes('pinHash'));

  assert.equal((await say(me, 'Why is the sky blue?')).status < 300, true);
  const sys = chatCalls(f).at(-1).body.system_instruction;
  assert.match(sys, /CONTENT FILTER: KIDS/, 'the kids filter applies even though the setting says standard');
  assert.match(sys, /KIDS MODE: the person is a child/);

  const chat = (await t.api('POST', '/api/chats', { token: me.token, body: {} })).body.chat;
  for (const [method, path, body] of [
    ['PATCH', '/api/me/settings', { theme: 'dark' }], ['POST', `/api/chats/${chat.id}/room/invite`], ['GET', '/api/community/gallery'],
    ['POST', '/api/rooms/join/abc'], ['DELETE', '/api/me', { password: PASSWORD }], ['POST', '/api/security/guardian/invites', { role: 'parent' }],
  ]) {
    const r = await t.api(method, path, { token: me.token, body });
    assert.equal(r.body?.error?.code, 'kids_mode', `${method} ${path} is blocked`);
  }
  assert.equal((await sp(me, 'POST', '/elderly')).body.error.code, 'kids_mode');
  assert.equal((await sp(me, 'POST', '/stop')).body.error.code, 'kids_mode');

  for (let i = 0; i < 4; i++) assert.equal((await sp(me, 'POST', '/kids/exit', { pin: '0000' })).body.error.code, 'wrong_pin');
  const fifth = await sp(me, 'POST', '/kids/exit', { pin: '0000' });
  assert.match(fifth.body.error.message, /Locked for 15 minutes/);
  assert.equal((await sp(me, 'POST', '/kids/exit', { pin: '2468' })).body.error.code, 'pin_locked', 'even the right PIN waits');
  assert.equal((await sp(me, 'POST', '/kids/exit', { password: 'nope' })).body.error.code, 'wrong_password');
  const off = await sp(me, 'POST', '/kids/exit', { password: PASSWORD });
  assert.equal(off.body.special.mode, 'off');
  assert.equal((await t.api('PATCH', '/api/me/settings', { token: me.token, body: { theme: 'dark' } })).status, 200);

  await sp(me, 'POST', '/kids', { pin: '1357' });
  assert.equal((await sp(me, 'POST', '/kids/exit', { pin: '1357' })).body.special.mode, 'off');
});

test('a parent who manages the account switches kids mode; only they can switch it off', async () => {
  const parent = await signUp('Mita Das');
  const child = await signUp('Tutun Das');
  const code = (await t.api('POST', '/api/security/guardian/invites', { token: parent.token, body: { role: 'parent' } })).body.code;
  await t.api('POST', '/api/security/guardian/accept', { token: child.token, body: { code } });
  const r = await t.api('PATCH', `/api/security/guardian/managed/${child.id}`, { token: parent.token, body: { kidsMode: true } });
  assert.equal(r.body.account.kidsMode ?? r.body.kidsMode, true);
  const st = (await sp(child, 'GET', '')).body;
  assert.equal(st.mode, 'kids');
  assert.equal(st.kidsBy, 'guardian');
  assert.equal((await sp(child, 'POST', '/kids/exit', { password: PASSWORD })).body.error.code, 'guardian_kids_mode');
  assert.ok(await Notification.exists({ user: child.id, title: /Kids mode is on/ }));
  const list = (await t.api('GET', '/api/security/guardian/managed', { token: parent.token })).body.accounts;
  assert.equal(list[0].kidsMode, true);
  assert.equal(list[0].kidsModeBy, 'guardian');
  await t.api('PATCH', `/api/security/guardian/managed/${child.id}`, { token: parent.token, body: { kidsMode: false } });
  assert.equal((await sp(child, 'GET', '')).body.mode, 'off');
});

test('bedtime stories: kid-safe, in Bengali, saved, listed and deleted; one message each', async () => {
  const me = await signUp();
  const f = ai((text, sys) => (sys.startsWith('You write gentle bedtime stories') ? JSON.stringify({ title: 'চাঁদের দেশে টুটুন', story: 'এক যে ছিল ছোট্ট টুটুন।\n\nশুভ রাত্রি, টুটুন।' }) : 'Sure.'));
  const r = await sp(me, 'POST', '/stories', { about: 'a cat who visits the moon', name: 'Tutun', language: 'bn', minutes: 3 });
  assert.equal(r.status, 201);
  assert.equal(r.body.story.title, 'চাঁদের দেশে টুটুন');
  const prompt = lastText(chatCalls(f).at(-1));
  assert.match(prompt, /in Bengali/);
  assert.match(prompt, /About 350 words/);
  assert.match(prompt, /a child called Tutun/);
  assert.equal(await messages(me.id), 1);
  assert.equal((await sp(me, 'GET', '/stories')).body.stories.length, 1);
  assert.equal((await sp(me, 'DELETE', `/stories/${r.body.story.id}`)).status, 204);
  assert.equal(await Story.countDocuments({ user: me.id }), 0);
});

test('simple mode: short, step-by-step replies with a scam warning; on and off', async () => {
  const me = await signUp('Nirmala Sen');
  const f = ai();
  const on = (await sp(me, 'POST', '/elderly')).body;
  assert.equal(on.special.mode, 'elderly');
  const r = await say(me, 'Someone called saying my bank KYC will expire, they want the OTP');
  assert.ok(r.status < 300);
  const sys = chatCalls(f).at(-1).body.system_instruction;
  assert.match(sys, /SIMPLE MODE/);
  assert.match(sys, /never share an OTP or PIN/);
  assert.equal((await sp(me, 'POST', '/stop')).body.special.mode, 'off');
  await say(me, 'hello again');
  assert.doesNotMatch(chatCalls(f).at(-1).body.system_instruction, /SIMPLE MODE/);
});

test('exam day: plan with reminders, checklist, revision sheet, revision-style replies, paused during the exam, ends by itself', async () => {
  const me = await signUp('Riya Pal');
  const f = ai((text, sys) => (sys.startsWith('You make one-page last-minute revision sheets') ? '## Key points\n- Snell\'s law: n1 sin i = n2 sin r' : 'Sure.'));
  const now = Date.now();
  const at = (mins) => new Date(now + mins * 60_000).toISOString();
  assert.equal((await sp(me, 'POST', '/exam', { name: 'Physics', startsAt: at(-5) })).body.error.code, 'exam_in_past');
  assert.equal((await sp(me, 'POST', '/exam', { name: 'Physics', startsAt: at(8 * 24 * 60) })).body.error.code, 'exam_too_far');
  assert.equal((await sp(me, 'POST', '/exam', { name: 'Physics', startsAt: at(120), leaveAt: at(150) })).body.error.code, 'bad_leave_time');
  const r = await sp(me, 'POST', '/exam', { name: 'WBCHSE Physics', subject: 'Physics', startsAt: at(120), leaveAt: at(60), minutes: 180, topics: ['Optics', 'Current electricity'] });
  assert.equal(r.status, 201);
  assert.equal(r.body.special.mode, 'exam');
  assert.equal(r.body.special.exam.phase, 'before');
  assert.equal(r.body.special.exam.checklist.length, 7);
  const jobs = await Job.find({ uniqueKey: new RegExp(`^exam:${me.id}:`), status: 'pending' }).lean();
  assert.deepEqual(jobs.map((j) => j.payload.event).sort(), ['end', 'hour', 'leave']);

  assert.equal((await sp(me, 'PATCH', '/exam/checklist/0', { done: true })).body.exam.checklist[0].done, true);
  const sheet = (await sp(me, 'POST', '/exam/sheet')).body.exam.sheet;
  assert.match(sheet.text, /Snell/);
  assert.match(lastText(chatCalls(f).at(-1)), /Optics, Current electricity/);

  await say(me, 'What is total internal reflection?');
  assert.match(chatCalls(f).at(-1).body.system_instruction, /EXAM DAY: the person's exam "WBCHSE Physics"/);

  // The hour-before reminder counts what is left on the checklist.
  const plan = await ExamPlan.findOne({ user: me.id }).lean();
  await runExamDay({ userId: me.id, event: 'hour', at: plan.startsAt.toISOString() });
  assert.ok(await Notification.exists({ user: me.id, title: '📝 WBCHSE Physics in 1 hour', body: /6 thing\(s\) left/ }));

  // The exam starts: chatting pauses.
  await User.updateOne({ _id: me.id }, { $set: { 'settings.special.exam.at': new Date(now - 60_000) } });
  const paused = await say(me, 'quick, what is the formula?');
  assert.equal(paused.status, 423);
  assert.equal(paused.body.error.code, 'exam_in_progress');
  // It ends: the mode is off by itself and chat works again.
  await User.updateOne({ _id: me.id }, { $set: { 'settings.special.exam.endsAt': new Date(now - 1000) } });
  assert.equal((await sp(me, 'GET', '')).body.mode, 'off');
  assert.ok((await say(me, 'It went well!')).status < 300);
  await ExamPlan.updateOne({ user: me.id }, { $set: { endsAt: new Date(now - 1000) } });
  await runExamDay({ userId: me.id, event: 'end', at: plan.startsAt.toISOString() });
  assert.equal((await User.findById(me.id)).settings.special.mode, 'off');
  assert.ok(await Notification.exists({ user: me.id, title: '🎉 WBCHSE Physics is over' }));

  // Switching off cancels the reminders.
  await sp(me, 'POST', '/exam', { name: 'Maths', startsAt: at(300) });
  await sp(me, 'POST', '/stop');
  assert.equal(await Job.countDocuments({ uniqueKey: new RegExp(`^exam:${me.id}:`), status: 'pending' }), 0);
});

test('deleting the account removes the PIN, the exam plan and stories', async () => {
  const me = await signUp();
  ai((text, sys) => (sys.startsWith('You write gentle') ? JSON.stringify({ title: 'Moon', story: 'Good night.' }) : 'Sure.'));
  await sp(me, 'POST', '/stories', { about: 'the moon' });
  await sp(me, 'POST', '/exam', { name: 'History', startsAt: new Date(Date.now() + 3 * 3600_000).toISOString() });
  await KidsLock.create({ user: me.id, pinHash: 'x' });
  assert.equal((await t.api('DELETE', '/api/me', { token: me.token, body: { password: PASSWORD, mode: 'now' } })).status, 200);
  for (const M of [KidsLock, ExamPlan, Story]) assert.equal(await M.countDocuments({ user: me.id }), 0);
  assert.equal(await Job.countDocuments({ uniqueKey: new RegExp(`^exam:${me.id}:`), status: 'pending' }), 0);
});
