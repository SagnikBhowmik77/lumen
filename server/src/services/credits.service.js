// Phase K: making the free quota go further.
//   Earned messages: a balance used only after the daily limit (and given back if that reply fails).
//   Earned by helpful written feedback, by new people joining your room, and by referrals. Each
//   way has a daily cap, and the same thing never pays twice.
//   Queue: a question that could not be sent (daily limit, or the free AI quota used up) is sent
//   by the server when the limit resets, with a notification when it is answered.
//   Low-quota mode: shorter answers on the fast model and no extras; on, off, or automatic when
//   few messages are left or the main model's free quota is used up.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { dayIn, nextMidnight } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { CreditEntry, QueuedQuestion, User, Usage } from '../models/index.js';
import { isExhausted, quotaStatus } from './quota.service.js';
import { notify } from './notification.service.js';
import { scheduleJob, cancelJobs } from './jobs.service.js';
import './jobKinds.js';

const DAY_MS = 86_400_000;
export const EARN = {
  feedback: { amount: 1, perDay: 3, label: 'Helpful feedback on a reply (a written comment of 20+ characters)' },
  room_invite: { amount: 2, perDay: 10, label: 'Someone new joins one of your rooms' },
  referral: { amount: 10, perDay: 5, label: 'A friend signs up with your link' },
  referred: { amount: 5, perDay: 1, label: 'Signing up with a friend\'s link' },
};
const TITLES = {
  feedback: 'Thanks for the feedback', room_invite: 'Someone joined your room', referral: 'A friend joined with your link',
  referred: 'Welcome bonus from your friend\'s link', welcome: 'Welcome', admin: 'From the Lumen team',
};

// Adds earned messages. Returns the amount added (0 if the cap is reached or it already paid).
export async function earn(userId, reason, { ref = null, note = '', silent = false } = {}) {
  const rule = EARN[reason];
  if (!rule) throw new Error(`Unknown credit reason ${reason}`);
  const since = new Date(nextMidnight(new Date(), config.timeZone).getTime() - DAY_MS);
  if (await CreditEntry.countDocuments({ user: userId, reason, createdAt: { $gte: since } }) >= rule.perDay) return 0;
  try {
    await CreditEntry.create({ user: userId, amount: rule.amount, reason, ref: ref == null ? null : String(ref), note });
  } catch (err) {
    if (err.code === 11000) return 0; // already paid for this one
    throw err;
  }
  await User.updateOne({ _id: userId }, { $inc: { credits: rule.amount } });
  if (!silent) await notify(userId, { kind: 'credits', title: `🎁 +${rule.amount} messages`, body: `${TITLES[reason]}. They are used after your daily limit.`, url: '/?settings=credits' });
  return rule.amount;
}

// Spending: called by reserveMessage once the daily limit is reached. True if a credit was used.
export async function spendCredit(user, day) {
  const r = await User.updateOne({ _id: user._id, credits: { $gt: 0 } }, { $inc: { credits: -1 } });
  if (!r.modifiedCount) return false;
  await Usage.updateOne({ user: user._id, day }, { $inc: { bonusUsed: 1 } }, { upsert: true });
  return true;
}

// Refunding: if this day's last reservation was paid with a credit, give it back. True if so.
export async function refundCredit(user, day, $incExtra = {}) {
  const r = await Usage.updateOne({ user: user._id, day, bonusUsed: { $gt: 0 } }, { $inc: { bonusUsed: -1, ...$incExtra } });
  if (!r.modifiedCount) return false;
  await User.updateOne({ _id: user._id }, { $inc: { credits: 1 } });
  return true;
}

// ---------------------------------------------------------------------------------------------
// Referral links

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const newCode = () => [...crypto.randomBytes(8)].map((b) => ALPHABET[b % ALPHABET.length]).join('');

export async function referralCode(user) {
  const fresh = await User.findById(user._id, { referralCode: 1 }).lean();
  if (fresh?.referralCode) return fresh.referralCode;
  for (let i = 0; i < 5; i++) {
    try {
      const code = newCode();
      await User.updateOne({ _id: user._id, referralCode: null }, { $set: { referralCode: code } });
      const again = await User.findById(user._id, { referralCode: 1 }).lean();
      if (again.referralCode) return again.referralCode;
    } catch (err) { if (err.code !== 11000) throw err; }
  }
  throw new HttpError(500, 'no_code', 'Could not make a referral code; try again');
}

// After sign-up with ?ref=<code>: both sides earn (the friend a little, the referrer more).
export async function applyReferral(newUser, code) {
  if (!code) return;
  const referrer = await User.findOne({ referralCode: String(code).toLowerCase() }, { _id: 1 }).lean();
  if (!referrer || String(referrer._id) === String(newUser._id)) return;
  await User.updateOne({ _id: newUser._id }, { $set: { referredBy: referrer._id } });
  await earn(newUser._id, 'referred', { ref: String(referrer._id), silent: true });
  await earn(referrer._id, 'referral', { ref: String(newUser._id) });
}

export async function creditsView(user) {
  const fresh = await User.findById(user._id, { credits: 1 }).lean();
  const history = await CreditEntry.find({ user: user._id }).sort({ createdAt: -1 }).limit(30).lean();
  return {
    balance: fresh?.credits ?? 0,
    referralCode: await referralCode(user),
    rules: Object.entries(EARN).filter(([k]) => k !== 'referred').map(([reason, r]) => ({ reason, amount: r.amount, perDay: r.perDay, label: r.label })),
    history: history.map((h) => ({ amount: h.amount, reason: h.reason, title: TITLES[h.reason], at: h.createdAt })),
  };
}

// ---------------------------------------------------------------------------------------------
// Low-quota mode

export async function lowQuotaFor(user, usage) {
  const mode = user.settings?.lowQuota ?? 'auto';
  if (mode === 'on') return { on: true, why: 'switched on in settings' };
  if (mode === 'off') return { on: false };
  if (usage && usage.limit !== null && usage.remaining !== null && usage.remaining + (usage.credits ?? 0) <= 3) return { on: true, why: 'few messages left today' };
  if (!user.aiKey?.last4 && await isExhausted(getProvider().models().chat)) return { on: true, why: 'the main model\'s free quota is used up' };
  return { on: false };
}

export const LOW_QUOTA_RULE = 'LOW-QUOTA MODE: answer briefly and directly (at most about 120 words) unless the person asks for more; '
  + 'skip pleasantries and long examples.';

// ---------------------------------------------------------------------------------------------
// Queue: send it when the limit resets

export const serializeQueued = (q) => ({
  id: String(q._id), chatId: String(q.chat), content: q.content, runAt: q.runAt, status: q.status,
  attempts: q.attempts, replyId: q.reply ? String(q.reply) : null, error: q.error, createdAt: q.createdAt,
});

// The next moment the person can probably be answered: after their daily limit resets (if they
// have used it up) and after the free AI quota resets (if every model is used up).
export async function nextChance(user, now = new Date()) {
  const { usageFor } = await import('./usage.service.js');
  const usage = await usageFor(user, now);
  let at = new Date(now.getTime() + 60_000);
  if (usage.limit !== null && usage.remaining === 0 && !usage.credits) at = new Date(Math.max(at, nextMidnight(now, config.timeZone).getTime() + 60_000));
  if (!user.aiKey?.last4) {
    const { chat, fast, fallbacks } = getProvider().models();
    const all = [chat, fast, ...fallbacks];
    const flags = await Promise.all(all.map((m) => isExhausted(m)));
    if (flags.every(Boolean)) at = new Date(Math.max(at, new Date((await quotaStatus()).resetsAt).getTime() + 2 * 60_000));
  }
  return at;
}

export async function queueQuestion(user, { chatId, content }) {
  const { loadChat } = await import('./chat.service.js');
  const chat = await loadChat(user, chatId);
  if (await QueuedQuestion.countDocuments({ user: user._id, status: 'pending' }) >= 10) throw new HttpError(409, 'queue_full', 'You can have up to 10 questions waiting');
  const runAt = await nextChance(user);
  const q = await QueuedQuestion.create({ user: user._id, chat: chat._id, content, runAt });
  await scheduleJob('queued-question', runAt, { id: String(q._id) }, { user: user._id });
  return serializeQueued(q);
}

export async function listQueue(user, { chatId } = {}) {
  const filter = { user: user._id, status: { $ne: 'cancelled' }, ...(chatId && { chat: chatId }) };
  return (await QueuedQuestion.find(filter).sort({ createdAt: -1 }).limit(50).lean()).map(serializeQueued);
}

export async function cancelQueued(user, id) {
  const q = await QueuedQuestion.findOneAndUpdate({ _id: id, user: user._id, status: 'pending' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' });
  if (!q) throw new HttpError(404, 'not_found', 'That question is not waiting in the queue');
  await cancelJobs({ kind: 'queued-question', 'payload.id': String(q._id) });
  return serializeQueued(q);
}

const RETRY = new Set(['daily_limit_reached', 'ai_quota_exhausted', 'ai_rate_limited', 'ai_unavailable', 'reply_in_progress']);

// The job: sends the question as the person, streams it to their open chat, and tells them.
export async function runQueued(id) {
  const q = await QueuedQuestion.findOne({ _id: id, status: 'pending' });
  if (!q) return null;
  const user = await User.findById(q.user);
  if (!user || user.disabledAt) { q.status = 'failed'; q.error = 'account unavailable'; await q.save(); return q; }
  const { sendMessage } = await import('./reply.service.js');
  const { streamTo, publishReplyDone } = await import('../realtime.js');
  q.attempts += 1;
  try {
    const result = await sendMessage(user, String(q.chat), q.content, streamTo(user, String(q.chat)));
    if (result.reply) await publishReplyDone(user, result);
    if (result.reply && result.reply.status !== 'complete') throw Object.assign(new Error(result.reply.error?.message ?? 'The reply failed'), { code: result.reply.error?.code });
    Object.assign(q, { status: 'sent', reply: result.reply?._id ?? null, error: '' });
    await q.save();
    await notify(user._id, { kind: 'queue', title: '✅ Your queued question was answered', body: q.content.slice(0, 120), url: `/?chat=${q.chat}${result.reply ? `#m-${result.reply._id}` : ''}` });
  } catch (err) {
    if (RETRY.has(err.code) && q.attempts < 3) {
      q.runAt = err.code === 'reply_in_progress' ? new Date(Date.now() + 2 * 60_000) : await nextChance(user);
      q.error = err.message.slice(0, 300);
      await q.save();
      await scheduleJob('queued-question', q.runAt, { id: String(q._id) }, { user: user._id });
    } else {
      Object.assign(q, { status: 'failed', error: String(err.message).slice(0, 300) });
      await q.save();
      await notify(user._id, { kind: 'queue', title: '⚠️ A queued question could not be sent', body: q.error, url: `/?chat=${q.chat}` });
    }
  }
  return q;
}

export async function removeCreditData(userId) {
  await Promise.all([CreditEntry.deleteMany({ user: userId }), QueuedQuestion.deleteMany({ user: userId })]);
}

export const __day = (d = new Date()) => dayIn(d, config.timeZone);
