// Phase I: memory and time.
//   Memory: conflict check ("you said you live in Kolkata; replace it?"), expiring memories, the
//   memory timeline (events are written by memory.service).
//   Future messages: "message me on Friday" -> delivered into the chat at that time, with a push.
//   "Future you" letters: sealed until the day they arrive (1, 3, 6 or 12 months later).
//   Daily digest (opt-in, at an hour the person picks): built from their own data, no AI request.
//   Private mood journal: notes encrypted at rest, never sent to the AI; when entries look low,
//   gentle wellbeing resources (free Indian helplines) are shown.
import { config } from '../config.js';
import { dayIn, longDate, nextMidnight } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import {
  Conversation, Digest, FutureMessage, JournalEntry, Letter, Memory, MemoryEvent, Message, StudyNote, StudySession, User,
} from '../models/index.js';
import { firstJson } from './trust.service.js';
import { encryptKey, decryptKey } from './aiKey.service.js';
import { scheduleJob, cancelJobs } from './jobs.service.js';
import { notify } from './notification.service.js';
import './jobKinds.js';

const DAY_MS = 86_400_000;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const startOfToday = (now = new Date()) => new Date(nextMidnight(now, config.timeZone).getTime() - DAY_MS);

// ---------------------------------------------------------------------------------------------
// Memory: conflicts and timeline

// Which saved memories does this new one contradict or update? One fast-model request; nothing
// is changed here, the person decides (replace or keep both).
export async function memoryConflicts(user, text) {
  const now = new Date();
  const known = await Memory.find({ user: user._id, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }, { text: 1 }).sort({ createdAt: -1 }).limit(50).lean();
  if (!known.length) return { conflicts: [] };
  const result = await getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 500,
    system: 'You compare facts about a person. You reply with one JSON object only.',
    turns: [{
      role: 'user',
      text: `NEW FACT: ${clip(text, 500)}\n\nSAVED FACTS:\n${known.map((m, i) => `${i + 1}. ${m.text}`).join('\n')}\n\n`
        + 'Which saved facts does the new fact contradict or make out of date (e.g. a different city, a changed preference)? '
        + 'Not facts that merely relate to it. Reply with {"conflicts": [{"n": number of the saved fact, "reason": "short reason"}]} '
        + 'or {"conflicts": []}.',
    }],
  });
  const raw = firstJson(result.text);
  const conflicts = (Array.isArray(raw?.conflicts) ? raw.conflicts : [])
    .map((c) => ({ m: known[Number(c?.n) - 1], reason: clip(c?.reason, 200) }))
    .filter((c) => c.m).slice(0, 5)
    .map((c) => ({ id: String(c.m._id), text: c.m.text, reason: c.reason }));
  return { conflicts };
}

export async function memoryTimeline(user, { limit = 200 } = {}) {
  const events = await MemoryEvent.find({ user: user._id }).sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return {
    events: events.map((e) => ({
      id: String(e._id), kind: e.kind, text: e.text, oldText: e.oldText, source: e.source,
      memoryId: e.memory ? String(e.memory) : null, chatId: e.conversation ? String(e.conversation) : null, at: e.createdAt,
    })),
  };
}

// Memories past their end date are removed (and noted on the timeline). Run hourly.
export async function expireMemories(now = new Date()) {
  const expired = await Memory.find({ expiresAt: { $ne: null, $lte: now } }).lean();
  if (!expired.length) return 0;
  await MemoryEvent.insertMany(expired.map((m) => ({ user: m.user, memory: m._id, kind: 'expired', text: m.text, source: 'system' })));
  await Memory.deleteMany({ _id: { $in: expired.map((m) => m._id) } });
  return expired.length;
}

// ---------------------------------------------------------------------------------------------
// Future messages

const REMIND = /\b(remind me|message me|text me|ping me|tell me|nudge me)\b|মনে করিয়ে|মনে করাবে|मुझे याद|याद दिला|yaad dila|mone koriye/i;
export const looksLikeReminder = (text) => REMIND.test(String(text ?? ''));

export const serializeFuture = (f) => ({
  id: String(f._id), text: f.text, deliverAt: f.deliverAt, status: f.status,
  chatId: f.chat ? String(f.chat) : null, messageId: f.message ? String(f.message) : null, sentAt: f.sentAt, createdAt: f.createdAt,
});

// "message me on Friday at 6 to revise physics" -> { when, text }. One fast-model request.
export async function parseReminder(user, text, now = new Date()) {
  const result = await getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 300,
    system: 'You turn reminder requests into a time and a message. You reply with one JSON object only.',
    turns: [{
      role: 'user',
      text: `Now is ${longDate(now, config.timeZone)}, ${now.toLocaleTimeString('en-IN', { timeZone: config.timeZone, hour: '2-digit', minute: '2-digit' })} `
        + `(${config.timeZone}, UTC+05:30). The person wrote: "${clip(text, 500)}"\n`
        + 'If they ask to be reminded or messaged at a later time, reply with {"when": "ISO 8601 with +05:30 offset", '
        + '"text": "the reminder in their words, short, second person"}. With a day but no time, use 09:00. '
        + 'If there is no clear later time, reply {"when": null}.',
    }],
  });
  const raw = firstJson(result.text);
  const when = raw?.when ? new Date(raw.when) : null;
  if (!when || Number.isNaN(when.getTime()) || when <= now) return { when: null, text: '' };
  return { when: when.toISOString(), text: clip(raw.text, 500) || clip(text, 500) };
}

export async function createFutureMessage(user, { chatId = null, text, deliverAt }) {
  const when = new Date(deliverAt);
  if (Number.isNaN(when.getTime()) || when <= new Date()) throw new HttpError(400, 'time_in_past', 'Pick a time in the future');
  if (when > new Date(Date.now() + 366 * DAY_MS)) throw new HttpError(400, 'too_far', 'Pick a time within a year');
  if (chatId && !(await Conversation.exists({ _id: chatId, owner: user._id }))) throw new HttpError(404, 'chat_not_found', 'That chat does not exist');
  if (await FutureMessage.countDocuments({ user: user._id, status: 'pending' }) >= 50) throw new HttpError(409, 'too_many', 'You can have up to 50 messages waiting');
  const f = await FutureMessage.create({ user: user._id, chat: chatId, text: clip(text, 500), deliverAt: when });
  await scheduleJob('future-message', when, { id: String(f._id) }, { user: user._id });
  return serializeFuture(f);
}

export async function listFutureMessages(user) {
  return (await FutureMessage.find({ user: user._id, status: { $ne: 'cancelled' } }).sort({ deliverAt: -1 }).limit(100).lean()).map(serializeFuture);
}

export async function cancelFutureMessage(user, id) {
  const f = await FutureMessage.findOneAndUpdate({ _id: id, user: user._id, status: 'pending' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' });
  if (!f) throw new HttpError(404, 'not_found', 'That message is not waiting to be sent');
  await cancelJobs({ kind: 'future-message', 'payload.id': String(f._id) });
  return serializeFuture(f);
}

// The job: the message appears in the chat (or a "⏰ Reminders" chat) and on their devices.
export async function deliverFutureMessage(id, now = new Date()) {
  const f = await FutureMessage.findOne({ _id: id, status: 'pending' });
  if (!f) return null;
  let chat = f.chat ? await Conversation.findOne({ _id: f.chat, owner: f.user, deletedAt: null }) : null;
  if (!chat) {
    chat = await Conversation.findOne({ owner: f.user, title: '⏰ Reminders', titleSource: 'user', temporary: false, deletedAt: null })
      ?? await Conversation.create({ owner: f.user, title: '⏰ Reminders', titleSource: 'user' });
  }
  const parent = chat.activeLeaf ?? (await Message.findOne({ conversation: chat._id }, { _id: 1 }).sort({ createdAt: -1 }).lean())?._id ?? null;
  const message = await Message.create({
    conversation: chat._id, parent, role: 'assistant', status: 'complete', variant: 'reminder',
    content: `⏰ **Reminder you asked for:** ${f.text}`,
  });
  await Conversation.updateOne({ _id: chat._id }, { $set: { activeLeaf: message._id, lastMessageAt: now }, $inc: { messageCount: 1 } });
  Object.assign(f, { status: 'sent', sentAt: now, chat: chat._id, message: message._id });
  await f.save();
  await notify(f.user, { kind: 'reminder', title: '⏰ Reminder', body: f.text, url: `/?chat=${chat._id}#m-${message._id}` });
  const { publishMessage } = await import('../realtime.js');
  publishMessage?.(String(chat._id), message);
  return f;
}

// ---------------------------------------------------------------------------------------------
// "Future you" letters: sealed until they arrive.

export const LETTER_MONTHS = [1, 3, 6, 12];
const serializeLetter = (l, now = new Date()) => {
  const open = Boolean(l.deliveredAt) || l.deliverAt <= now;
  return { id: String(l._id), writtenAt: l.createdAt, deliverAt: l.deliverAt, arrived: open, openedAt: l.openedAt, text: open ? l.text : null };
};

export async function writeLetter(user, { text, months = 3 }, now = new Date()) {
  if (!LETTER_MONTHS.includes(months)) throw new HttpError(400, 'bad_months', 'Pick 1, 3, 6 or 12 months');
  const deliverAt = new Date(now);
  deliverAt.setMonth(deliverAt.getMonth() + months);
  const l = await Letter.create({ user: user._id, text: clip(text, 10_000), deliverAt });
  await scheduleJob('letter-deliver', deliverAt, { id: String(l._id) }, { user: user._id });
  return serializeLetter(l, now);
}

export async function listLetters(user) {
  const now = new Date();
  return (await Letter.find({ user: user._id }).sort({ deliverAt: 1 }).lean()).map((l) => serializeLetter(l, now));
}

export async function openLetter(user, id) {
  const l = await Letter.findOne({ _id: id, user: user._id });
  if (!l) throw new HttpError(404, 'letter_not_found', 'That letter does not exist');
  if (l.deliverAt > new Date()) throw new HttpError(403, 'letter_sealed', `This letter opens on ${longDate(l.deliverAt, config.timeZone)}`);
  if (!l.openedAt) { l.openedAt = new Date(); await l.save(); }
  return serializeLetter(l);
}

export async function deleteLetter(user, id) {
  const r = await Letter.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'letter_not_found', 'That letter does not exist');
  await cancelJobs({ kind: 'letter-deliver', 'payload.id': String(id) });
}

export async function deliverLetter(id, now = new Date()) {
  const l = await Letter.findOne({ _id: id, deliveredAt: null });
  if (!l) return null;
  l.deliveredAt = now;
  await l.save();
  const months = Math.max(1, Math.round((now - l.createdAt) / (30 * DAY_MS)));
  await notify(l.user, { kind: 'letter', title: '💌 A letter from you has arrived', body: `You wrote it ${months} month${months > 1 ? 's' : ''} ago.`, url: '/time?tab=letters' });
  return l;
}

// ---------------------------------------------------------------------------------------------
// Daily digest (opt-in). Built from the person's own data; no AI request, no journal entries.

export function nextDigestAt(hour, now = new Date()) {
  const at = new Date(startOfToday(now).getTime() + hour * 3600_000);
  return at > now ? at : new Date(at.getTime() + DAY_MS);
}

export async function setDigest(user, { enabled, hour = 8 }) {
  await User.updateOne({ _id: user._id }, { $set: { 'settings.digest.enabled': enabled, 'settings.digest.hour': hour } });
  if (enabled) {
    const at = nextDigestAt(hour);
    await scheduleJob('daily-digest', at, { userId: String(user._id) }, { user: user._id, uniqueKey: `digest:${user._id}` });
    return { enabled, hour, next: at };
  }
  await cancelJobs({ uniqueKey: `digest:${user._id}` });
  return { enabled: false, hour, next: null };
}

export async function buildDigest(userId, now = new Date()) {
  const user = await User.findById(userId).lean();
  if (!user) return null;
  const today = startOfToday(now);
  const yesterday = new Date(today.getTime() - DAY_MS);
  const day = dayIn(now, config.timeZone);
  const items = [];
  const chats = await Conversation.find({ owner: user._id, temporary: false, deletedAt: null, lastMessageAt: { $gte: yesterday, $lt: today } }, { title: 1 }).sort({ lastMessageAt: -1 }).lean();
  if (chats.length) items.push({ icon: '💬', text: `Yesterday you chatted about: ${chats.slice(0, 3).map((c) => c.title).join(', ')}${chats.length > 3 ? ` and ${chats.length - 3} more` : ''}.`, url: `/?chat=${chats[0]._id}` });
  const { dueCounts } = await import('./learning.service.js');
  const due = await dueCounts(user, now);
  if (due.cards + due.words) items.push({ icon: '🔁', text: `${due.cards + due.words} flashcards and words are due for review today.`, url: '/learn?tab=review' });
  const notes = await StudyNote.find({ owner: user._id, 'todos.done': false }, { todos: 1 }).lean();
  const open = notes.flatMap((n) => n.todos.filter((t) => !t.done).map((t) => t.text));
  if (open.length) items.push({ icon: '✅', text: `Open to-dos: ${open.slice(0, 2).join('; ')}${open.length > 2 ? ` (+${open.length - 2} more)` : ''}.`, url: '/learn?tab=notes' });
  const focus = await StudySession.aggregate([{ $match: { owner: user._id, day: dayIn(yesterday, config.timeZone) } }, { $group: { _id: null, m: { $sum: '$minutes' } } }]);
  if (focus[0]?.m) items.push({ icon: '🎯', text: `You focused for ${focus[0].m} minutes yesterday.`, url: '/learn?tab=focus' });
  const reminders = await FutureMessage.find({ user: user._id, status: 'pending', deliverAt: { $gte: now, $lt: new Date(today.getTime() + DAY_MS) } }).sort({ deliverAt: 1 }).lean();
  if (reminders.length) items.push({ icon: '⏰', text: `Today: ${reminders.map((r) => `${r.deliverAt.toLocaleTimeString('en-IN', { timeZone: config.timeZone, hour: 'numeric', minute: '2-digit' })} ${r.text}`).join('; ')}.`, url: '/time?tab=reminders' });
  const letters = await Letter.countDocuments({ user: user._id, deliveredAt: null, deliverAt: { $lt: new Date(now.getTime() + 7 * DAY_MS) } });
  if (letters) items.push({ icon: '💌', text: `A letter from your past self arrives this week.`, url: '/time?tab=letters' });
  const digest = await Digest.findOneAndUpdate({ user: user._id, day }, { $set: { items } }, { upsert: true, returnDocument: 'after' });
  return { user, digest };
}

export async function runDigest(userId, now = new Date()) {
  const built = await buildDigest(userId, now);
  if (!built) return null;
  const { user, digest } = built;
  if (digest.items.length) {
    await notify(user._id, { kind: 'digest', title: '☀️ Your day', body: digest.items.map((i) => `${i.icon} ${i.text}`).join(' ').slice(0, 300), url: '/time?tab=digest' });
  }
  // Phase N: also to Discord / Slack channels the person ticked "daily digest" for.
  const { deliverDigest } = await import('./developer.service.js');
  await deliverDigest(user._id, digest).catch((err) => console.warn(`Digest webhook: ${err.message}`));
  if (user.settings?.digest?.enabled) {
    await scheduleJob('daily-digest', nextDigestAt(user.settings.digest.hour ?? 8, new Date(now.getTime() + 60_000)), { userId: String(user._id) }, { user: user._id, uniqueKey: `digest:${user._id}` });
  }
  return digest;
}

export async function listDigests(user) {
  const rows = await Digest.find({ user: user._id }).sort({ day: -1 }).limit(14).lean();
  return { digests: rows.map((d) => ({ id: String(d._id), day: d.day, items: d.items.map(({ icon, text, url }) => ({ icon, text, url })) })), settings: user.settings?.digest ?? { enabled: false, hour: 8 } };
}

// ---------------------------------------------------------------------------------------------
// Private mood journal

export const MOODS = { 1: '😢', 2: '😕', 3: '😐', 4: '🙂', 5: '😄' };
// Words that mean someone may be in danger. When they appear, the helplines are shown first.
const CRISIS = /\b(suicid\w*|kill (?:my ?self|myself)|end (?:my|it all)|want to die|self[- ]?harm|hurt myself|no reason to live)\b|আত্মহত্যা|মরে যেতে চাই|মরতে চাই|आत्महत्या|मरना चाहता|मरना चाहती|marna chahta|marna chahti|mor(?:e|te) jete chai/i;
// Free and confidential (checked November 2026): Government of India's Tele-MANAS (24x7, many
// Indian languages) and iCall (TISS, counsellors by phone), and 112 for emergencies.
export const RESOURCES = [
  { name: 'Tele-MANAS (Govt. of India)', phone: '14416', alt: '1-800-891-4416', hours: '24×7, free, in Bengali, Hindi, English and more' },
  { name: 'iCall (TISS)', phone: '9152987821', hours: 'Mon–Sat, 10 am – 8 pm' },
  { name: 'Emergency', phone: '112', hours: 'If you are in danger right now' },
];

const serializeEntry = (e) => ({ id: String(e._id), mood: e.mood, emoji: MOODS[e.mood], note: e.cipher ? decryptKey(e.cipher) ?? '' : '', tags: e.tags, day: e.day, at: e.createdAt });

// Gentle support when it may help: urgent if the latest note mentions self-harm; gentle if most
// recent days have been low.
export function supportFor(entries) {
  const latest = entries[0];
  if (latest && CRISIS.test(latest.note)) return { level: 'urgent', resources: RESOURCES };
  const recent = entries.slice(0, 7);
  if (recent.length >= 3 && recent.filter((e) => e.mood <= 2).length >= 3) return { level: 'gentle', resources: RESOURCES };
  return null;
}

export async function addJournalEntry(user, { mood, note = '', tags = [] }, now = new Date()) {
  const e = await JournalEntry.create({
    user: user._id, mood, cipher: note.trim() ? encryptKey(clip(note, 5000)) : '', tags: tags.map((t) => clip(t, 30)).filter(Boolean).slice(0, 5),
    day: dayIn(now, config.timeZone),
  });
  return serializeEntry(e);
}

export async function journal(user) {
  const entries = (await JournalEntry.find({ user: user._id }).sort({ createdAt: -1 }).limit(60).lean()).map(serializeEntry);
  const since = dayIn(new Date(Date.now() - 29 * DAY_MS), config.timeZone);
  const byDay = new Map();
  for (const e of entries) if (e.day >= since && !byDay.has(e.day)) byDay.set(e.day, e.mood);
  return { entries, month: [...byDay.entries()].map(([day, mood]) => ({ day, mood })).reverse(), support: supportFor(entries) };
}

export async function deleteJournalEntry(user, id) {
  const r = await JournalEntry.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'entry_not_found', 'That entry does not exist');
}

export async function removeTimeData(userId) {
  await Promise.all([MemoryEvent, FutureMessage, Letter, Digest, JournalEntry].map((M) => M.deleteMany({ user: userId })));
}
