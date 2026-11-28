// The usage meter and daily message limit. A message is reserved before the AI is called (so
// parallel requests can't sneak past the limit) and given back if the AI fails or the answer
// came from the cache, so only real AI answers count.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { dayIn, nextMidnight } from '../dates.js';
import { Usage, User } from '../models/index.js';
import { refundCredit, spendCredit } from './credits.service.js';
import { planOf } from './business.service.js';

// null = unlimited.
export function limitFor(user) {
  // Bring your own key: their own Google quota, not the app's, so no app limit.
  if (user.aiKey?.last4) return null;
  if (user.dailyMessageLimit !== null && user.dailyMessageLimit !== undefined) return user.dailyMessageLimit;
  if (user.role === 'admin') return null;
  // Phase X: Pro, or a school plan, raises the daily limit.
  const plan = planOf(user);
  if (plan.paid) return plan.tier === 'school' ? (config.schoolDailyLimit ?? config.proDailyLimit) : config.proDailyLimit;
  return config.dailyMessageLimit;
}

function limitReached(limit, now) {
  const resetsAt = nextMidnight(now, config.timeZone);
  return new HttpError(
    429,
    'daily_limit_reached',
    limit === 0
      ? 'Messages are switched off for this account'
      : `You've used all ${limit} messages for today. You get ${limit} more at midnight (${config.timeZone}).`,
    { limit, resetsAt: resetsAt.toISOString() },
  );
}

export async function reserveMessage(user, now = new Date()) {
  const day = dayIn(now, config.timeZone);
  const limit = limitFor(user);
  if (limit === null) {
    await Usage.updateOne({ user: user._id, day }, { $inc: { messages: 1 } }, { upsert: true });
    return { day };
  }
  // Matches only while under the limit. At the limit the upsert tries to insert a second row for
  // the same day and the unique index refuses: that is the "limit reached" signal. A refusal can
  // also be two first-of-the-day requests racing, so it is tried once more.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await Usage.updateOne({ user: user._id, day, messages: { $lt: limit } }, { $inc: { messages: 1 } }, { upsert: true });
      return { day };
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
  // Phase K: over the limit, an earned message is used if there is one.
  if (limit > 0 && await spendCredit(user, day)) return { day, credit: true };
  throw limitReached(limit, now);
}

export async function recordReply(user, day, { input = 0, output = 0 }) {
  await Usage.updateOne({ user: user._id, day }, { $inc: { inputTokens: input, outputTokens: output } });
}

// Gives the reserved message back: failed = the AI failed; cacheHit = answered from the cache.
export async function releaseMessage(user, day, { failed = false, cacheHit = false } = {}) {
  // Phase K: a message paid with an earned credit gives the credit back.
  if (await refundCredit(user, day, { ...(failed && { failures: 1 }), ...(cacheHit && { cacheHits: 1 }) })) return;
  const $inc = { messages: -1 };
  if (failed) $inc.failures = 1;
  if (cacheHit) $inc.cacheHits = 1;
  await Usage.updateOne({ user: user._id, day, messages: { $gt: 0 } }, { $inc });
}

// What the usage meter shows.
export async function usageFor(user, now = new Date()) {
  const day = dayIn(now, config.timeZone);
  const row = await Usage.findOne({ user: user._id, day }).lean();
  const limit = limitFor(user);
  const used = row?.messages ?? 0;
  return {
    day,
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, limit - used),
    resetsAt: nextMidnight(now, config.timeZone).toISOString(),
    tokens: { input: row?.inputTokens ?? 0, output: row?.outputTokens ?? 0 },
    cacheHits: row?.cacheHits ?? 0,
    failures: row?.failures ?? 0,
    // Phase K: earned messages left, and used today.
    credits: (await User.findById(user._id, { credits: 1 }).lean())?.credits ?? 0,
    bonusUsed: row?.bonusUsed ?? 0,
  };
}
