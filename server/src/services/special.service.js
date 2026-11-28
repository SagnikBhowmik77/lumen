// Phase W: special modes for the whole account (one at a time; User.settings.special.mode).
//   Kids mode: replies always use the kids content filter and a child-friendly voice; settings are
//     locked; group rooms, community, developer tools, automations and account changes are blocked;
//     leaving needs the parent PIN (or the account password). A parent / teacher who manages the
//     account can switch it on and off for the child (then only they can switch it off).
//     Bedtime stories: calm, kid-safe stories, saved and read aloud.
//   Simple mode (for elders): big text, big buttons, replies read aloud, simpler screens (the app
//     does that); replies use short sentences and numbered steps, and warn about OTP / KYC scams.
//   Exam day: a countdown to the exam, a checklist, a one-page revision sheet, reminders (an hour
//     before, time to leave) and short revision-style replies. While the exam is on, chatting is
//     paused; the mode ends by itself when the exam is over.
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { ExamPlan, KidsLock, Story, User } from '../models/index.js';
import { firstJson } from './trust.service.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { notify } from './notification.service.js';
import { cancelJobs, scheduleJob } from './jobs.service.js';
import './jobKinds.js';

const MIN = 60_000;
const LANG = { en: 'English', bn: 'Bengali (বাংলা)', hi: 'Hindi (हिन्दी)' };
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const when = (d) => new Intl.DateTimeFormat('en-IN', { timeZone: config.timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(d);
const timeOf = (d) => new Intl.DateTimeFormat('en-IN', { timeZone: config.timeZone, hour: 'numeric', minute: '2-digit' }).format(d);

async function ask(user, { system, text, fast = true, maxOutputTokens = 3000 }) {
  const { day } = await reserveMessage(user);
  try {
    const r = await getProvider().streamChat({ user, fast, maxOutputTokens, system, turns: [{ role: 'user', text }] });
    await recordReply(user, day, r.usage ?? {});
    return r.text;
  } catch (err) {
    await releaseMessage(user, day, { failed: true });
    throw err;
  }
}

// ---------------------------------------------------------------------------------------------
// Which mode is on (an exam-day mode whose exam is over counts as off)

export function specialOf(user, now = new Date()) {
  const s = user?.settings?.special;
  const mode = s?.mode ?? 'off';
  if (mode === 'exam' && (!s.exam?.endsAt || new Date(s.exam.endsAt) <= now)) return 'off';
  return ['kids', 'elderly', 'exam'].includes(mode) ? mode : 'off';
}

const KIDS_RULE = 'KIDS MODE: the person is a child. Use very simple words and short sentences, a cheerful, kind tone and one or two emoji. '
  + 'Make learning fun: end with a tiny question or a fun fact. For homework sums and questions, do not give the final answer at first, even if asked: '
  + 'give one small hint or a similar easier example and ask them to try; only after they have tried, show the answer and how to get it.';
const SIMPLE_RULE = 'SIMPLE MODE: the person wants clear, simple help (often an older person, sometimes new to phones). Use short sentences and plain words; '
  + 'explain any English or technical word. For phone or app tasks give numbered steps, one action per step, naming the exact button or icon. '
  + 'No tables, code or long lists. Be warm and patient, and offer to explain again. '
  + 'If the message mentions an OTP, PIN, KYC update, a prize or lottery, a parcel fee, someone calling from a "bank", "police" or "electricity office", '
  + 'or anyone asking for money urgently, first warn clearly that it may be a scam: never share an OTP or PIN, and call the bank on the number printed on the card.';

// The extra instruction (and the "why" note, and the cache key part) for replies.
export function specialRule(user, now = new Date()) {
  const mode = specialOf(user, now);
  if (mode === 'kids') return { rule: KIDS_RULE, note: 'Kids mode', key: 'kids' };
  if (mode === 'elderly') return { rule: SIMPLE_RULE, note: 'Simple mode', key: 'elderly' };
  if (mode === 'exam') {
    const e = user.settings.special.exam;
    return {
      rule: `EXAM DAY: the person's exam "${e.name}" is at ${when(new Date(e.at))} (India time). Help with last-minute revision only: crisp key points, `
        + 'formulas, mnemonics and common mistakes; no long explanations and no new big topics (say what to focus on instead). If they seem anxious, '
        + 'give one short calming tip (slow breathing) and encourage them. Remind them about sleep, food, water and the admit card when it fits.',
      note: `Exam-day mode (${e.name})`,
      key: `exam:${new Date(e.at).getTime()}`,
    };
  }
  return null;
}

// While the exam itself is on, chatting is paused (it opens again when the exam ends).
export function assertCanChat(user, now = new Date()) {
  if (specialOf(user, now) !== 'exam') return;
  const e = user.settings.special.exam;
  if (new Date(e.at) <= now) {
    throw new HttpError(423, 'exam_in_progress', `Your exam "${e.name}" is on now. All the best! Chat opens again at ${timeOf(new Date(e.endsAt))}.`);
  }
}

// Kids mode: what a child cannot do (checked for every signed-in request).
const KIDS_BLOCKED = [
  [null, /^\/api\/(community|developer|bridges|automations|agent|mcp|integrations|admin)(\/|$|\?)/],
  ['POST', /^\/api\/rooms\/join\//],
  ['POST', /^\/api\/chats\/[^/]+\/room\/invite/],
  ['PATCH', /^\/api\/me\/settings/],
  ['PATCH', /^\/api\/me(\?|$)/],
  ['DELETE', /^\/api\/me(\?|$)/],
  [null, /^\/api\/me\/ai-key/],
  // Phase X: widgets, payments, publishing personas, setting up schools and classes.
  [null, /^\/api\/(widgets|billing)(\/|$|\?)/],
  ['POST', /^\/api\/creators\/personas\/[^/]+\/publish/],
  ['POST', /^\/api\/school\/(institutions|classes(\?|$))/],
  ['POST', /^\/api\/security\//], ['PATCH', /^\/api\/security\//], ['DELETE', /^\/api\/security\//],
];
export function assertKidsAllowed(user, method, url) {
  if (specialOf(user) !== 'kids') return;
  if (KIDS_BLOCKED.some(([m, re]) => (!m || m === method) && re.test(url))) {
    throw new HttpError(403, 'kids_mode', 'That is switched off in kids mode. Ask a grown-up to leave kids mode first.');
  }
}

// ---------------------------------------------------------------------------------------------
// Status, start and stop

async function setMode(userId, special) {
  return User.findByIdAndUpdate(userId, { $set: { 'settings.special': special } }, { returnDocument: 'after' });
}
const OFF = { mode: 'off', since: null, kidsBy: null, exam: null };

function examView(p, now = new Date()) {
  if (!p) return null;
  const phase = now < p.startsAt ? 'before' : now < p.endsAt ? 'during' : 'after';
  return {
    name: p.name, subject: p.subject, startsAt: p.startsAt, endsAt: p.endsAt, leaveAt: p.leaveAt, topics: p.topics, language: p.language,
    checklist: p.checklist.map((c) => ({ text: c.text, done: c.done })), sheet: p.sheet?.text ? { text: p.sheet.text, madeAt: p.sheet.madeAt } : null, phase,
  };
}

export async function status(user, now = new Date()) {
  const mode = specialOf(user, now);
  const s = user.settings?.special ?? {};
  const lock = await KidsLock.findOne({ user: user._id }, { lockedUntil: 1 }).lean();
  return {
    mode, since: mode === 'off' ? null : s.since ?? null, kidsBy: mode === 'kids' ? s.kidsBy ?? 'self' : null,
    pinSet: Boolean(lock), lockedUntil: lock?.lockedUntil && lock.lockedUntil > now ? lock.lockedUntil : null,
    exam: examView(await ExamPlan.findOne({ user: user._id }).lean(), now),
    managed: Boolean(user.guardian),
  };
}

const PIN = /^\d{4,6}$/;
export async function startKids(user, { pin }) {
  if (specialOf(user) === 'kids') throw new HttpError(409, 'already_on', 'Kids mode is already on');
  if (!PIN.test(String(pin ?? ''))) throw new HttpError(400, 'pin_needed', 'Choose a 4 to 6 digit PIN that the child does not know');
  await KidsLock.findOneAndUpdate({ user: user._id }, { $set: { pinHash: await bcrypt.hash(String(pin), config.bcryptRounds), tries: 0, lockedUntil: null } }, { upsert: true });
  await stopExamJobs(user._id);
  return setMode(user._id, { mode: 'kids', since: new Date(), kidsBy: 'self', exam: null });
}

// Leave kids mode with the parent PIN, or with the account password (for a forgotten PIN).
export async function exitKids(user, { pin, password }, now = new Date()) {
  if (specialOf(user) !== 'kids') throw new HttpError(409, 'not_on', 'Kids mode is not on');
  if (user.settings.special.kidsBy === 'guardian') throw new HttpError(403, 'guardian_kids_mode', 'Your parent or teacher switched on kids mode. Only they can switch it off.');
  if (password) {
    const withHash = await User.findById(user._id).select('+passwordHash');
    if (!user.passwordSet || !(await bcrypt.compare(String(password), withHash.passwordHash))) throw new HttpError(400, 'wrong_password', 'That password is not right');
  } else {
    const lock = await KidsLock.findOne({ user: user._id }).select('+pinHash');
    if (!lock) throw new HttpError(400, 'no_pin', 'Use the account password to leave kids mode');
    if (lock.lockedUntil && lock.lockedUntil > now) {
      throw new HttpError(429, 'pin_locked', `Too many wrong PINs. Try again after ${timeOf(lock.lockedUntil)}, or use the account password.`);
    }
    if (!(await bcrypt.compare(String(pin ?? ''), lock.pinHash))) {
      const tries = lock.tries + 1;
      const locked = tries >= 5;
      await KidsLock.updateOne({ _id: lock._id }, { $set: { tries: locked ? 0 : tries, lockedUntil: locked ? new Date(now.getTime() + 15 * MIN) : null } });
      throw new HttpError(400, 'wrong_pin', locked ? 'Wrong PIN. Locked for 15 minutes (the account password still works).' : `Wrong PIN. ${5 - tries} tries left.`);
    }
    await KidsLock.updateOne({ _id: lock._id }, { $set: { tries: 0, lockedUntil: null } });
  }
  return setMode(user._id, OFF);
}

export async function startElderly(user) {
  if (specialOf(user) === 'kids') throw new HttpError(403, 'kids_mode', 'Leave kids mode first');
  await stopExamJobs(user._id);
  return setMode(user._id, { mode: 'elderly', since: new Date(), kidsBy: null, exam: null });
}

// Switch off simple or exam-day mode (kids mode needs exitKids).
export async function stop(user) {
  const mode = specialOf(user);
  if (mode === 'kids') throw new HttpError(403, 'kids_mode', 'Leaving kids mode needs the parent PIN');
  await stopExamJobs(user._id);
  return setMode(user._id, OFF);
}

// A parent / teacher switching kids mode for an account they manage.
export async function setKidsByGuardian(childId, on) {
  const child = await User.findById(childId);
  if (on) {
    if (specialOf(child) === 'kids') return child;
    await stopExamJobs(child._id);
    await notify(child._id, { kind: 'guardian', title: '🧸 Kids mode is on', body: 'Your parent or teacher switched on kids mode.', url: '/' });
    return setMode(child._id, { mode: 'kids', since: new Date(), kidsBy: 'guardian', exam: null });
  }
  if (specialOf(child) !== 'kids') return child;
  return setMode(child._id, OFF);
}

// ---------------------------------------------------------------------------------------------
// Exam day

const CHECKLIST = {
  en: ['Admit card / hall ticket', 'Photo ID', 'Two blue or black pens, pencil, eraser, sharpener', 'Geometry box or calculator (if allowed)', 'Water bottle', 'A simple watch (no smartwatch)', 'Know the exam centre address and leave early'],
  bn: ['অ্যাডমিট কার্ড', 'ছবিসহ পরিচয়পত্র', 'দুটো নীল বা কালো কলম, পেন্সিল, রাবার, কাটার', 'জ্যামিতি বাক্স বা ক্যালকুলেটর (অনুমতি থাকলে)', 'জলের বোতল', 'সাধারণ ঘড়ি (স্মার্টওয়াচ নয়)', 'পরীক্ষাকেন্দ্রের ঠিকানা জেনে তাড়াতাড়ি বেরোনো'],
  hi: ['एडमिट कार्ड', 'फ़ोटो पहचान पत्र', 'दो नीले या काले पेन, पेंसिल, रबर, शार्पनर', 'ज्योमेट्री बॉक्स या कैलकुलेटर (अनुमति हो तो)', 'पानी की बोतल', 'साधारण घड़ी (स्मार्टवॉच नहीं)', 'परीक्षा केंद्र का पता जानकर जल्दी निकलना'],
};

async function stopExamJobs(userId) {
  await cancelJobs({ uniqueKey: { $in: ['hour', 'leave', 'end'].map((e) => `exam:${userId}:${e}`) } });
}

export async function planExam(user, { name, subject = '', startsAt, minutes = 180, leaveAt = null, topics = [], language = 'en' }, now = new Date()) {
  if (specialOf(user, now) === 'kids') throw new HttpError(403, 'kids_mode', 'Leave kids mode first');
  const start = new Date(startsAt);
  if (!(start > now)) throw new HttpError(400, 'exam_in_past', 'Pick a start time that has not passed yet');
  if (start - now > 7 * 24 * 60 * MIN) throw new HttpError(400, 'exam_too_far', 'Exam-day mode is for the next 7 days. Set it closer to the exam.');
  const leave = leaveAt ? new Date(leaveAt) : null;
  if (leave && !(leave > now && leave < start)) throw new HttpError(400, 'bad_leave_time', 'The time to leave must be before the exam starts');
  const end = new Date(start.getTime() + minutes * MIN);
  const plan = await ExamPlan.findOneAndUpdate({ user: user._id }, {
    $set: {
      name: clip(name, 100), subject: clip(subject, 100), startsAt: start, endsAt: end, leaveAt: leave, language,
      topics: topics.map((t) => clip(t, 120)).filter(Boolean).slice(0, 20), checklist: CHECKLIST[language].map((text) => ({ text, done: false })), sheet: { text: '', madeAt: null },
    },
  }, { upsert: true, returnDocument: 'after' }).lean();
  await stopExamJobs(user._id);
  const jobs = [['hour', new Date(start.getTime() - 60 * MIN)], ['leave', leave], ['end', end]];
  for (const [event, at] of jobs) {
    if (at && at > now) await scheduleJob('exam-day', at, { userId: String(user._id), event, at: start.toISOString() }, { user: user._id, uniqueKey: `exam:${user._id}:${event}` });
  }
  const updated = await setMode(user._id, { mode: 'exam', since: now, kidsBy: null, exam: { name: plan.name, at: start, endsAt: end } });
  return { user: updated, exam: examView(plan, now) };
}

export async function tickChecklist(user, index, done) {
  const plan = await ExamPlan.findOne({ user: user._id });
  if (!plan) throw new HttpError(404, 'no_exam', 'Set up exam-day mode first');
  if (!plan.checklist[index]) throw new HttpError(404, 'no_item', 'That item does not exist');
  plan.checklist[index].done = done;
  await plan.save();
  return examView(plan.toObject());
}

export async function revisionSheet(user) {
  const plan = await ExamPlan.findOne({ user: user._id });
  if (!plan) throw new HttpError(404, 'no_exam', 'Set up exam-day mode first');
  const text = await ask(user, {
    fast: false, maxOutputTokens: 4000,
    system: 'You make one-page last-minute revision sheets for students in India. Accurate and compact. Markdown only.',
    text: `Make a one-page revision sheet for the exam "${plan.name}"${plan.subject ? ` (${plan.subject})` : ''}${plan.topics.length ? `, topics: ${plan.topics.join(', ')}` : ''}, in ${LANG[plan.language]}.
Sections: "Key points" (short bullets), "Formulas / dates / definitions" (only if they apply), "Common mistakes" (3-5), "Quick self-check" (3 short questions with answers in brackets). Under about 450 words. Only well-established facts; if a topic is too broad, cover what is most often asked.`,
  });
  plan.sheet = { text: clip(text, 7000), madeAt: new Date() };
  await plan.save();
  return examView(plan.toObject());
}

export async function runExamDay({ userId, event, at }) {
  const user = await User.findById(userId);
  const plan = await ExamPlan.findOne({ user: userId }).lean();
  if (!user || !plan || plan.startsAt.toISOString() !== at) return; // the plan changed since
  if (event === 'hour') {
    const left = plan.checklist.filter((c) => !c.done).length;
    await notify(userId, { kind: 'exam', title: `📝 ${plan.name} in 1 hour`, body: left ? `${left} thing(s) left on your checklist. Breathe slowly, you are ready.` : 'Checklist done. Breathe slowly, you are ready.', url: '/modes?tab=exam' });
  } else if (event === 'leave') {
    await notify(userId, { kind: 'exam', title: `🚶 Time to leave for ${plan.name}`, body: `It starts at ${timeOf(plan.startsAt)}. Admit card, ID, pens, water.`, url: '/modes?tab=exam' });
  } else if (event === 'end') {
    if (specialOf(user, new Date(plan.endsAt.getTime() + 1000)) === 'off' && user.settings?.special?.mode === 'exam') await setMode(userId, OFF);
    await notify(userId, { kind: 'exam', title: `🎉 ${plan.name} is over`, body: 'Well done for getting through it. Lumen is back whenever you need it.', url: '/' });
  }
}

// ---------------------------------------------------------------------------------------------
// Bedtime stories (always kid-safe, whichever mode is on)

export async function bedtimeStory(user, { about, name = '', language = 'en', minutes = 5 }) {
  const words = { 3: 350, 5: 600, 8: 950 }[minutes] ?? 600;
  const raw = firstJson(await ask(user, {
    fast: false, maxOutputTokens: 5000,
    system: 'You write gentle bedtime stories for young children (3-10). Always safe: nothing scary, violent or sad without a warm ending. Reply with one JSON object only.',
    text: `Write a calm bedtime story in ${LANG[language]} about ${clip(about, 200)}${name ? `, with a child called ${clip(name, 40)} in it` : ''}. About ${words} words, short sentences, gentle sounds and a sleepy, cosy ending. Indian settings and names are welcome. End with one soft good-night line.
{"title": "the title", "story": "the story, paragraphs separated by blank lines"}`,
  }));
  const text = clip(raw?.story, 8000);
  if (!text) throw new HttpError(502, 'ai_unreadable', 'The story did not come out right. Try again.');
  const story = await Story.create({ user: user._id, title: clip(raw.title, 120) || 'A bedtime story', text, about: clip(about, 200), language, minutes });
  const old = await Story.find({ user: user._id }, { _id: 1 }).sort({ createdAt: -1 }).skip(100).lean();
  if (old.length) await Story.deleteMany({ _id: { $in: old.map((s) => s._id) } });
  return serializeStory(story);
}
const serializeStory = (s) => ({ id: String(s._id), title: s.title, text: s.text, about: s.about, language: s.language, minutes: s.minutes, createdAt: s.createdAt });
export async function listStories(user) {
  return (await Story.find({ user: user._id }).sort({ createdAt: -1 }).limit(100).lean()).map(serializeStory);
}
export async function deleteStory(user, id) {
  const r = await Story.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'story_not_found', 'That story does not exist');
}

export async function removeSpecialData(userId) {
  await stopExamJobs(userId);
  await Promise.all([KidsLock.deleteMany({ user: userId }), ExamPlan.deleteMany({ user: userId }), Story.deleteMany({ user: userId })]);
}
