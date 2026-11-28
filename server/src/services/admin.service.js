// The admin panel (from the brief: "track chatbot usage, user activity, and AI response
// performance"). Counts and timings come from the real collections; admins get excerpts of rated
// replies to review quality, but no general way to read people's chats.
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { HttpError } from '../errors.js';
import { Conversation, Document, Feedback, Message, Usage, User } from '../models/index.js';
import { quotaStatus } from './quota.service.js';
import { escapeRegex } from './chat.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null);
const excerpt = (text, n = 240) => {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

export async function overview({ days }) {
  const now = new Date();
  const since = new Date(now.getTime() - (days - 1) * DAY_MS);
  // The last `days` calendar days in the app's time zone, oldest first.
  const dayList = Array.from({ length: days }, (_, i) => dayIn(new Date(now.getTime() - (days - 1 - i) * DAY_MS), config.timeZone));
  const firstDay = dayList[0];

  const [users, activeToday, chats, rooms, documents, perDayRows, usersPerDay, replies, errors, ratings, topUsers, quota] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ lastActiveAt: { $gte: new Date(now.getTime() - DAY_MS) } }),
    Conversation.countDocuments({}),
    Conversation.countDocuments({ 'room.enabled': true, 'room.members.0': { $exists: true } }),
    Document.countDocuments({ status: 'ready' }),
    Usage.aggregate([
      { $match: { day: { $gte: firstDay } } },
      { $group: { _id: '$day', messages: { $sum: '$messages' }, failures: { $sum: '$failures' }, cacheHits: { $sum: '$cacheHits' }, inputTokens: { $sum: '$inputTokens' }, outputTokens: { $sum: '$outputTokens' } } },
    ]),
    Usage.aggregate([
      { $match: { day: { $gte: firstDay }, messages: { $gt: 0 } } },
      { $group: { _id: '$day', users: { $sum: 1 } } },
    ]),
    Message.find({ role: 'assistant', status: 'complete', createdAt: { $gte: since }, latencyMs: { $ne: null } }, { latencyMs: 1, model: 1 })
      .sort({ createdAt: -1 }).limit(5000).lean(),
    Message.aggregate([
      { $match: { role: 'assistant', status: 'error', createdAt: { $gte: since } } },
      { $group: { _id: '$error.code', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Feedback.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: '$rating', count: { $sum: 1 } } },
    ]),
    Usage.aggregate([
      { $match: { day: { $gte: firstDay } } },
      { $group: { _id: '$user', messages: { $sum: '$messages' } } },
      { $sort: { messages: -1 } },
      { $limit: 5 },
      { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
      { $unwind: '$user' },
    ]),
    quotaStatus(),
  ]);

  const byDay = new Map(perDayRows.map((r) => [r._id, r]));
  const activeByDay = new Map(usersPerDay.map((r) => [r._id, r.users]));
  const latencies = replies.map((r) => r.latencyMs).sort((a, b) => a - b);
  const models = new Map();
  for (const r of replies) models.set(r.model ?? 'unknown', (models.get(r.model ?? 'unknown') ?? 0) + 1);
  const up = ratings.find((r) => r._id === 'up')?.count ?? 0;
  const down = ratings.find((r) => r._id === 'down')?.count ?? 0;

  return {
    range: { days, from: firstDay, to: dayList.at(-1), timeZone: config.timeZone },
    totals: { users, activeToday, chats, rooms, documents },
    perDay: dayList.map((day) => {
      const r = byDay.get(day);
      return {
        day,
        messages: r?.messages ?? 0,
        failures: r?.failures ?? 0,
        cacheHits: r?.cacheHits ?? 0,
        tokens: (r?.inputTokens ?? 0) + (r?.outputTokens ?? 0),
        activeUsers: activeByDay.get(day) ?? 0,
      };
    }),
    replies: {
      count: replies.length,
      latencyMs: {
        average: latencies.length ? Math.round(latencies.reduce((s, x) => s + x, 0) / latencies.length) : null,
        median: percentile(latencies, 50),
        p90: percentile(latencies, 90),
      },
      byModel: [...models.entries()].map(([model, count]) => ({ model, count })).sort((a, b) => b.count - a.count),
    },
    errors: errors.map((e) => ({ code: e._id ?? 'unknown', count: e.count })),
    ratings: { up, down, positiveShare: up + down ? Number((up / (up + down)).toFixed(2)) : null },
    topUsers: topUsers.map((u) => ({ id: String(u._id), name: u.user.name, email: u.user.email, messages: u.messages })),
    quota,
  };
}

// ---------------------------------------------------------------------------------------------

function serializeAdminUser(u, today) {
  return {
    id: String(u._id), name: u.name, email: u.email, role: u.role,
    disabled: Boolean(u.disabledAt), disabledAt: u.disabledAt ?? null,
    dailyMessageLimit: u.dailyMessageLimit ?? null,
    messagesToday: today.get(String(u._id)) ?? 0,
    createdAt: u.createdAt, lastActiveAt: u.lastActiveAt ?? null,
  };
}

export async function listUsers({ q, page, limit }) {
  const filter = q ? { $or: [{ name: { $regex: escapeRegex(q), $options: 'i' } }, { email: { $regex: escapeRegex(q), $options: 'i' } }] } : {};
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  const day = dayIn(new Date(), config.timeZone);
  const usage = await Usage.find({ day, user: { $in: users.map((u) => u._id) } }, { user: 1, messages: 1 }).lean();
  const today = new Map(usage.map((u) => [String(u.user), u.messages]));
  return { users: users.map((u) => serializeAdminUser(u, today)), total, page, pages: Math.max(1, Math.ceil(total / limit)) };
}

// Disable/enable, change the daily limit (null = default), or the role. Admins cannot lock
// themselves out (disable or demote themselves).
export async function updateUser(admin, id, { disabled, dailyMessageLimit, role }) {
  if (String(admin._id) === id && (disabled === true || role === 'user')) {
    throw new HttpError(400, 'cannot_change_self', 'You cannot disable or demote your own account');
  }
  const $set = {};
  if (disabled !== undefined) $set.disabledAt = disabled ? new Date() : null;
  if (dailyMessageLimit !== undefined) $set.dailyMessageLimit = dailyMessageLimit;
  if (role !== undefined) $set.role = role;
  const user = await User.findByIdAndUpdate(id, { $set }, { returnDocument: 'after', runValidators: true }).lean();
  if (!user) throw new HttpError(404, 'user_not_found', 'That user does not exist');
  const usage = await Usage.findOne({ user: user._id, day: dayIn(new Date(), config.timeZone) }, { messages: 1 }).lean();
  return serializeAdminUser(user, new Map([[String(user._id), usage?.messages ?? 0]]));
}

// Ratings with their comment, and short excerpts of the rated reply and the question it answered.
export async function listFeedback({ rating, page, limit }) {
  const filter = rating ? { rating } : {};
  const [rows, total] = await Promise.all([
    Feedback.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)
      .populate('user', 'name').populate('message', 'content parent model').lean(),
    Feedback.countDocuments(filter),
  ]);
  const questionIds = rows.map((r) => r.message?.parent).filter(Boolean);
  const questions = new Map((await Message.find({ _id: { $in: questionIds } }, { content: 1 }).lean()).map((m) => [String(m._id), m.content]));
  return {
    feedback: rows.map((r) => ({
      id: String(r._id),
      rating: r.rating,
      comment: r.comment,
      by: r.user ? { id: String(r.user._id), name: r.user.name } : null,
      chatId: String(r.conversation),
      reply: r.message ? excerpt(r.message.content) : null,
      question: r.message?.parent ? excerpt(questions.get(String(r.message.parent)), 160) : null,
      model: r.message?.model ?? null,
      createdAt: r.createdAt,
    })),
    total, page, pages: Math.max(1, Math.ceil(total / limit)),
  };
}
