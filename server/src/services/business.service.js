// Phase X: plans and payments, schools and classes, creator personas.
//   Plans: Pro (more messages a day, more website widgets) bought through Razorpay. Only TEST keys
//     work unless the server sets RAZORPAY_ALLOW_LIVE=true: charging real money is the owner's
//     decision. A payment counts only after its signature checks out (from the browser's checkout,
//     or Razorpay's signed webhook), and activating it twice does nothing more.
//   School plan: an institution (school / college / coaching) with teachers and classes. Students join
//     a class with its code and get its group room; teachers see how much each student uses Lumen
//     (message counts, active days), never their chats. A paid school plan gives every student in
//     the institution's classes the Pro daily limit.
//   Creator personas: people publish their personas to a gallery; others add a copy; creators see how
//     many copies, chats and replies their personas have. Admins feature the good ones.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { ClassGroup, Conversation, Institution, Message, Payment, Persona, Usage, User } from '../models/index.js';
import { notify } from './notification.service.js';

const DAY_MS = 86_400_000;
const todayIST = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(at);
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const dateOf = (d) => new Intl.DateTimeFormat('en-IN', { timeZone: config.timeZone, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
const shortName = (name) => { const p = String(name ?? 'Someone').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p.at(-1)[0]}.` : p[0]; };
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const code = (n) => [...crypto.randomBytes(n)].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------------------------------------
// Plans

export function planOf(user, now = new Date()) {
  const p = user?.plan;
  const active = Boolean(p?.until && new Date(p.until) > now && ['pro', 'school'].includes(p.tier));
  return { tier: active ? p.tier : 'free', until: active ? p.until : null, paid: active, via: active && p.via ? String(p.via) : null };
}

export function plans() {
  return {
    pro: {
      id: 'pro', name: 'Lumen Pro', amount: config.billing.proPricePaise, days: config.billing.periodDays,
      benefits: [`${config.proDailyLimit} messages a day (free: ${config.dailyMessageLimit})`, 'Up to 5 website chat widgets (free: 1)', 'Helps keep Lumen running'],
    },
    school: {
      id: 'school', name: 'School plan', seatAmount: config.billing.schoolSeatPaise, days: config.billing.periodDays,
      benefits: [`${config.proDailyLimit} messages a day for every student in your classes`, 'Class rooms and usage reports for teachers'],
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Razorpay (Orders API + Checkout; https://razorpay.com/docs/payments/server-integration/nodejs/)

let fetcher = (...a) => fetch(...a);
export function __setBillingFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }

export function billingConfig() {
  const { keyId, keySecret, allowLive } = config.billing;
  const live = keyId.startsWith('rzp_live_');
  const blockedLive = live && !allowLive;
  return { configured: Boolean(keyId && keySecret) && !blockedLive, testMode: !live, blockedLive, keyId: keyId && !blockedLive ? keyId : null };
}

async function razorpay(path, body) {
  const { keyId, keySecret } = config.billing;
  const r = await fetcher(`https://api.razorpay.com/v1${path}`, {
    method: 'POST',
    headers: { authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new HttpError(502, 'razorpay_error', `Razorpay refused the order: ${j?.error?.description ?? `HTTP ${r.status}`}`);
  return j;
}

const serializePayment = (p) => ({
  id: String(p._id), plan: p.plan, amount: p.amount, currency: p.currency, status: p.status, testMode: p.testMode,
  orderId: p.orderId, paymentId: p.paymentId, seats: p.seats || null, createdAt: p.createdAt, paidAt: p.paidAt,
});

export async function billingStatus(user) {
  const cfg = billingConfig();
  const payments = await Payment.find({ user: user._id }).sort({ createdAt: -1 }).limit(20).lean();
  return { ...cfg, plans: plans(), current: planOf(user), payments: payments.map(serializePayment) };
}

export async function createOrder(user, { plan, institutionId = null, seats = 0 }) {
  const cfg = billingConfig();
  if (!cfg.configured) {
    throw new HttpError(503, 'billing_not_configured', cfg.blockedLive ? 'Live payments are switched off on this server (test mode only).' : 'Payments are not set up on this server yet.');
  }
  let amount;
  let inst = null;
  if (plan === 'pro') amount = config.billing.proPricePaise;
  else {
    inst = await Institution.findOne({ _id: institutionId, owner: user._id }).lean();
    if (!inst) throw new HttpError(404, 'institution_not_found', 'Only the person who set up the institution can buy its plan');
    amount = seats * config.billing.schoolSeatPaise;
  }
  const order = await razorpay('/orders', { amount, currency: 'INR', receipt: `lumen_${Date.now()}`, notes: { userId: String(user._id), plan, institutionId: inst ? String(inst._id) : '' } });
  await Payment.create({ user: user._id, plan, institution: inst?._id ?? null, seats: inst ? seats : 0, orderId: order.id, amount, currency: 'INR', testMode: cfg.testMode });
  return {
    orderId: order.id, amount, currency: 'INR', keyId: cfg.keyId, testMode: cfg.testMode,
    name: plan === 'pro' ? 'Lumen Pro' : `School plan: ${inst.name}`, description: `${config.billing.periodDays} days${inst ? `, ${seats} seats` : ''}`,
    prefill: { name: user.name, email: user.email },
  };
}

const sameHex = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');

async function extendStudents(inst) {
  const classes = await ClassGroup.find({ institution: inst._id }, { students: 1 }).lean();
  const ids = [...new Set(classes.flatMap((c) => c.students.map((s) => String(s.user))))];
  // A student who already has a longer Pro keeps it.
  await User.updateMany({ _id: { $in: ids }, $or: [{ 'plan.until': null }, { 'plan.until': { $exists: false } }, { 'plan.until': { $lt: inst.planUntil } }] }, { $set: { plan: { tier: 'school', until: inst.planUntil, via: inst._id } } });
}

async function activate(payment, paymentId) {
  const done = await Payment.findOneAndUpdate({ _id: payment._id, status: 'created' }, { $set: { status: 'paid', paymentId, paidAt: new Date() } }, { returnDocument: 'after' }).lean();
  if (!done) return Payment.findById(payment._id).lean(); // already counted
  const now = Date.now();
  const days = config.billing.periodDays * DAY_MS;
  if (done.plan === 'pro') {
    const user = await User.findById(done.user);
    const p = planOf(user);
    const until = new Date(Math.max(now, p.tier === 'pro' ? new Date(p.until).getTime() : 0) + days);
    await User.updateOne({ _id: user._id }, { $set: { plan: { tier: 'pro', until, via: null } } });
    await notify(user._id, { kind: 'billing', title: '⭐ Lumen Pro is on', body: `Until ${dateOf(until)}${done.testMode ? ' (test payment)' : ''}. Thank you!`, url: '/plans' });
  } else {
    const inst = await Institution.findById(done.institution);
    const until = new Date(Math.max(now, inst.planUntil?.getTime() ?? 0) + days);
    inst.planUntil = until;
    inst.seats = done.seats;
    await inst.save();
    await extendStudents(inst);
    await notify(done.user, { kind: 'billing', title: `🏫 School plan is on: ${inst.name}`, body: `Until ${dateOf(until)}, ${done.seats} seats${done.testMode ? ' (test payment)' : ''}.`, url: '/school' });
  }
  return done;
}

// The browser's checkout hands back the payment with a signature made with our secret.
export async function verifyPayment(user, { orderId, paymentId, signature }) {
  const p = await Payment.findOne({ orderId, user: user._id }).lean();
  if (!p) throw new HttpError(404, 'order_not_found', 'That order does not exist');
  if (!sameHex(hmac(config.billing.keySecret, `${orderId}|${paymentId}`), signature)) {
    throw new HttpError(400, 'bad_signature', 'The payment could not be verified. If money was taken, Razorpay refunds it automatically when an order is not confirmed.');
  }
  const done = await activate(p, paymentId);
  return { payment: serializePayment(done), current: planOf(await User.findById(user._id)) };
}

// Razorpay's webhook (payment.captured / order.paid), signed over the raw body.
export async function billingWebhook(rawBody, signature) {
  const secret = config.billing.webhookSecret;
  if (!secret) throw new HttpError(503, 'billing_not_configured', 'Webhook secret not set');
  if (!rawBody || !sameHex(hmac(secret, rawBody), signature)) throw new HttpError(400, 'bad_signature', 'Bad signature');
  const event = JSON.parse(rawBody.toString('utf8'));
  if (!['payment.captured', 'order.paid'].includes(event.event)) return { ignored: event.event };
  const pay = event.payload?.payment?.entity;
  const p = pay?.order_id ? await Payment.findOne({ orderId: pay.order_id }).lean() : null;
  if (!p) return { ignored: 'unknown order' };
  await activate(p, pay.id);
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Institutions and classes

const isTeacherOf = (inst, user) => inst.teachers.some((t) => String(t._id ?? t) === String(user._id));

export async function createInstitution(user, { name, kind }) {
  if (await Institution.countDocuments({ owner: user._id }) >= 3) throw new HttpError(409, 'too_many', 'You can set up 3 institutions');
  const inst = await Institution.create({ owner: user._id, name, kind, teachers: [user._id], teacherCode: code(8) });
  return (await myInstitutions(user)).find((i) => i.id === String(inst._id));
}

export async function myInstitutions(user) {
  const list = await Institution.find({ teachers: user._id }).populate('teachers', 'name').lean();
  const counts = await ClassGroup.aggregate([{ $match: { institution: { $in: list.map((i) => i._id) } } }, { $group: { _id: '$institution', classes: { $sum: 1 }, students: { $sum: { $size: '$students' } } } }]);
  const by = new Map(counts.map((c) => [String(c._id), c]));
  return list.map((i) => {
    const owner = String(i.owner) === String(user._id);
    return {
      id: String(i._id), name: i.name, kind: i.kind, isOwner: owner, ...(owner && { teacherCode: i.teacherCode }),
      teachers: i.teachers.map((t) => ({ id: String(t._id), name: t.name })), planUntil: i.planUntil && i.planUntil > new Date() ? i.planUntil : null, seats: i.seats,
      classes: by.get(String(i._id))?.classes ?? 0, students: by.get(String(i._id))?.students ?? 0,
    };
  });
}

export async function joinInstitution(user, teacherCode) {
  const inst = await Institution.findOne({ teacherCode: String(teacherCode).toUpperCase().replace(/[^A-Z0-9]/g, '') });
  if (!inst) throw new HttpError(404, 'code_invalid', 'That teacher code is not right');
  if (!isTeacherOf(inst, user)) { inst.teachers.push(user._id); await inst.save(); }
  return (await myInstitutions(user)).find((i) => i.id === String(inst._id));
}

const STUDY_RULES = 'This is a class group. Explain clearly and exam-focused, check understanding with a quick question, and when asked, quiz the group one question at a time.';

export async function createClass(user, { name, subject = '', institutionId = null }) {
  let inst = null;
  if (institutionId) {
    inst = await Institution.findById(institutionId).lean();
    if (!inst || !isTeacherOf(inst, user)) throw new HttpError(403, 'not_a_teacher', 'You are not a teacher at that institution');
  }
  if (await ClassGroup.countDocuments({ teacher: user._id }) >= 30) throw new HttpError(409, 'too_many', 'You can have 30 classes');
  const chat = await Conversation.create({
    owner: user._id, title: `📚 ${name}`, titleSource: 'user',
    room: { enabled: true, members: [], settings: { template: 'study', aiMode: 'mention', instructions: STUDY_RULES } },
  });
  const c = await ClassGroup.create({ institution: inst?._id ?? null, teacher: user._id, name, subject, code: code(6), chat: chat._id });
  const full = await ClassGroup.findById(c._id).populate('institution', 'name').populate('teacher', 'name').lean();
  return classView(full, user);
}

function classView(c, viewer, extra = {}) {
  const teacher = String(c.teacher?._id ?? c.teacher) === String(viewer._id);
  return {
    id: String(c._id), name: c.name, subject: c.subject, institutionId: c.institution ? String(c.institution._id ?? c.institution) : null,
    institution: c.institution?.name ?? null, teacher: c.teacher?.name ?? null, isTeacher: teacher, chatId: c.chat ? String(c.chat) : null,
    students: c.students.length, ...(teacher && { code: c.code }), createdAt: c.createdAt, ...extra,
  };
}

export async function teacherClasses(user) {
  const list = await ClassGroup.find({ teacher: user._id }).populate('institution', 'name').populate('teacher', 'name').sort({ createdAt: -1 }).lean();
  return list.map((c) => classView(c, user));
}

export async function studentClasses(user) {
  const list = await ClassGroup.find({ 'students.user': user._id }).populate('institution', 'name').populate('teacher', 'name').sort({ createdAt: -1 }).lean();
  return list.map((c) => classView(c, user));
}

export async function joinClass(user, classCode) {
  const c = await ClassGroup.findOne({ code: String(classCode).toUpperCase().replace(/[^A-Z0-9]/g, '') });
  if (!c) throw new HttpError(404, 'code_invalid', 'That class code is not right. Ask your teacher.');
  if (String(c.teacher) === String(user._id)) throw new HttpError(400, 'own_class', 'You teach this class');
  if (!c.students.some((s) => String(s.user) === String(user._id))) {
    if (c.students.length >= 80) throw new HttpError(409, 'class_full', 'This class is full (80 students)');
    c.students.push({ user: user._id, joinedAt: new Date() });
    await c.save();
    if (c.chat) await Conversation.updateOne({ _id: c.chat, 'room.members.user': { $ne: user._id } }, { $push: { 'room.members': { user: user._id, joinedAt: new Date() } } });
    if (c.institution) {
      const inst = await Institution.findById(c.institution).lean();
      const mine = planOf(user);
      if (inst?.planUntil > new Date() && !(mine.paid && new Date(mine.until) >= inst.planUntil)) {
        await User.updateOne({ _id: user._id }, { $set: { plan: { tier: 'school', until: inst.planUntil, via: inst._id } } });
      }
    }
    await notify(c.teacher, { kind: 'school', title: `🎒 ${user.name} joined ${c.name}`, body: `${c.students.length} student(s) now.`, url: '/school' });
  }
  const full = await ClassGroup.findById(c._id).populate('institution', 'name').populate('teacher', 'name').lean();
  return classView(full, user);
}

async function teacherClass(user, id) {
  const c = await ClassGroup.findById(id).populate('institution', 'name owner').populate('teacher', 'name').lean();
  if (!c) throw new HttpError(404, 'class_not_found', 'That class does not exist');
  const allowed = String(c.teacher._id) === String(user._id) || (c.institution && String(c.institution.owner) === String(user._id));
  if (!allowed) throw new HttpError(403, 'not_your_class', 'Only the class teacher (or the institution owner) can see this');
  return c;
}

// Usage per student: message counts per day. Counts only, never chats.
async function usageRows(ids, days) {
  const today = todayIST();
  const rows = await Usage.find({ user: { $in: ids }, day: { $gte: shiftDay(today, -(days - 1)), $lte: today } }, { user: 1, day: 1, messages: 1 }).lean();
  return { today, rows };
}

export async function classDetail(user, id) {
  const c = await teacherClass(user, id);
  const ids = c.students.map((s) => s.user);
  const people = new Map((await User.find({ _id: { $in: ids } }, { name: 1, lastActiveAt: 1 }).lean()).map((u) => [String(u._id), u]));
  const { today, rows } = await usageRows(ids, 30);
  const week = shiftDay(today, -6);
  const students = c.students.filter((s) => people.has(String(s.user))).map((s) => {
    const mine = rows.filter((r) => String(r.user) === String(s.user));
    const p = people.get(String(s.user));
    return {
      id: String(s.user), name: p.name, joinedAt: s.joinedAt, lastActiveAt: p.lastActiveAt,
      today: mine.find((r) => r.day === today)?.messages ?? 0,
      week: mine.filter((r) => r.day >= week).reduce((n, r) => n + r.messages, 0),
      month: mine.reduce((n, r) => n + r.messages, 0),
      activeDays: mine.filter((r) => r.day >= week && r.messages > 0).length,
    };
  }).sort((a, b) => b.week - a.week || a.name.localeCompare(b.name));
  return { ...classView(c, user, { code: c.code }), studentsList: students };
}

const csvCell = (v) => { const s = String(v ?? ''); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

export async function classReportCsv(user, id, days = 30) {
  const c = await teacherClass(user, id);
  const ids = c.students.map((s) => s.user);
  const people = new Map((await User.find({ _id: { $in: ids } }, { name: 1 }).lean()).map((u) => [String(u._id), u.name]));
  const { today, rows } = await usageRows(ids, days);
  const dayList = Array.from({ length: days }, (_, i) => shiftDay(today, i - (days - 1)));
  const lines = [['Student', ...dayList, 'Total'].map(csvCell).join(',')];
  for (const s of c.students) {
    if (!people.has(String(s.user))) continue;
    const counts = dayList.map((d) => rows.find((r) => String(r.user) === String(s.user) && r.day === d)?.messages ?? 0);
    lines.push([people.get(String(s.user)), ...counts, counts.reduce((a, b) => a + b, 0)].map(csvCell).join(','));
  }
  return { filename: `${c.name.replace(/[^\p{L}\p{N}]+/gu, '-')}-usage-${today}.csv`, csv: `﻿${lines.join('\r\n')}\r\n` };
}

async function dropFromClass(c, studentId) {
  await ClassGroup.updateOne({ _id: c._id }, { $pull: { students: { user: studentId } } });
  if (c.chat) await Conversation.updateOne({ _id: c.chat }, { $pull: { 'room.members': { user: studentId } } });
  if (c.institution) {
    const instId = c.institution._id ?? c.institution;
    const still = await ClassGroup.exists({ institution: instId, 'students.user': studentId });
    if (!still) await User.updateOne({ _id: studentId, 'plan.via': instId }, { $set: { plan: { tier: 'free', until: null, via: null } } });
  }
  if (c.chat) { const { removeFromChat } = await import('../realtime.js'); await removeFromChat([String(studentId)], String(c.chat)); }
}

export async function removeStudent(user, classId, studentId) {
  const c = await teacherClass(user, classId);
  if (!c.students.some((s) => String(s.user) === String(studentId))) throw new HttpError(404, 'not_in_class', 'That student is not in this class');
  await dropFromClass(c, studentId);
  return classDetail(user, classId);
}

export async function leaveClass(user, classId) {
  const c = await ClassGroup.findOne({ _id: classId, 'students.user': user._id }).lean();
  if (!c) throw new HttpError(404, 'class_not_found', 'You are not in that class');
  await dropFromClass(c, user._id);
}

export async function deleteClass(user, classId) {
  const c = await ClassGroup.findOne({ _id: classId, teacher: user._id }).lean();
  if (!c) throw new HttpError(404, 'class_not_found', 'That class does not exist');
  for (const s of c.students) await dropFromClass(c, s.user);
  // The class room stays the teacher's chat, but it is no longer a room.
  if (c.chat) await Conversation.updateOne({ _id: c.chat }, { $set: { 'room.enabled': false, 'room.members': [], 'room.inviteTokenHash': null } });
  await ClassGroup.deleteOne({ _id: c._id });
}

export async function institutionReport(user, id) {
  const inst = await Institution.findOne({ _id: id, owner: user._id }).lean();
  if (!inst) throw new HttpError(404, 'institution_not_found', 'Only the person who set it up can see its report');
  const classes = await ClassGroup.find({ institution: inst._id }).populate('teacher', 'name').lean();
  const ids = [...new Set(classes.flatMap((c) => c.students.map((s) => String(s.user))))];
  const { today, rows } = await usageRows(ids, 7);
  return {
    id: String(inst._id), name: inst.name, planUntil: inst.planUntil && inst.planUntil > new Date() ? inst.planUntil : null, seats: inst.seats, students: ids.length,
    messagesWeek: rows.reduce((n, r) => n + r.messages, 0), activeToday: new Set(rows.filter((r) => r.day === today && r.messages > 0).map((r) => String(r.user))).size,
    classes: classes.map((c) => {
      const mine = new Set(c.students.map((s) => String(s.user)));
      return { id: String(c._id), name: c.name, subject: c.subject, teacher: c.teacher?.name ?? '', students: c.students.length, messagesWeek: rows.filter((r) => mine.has(String(r.user))).reduce((n, r) => n + r.messages, 0) };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Creator personas

// Chats that use a persona or any copy of it, by the original persona's id.
async function chatsBySource(sourceIds) {
  const copies = await Persona.find({ copiedFrom: { $in: sourceIds } }, { copiedFrom: 1 }).lean();
  const sourceOf = new Map(copies.map((c) => [String(c._id), String(c.copiedFrom)]));
  const chats = await Conversation.find({ persona: { $in: [...sourceIds, ...copies.map((c) => c._id)] } }, { persona: 1 }).lean();
  const by = new Map();
  for (const ch of chats) { const s = sourceOf.get(String(ch.persona)) ?? String(ch.persona); by.set(s, [...(by.get(s) ?? []), ch._id]); }
  return by;
}

function galleryView(p, chats = 0) {
  return {
    id: String(p._id), name: p.name, emoji: p.emoji, description: p.description, category: p.category, tone: p.tone,
    creator: shortName(p.owner?.name), featured: Boolean(p.featured), copies: p.copies ?? 0, chats, publishedAt: p.publishedAt,
  };
}

export async function publishPersona(user, id, published) {
  const p = await Persona.findOne({ _id: id, owner: user._id });
  if (!p) throw new HttpError(404, 'persona_not_found', 'That persona does not exist');
  if (published && (p.description ?? '').trim().length < 10) throw new HttpError(400, 'needs_description', 'Write a short description (at least 10 characters) so people know what it does');
  if (published && p.copiedFrom) throw new HttpError(400, 'is_a_copy', 'You can publish only personas you made, not copies');
  p.published = published;
  if (published && !p.publishedAt) p.publishedAt = new Date();
  if (!published) p.featured = false;
  await p.save();
  return { id: String(p._id), published: p.published, featured: p.featured };
}

export async function gallery({ sort = 'featured', category = '', q = '' } = {}) {
  const filter = { published: true, ...(category && { category }), ...(q && { $or: [{ name: new RegExp(escapeRe(q), 'i') }, { description: new RegExp(escapeRe(q), 'i') }] }) };
  const order = sort === 'new' ? { publishedAt: -1 } : sort === 'popular' ? { copies: -1, publishedAt: -1 } : { featured: -1, copies: -1, publishedAt: -1 };
  const list = await Persona.find(filter, { instructions: 0 }).sort(order).limit(60).populate('owner', 'name').lean();
  const by = await chatsBySource(list.map((p) => p._id));
  return list.map((p) => galleryView(p, by.get(String(p._id))?.length ?? 0));
}

export async function copyPersona(user, id) {
  const src = await Persona.findOne({ _id: id, published: true }).lean();
  if (!src) throw new HttpError(404, 'persona_not_found', 'That persona is not in the gallery');
  if (String(src.owner) === String(user._id)) throw new HttpError(400, 'own_persona', 'This one is already yours');
  if (await Persona.exists({ owner: user._id, copiedFrom: src._id })) throw new HttpError(409, 'already_added', 'You already added this persona');
  let name = src.name;
  for (let n = 2; await Persona.exists({ owner: user._id, name }); n++) name = `${src.name.slice(0, 34)} (${n})`;
  const copy = await Persona.create({
    owner: user._id, name, emoji: src.emoji, description: src.description, tone: src.tone, instructions: src.instructions, category: src.category, copiedFrom: src._id,
  });
  await Persona.updateOne({ _id: src._id }, { $inc: { copies: 1 } });
  return { id: String(copy._id), name: copy.name, emoji: copy.emoji };
}

export async function creatorStats(user) {
  const mine = await Persona.find({ owner: user._id, copiedFrom: null }, { instructions: 0 }).sort({ createdAt: -1 }).lean();
  const by = await chatsBySource(mine.map((p) => p._id));
  const since = new Date(Date.now() - 30 * DAY_MS);
  const today = todayIST();
  const out = [];
  for (const p of mine) {
    const chats = by.get(String(p._id)) ?? [];
    const replies = chats.length ? await Message.aggregate([
      { $match: { conversation: { $in: chats }, role: 'assistant', createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: config.timeZone } }, n: { $sum: 1 } } },
    ]) : [];
    out.push({
      ...galleryView({ ...p, owner: user }, chats.length), published: Boolean(p.published),
      replies30: replies.reduce((n, r) => n + r.n, 0),
      days: Array.from({ length: 14 }, (_, i) => { const day = shiftDay(today, i - 13); return { day, replies: replies.find((r) => r._id === day)?.n ?? 0 }; }),
    });
  }
  return out;
}

export async function moderatePersona(id, { featured, published }) {
  const $set = {};
  if (featured !== undefined) $set.featured = featured;
  if (published !== undefined) { $set.published = published; if (!published) $set.featured = false; }
  const p = await Persona.findOneAndUpdate({ _id: id }, { $set }, { returnDocument: 'after' }).populate('owner', 'name').lean();
  if (!p) throw new HttpError(404, 'persona_not_found', 'That persona does not exist');
  return galleryView(p);
}

// ---------------------------------------------------------------------------------------------

export async function removeBusinessData(userId) {
  const insts = await Institution.find({ owner: userId }, { _id: 1 }).lean();
  const classes = await ClassGroup.find({ $or: [{ teacher: userId }, { institution: { $in: insts.map((i) => i._id) } }] }).lean();
  for (const c of classes) {
    if (c.institution) await User.updateMany({ _id: { $in: c.students.map((s) => s.user) }, 'plan.via': c.institution }, { $set: { plan: { tier: 'free', until: null, via: null } } });
    if (c.chat) await Conversation.updateOne({ _id: c.chat }, { $set: { 'room.members': [] } });
  }
  await ClassGroup.deleteMany({ _id: { $in: classes.map((c) => c._id) } });
  await ClassGroup.updateMany({ 'students.user': userId }, { $pull: { students: { user: userId } } });
  await Institution.deleteMany({ owner: userId });
  await Institution.updateMany({ teachers: userId }, { $pull: { teachers: userId } });
  await Payment.deleteMany({ user: userId });
}
