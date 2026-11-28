// Phase O: admin insights, all from real data.
//   👎 comment clustering: the written reasons behind thumbs-down, grouped into themes by one
//     fast-model request (cached until a new comment arrives; on demand only).
//   Quota forecast: requests per Gemini model today vs. the last days, and when today's quota is
//     likely to run out (from the counts on days a model really did run out).
//   Retention: DAU / WAU / MAU and day-1 / day-7 return rates by sign-up day.
//   Live room monitor: active rooms with counts only (no titles, no message text).
//   Prompt playground: try a system prompt (or two side by side) on any configured model.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { dayIn, nextMidnight } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Conversation, Feedback, FeatureUsage, Message, ModelUsage, Usage, User } from '../models/index.js';
import { firstJson } from './trust.service.js';
import { getCached, putCached } from './cache.service.js';
import { onlineIn } from '../realtime.js';

const DAY_MS = 86_400_000;
const PACIFIC = 'America/Los_Angeles';
const clip = (t, n) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

// ---------------------------------------------------------------------------------------------
// 👎 comment clustering

export async function clusterDownvotes(admin, { days = 30 } = {}) {
  const since = new Date(Date.now() - days * DAY_MS);
  const rows = await Feedback.find({ rating: 'down', comment: { $regex: /\S{3}/ }, createdAt: { $gte: since } }, { comment: 1, createdAt: 1 })
    .sort({ createdAt: -1 }).limit(150).lean();
  const comments = rows.map((r) => ({ id: String(r._id), text: clip(r.comment, 300) }));
  if (comments.length < 3) return { total: comments.length, themes: comments.length ? [{ label: 'Comments', count: comments.length, fix: '', examples: comments.map((c) => c.text) }] : [], clustered: false };
  const key = `cluster:${crypto.createHash('sha256').update(comments.map((c) => c.id).join(',')).digest('hex')}`;
  const cached = await getCached(key);
  let parsed = cached ? firstJson(cached.content) : null;
  if (!parsed) {
    const r = await getProvider().streamChat({
      user: admin, fast: true, maxOutputTokens: 1500,
      system: 'You group user feedback for a product team. Reply with one JSON object only.',
      turns: [{ role: 'user', text: `These are numbered reasons people gave for a thumbs-down on an AI chatbot's replies. Group them into 2 to 7 themes. Every number goes in exactly one theme.\nReply as {"themes":[{"label":"short theme name","comments":[numbers],"fix":"one concrete thing to change"}]}.\n\n${comments.map((c, i) => `${i + 1}. ${c.text}`).join('\n')}` }],
    });
    parsed = firstJson(r.text);
    if (!parsed?.themes) throw new HttpError(502, 'ai_bad_output', 'The AI did not return themes. Try again.');
    await putCached(key, { content: JSON.stringify(parsed), provider: r.provider, model: r.model });
  }
  const used = new Set();
  const themes = [];
  for (const t of parsed.themes ?? []) {
    const nums = [...new Set((t.comments ?? []).map(Number))].filter((n) => n >= 1 && n <= comments.length && !used.has(n));
    nums.forEach((n) => used.add(n));
    if (nums.length) themes.push({ label: clip(t.label, 60), fix: clip(t.fix, 200), count: nums.length, examples: nums.slice(0, 3).map((n) => comments[n - 1].text) });
  }
  // Anything the model left out is still counted.
  const left = comments.filter((_, i) => !used.has(i + 1));
  if (left.length) themes.push({ label: 'Other', fix: '', count: left.length, examples: left.slice(0, 3).map((c) => c.text) });
  themes.sort((a, b) => b.count - a.count);
  return { total: comments.length, themes, clustered: true };
}

// ---------------------------------------------------------------------------------------------
// Quota forecast (Gemini's free quota resets at midnight US Pacific time)

export async function quotaForecast(now = new Date()) {
  const today = dayIn(now, PACIFIC);
  const from = dayIn(new Date(now.getTime() - 14 * DAY_MS), PACIFIC);
  const rows = await ModelUsage.find({ day: { $gte: from } }).lean();
  const reset = nextMidnight(now, PACIFIC);
  const hoursLeft = Math.max(0, (reset - now) / 3_600_000);
  const hoursGone = Math.max(0.25, 24 - hoursLeft);
  const g = config.ai.gemini;
  const models = [...new Set([g.model, g.fastModel, ...g.fallbackModels, ...rows.map((r) => r.model)])];
  const forecast = models.map((model) => {
    const mine = rows.filter((r) => r.model === model);
    const todayRow = mine.find((r) => r.day === today);
    const past = mine.filter((r) => r.day !== today);
    const avgPast = past.length ? past.reduce((s, r) => s + r.requests, 0) / past.length : null;
    // On days the model did run out, it had served about this many requests.
    const outDays = past.filter((r) => r.exhaustedAt).map((r) => r.requests);
    const knownLimit = outDays.length ? Math.max(...outDays) : null; // the most it served before running out
    const used = todayRow?.requests ?? 0;
    const rate = used / hoursGone; // requests per hour so far today
    const projected = Math.round(used + rate * hoursLeft);
    let runsOutAt = null;
    if (todayRow?.exhaustedAt) runsOutAt = todayRow.exhaustedAt;
    else if (knownLimit && rate > 0 && projected >= knownLimit) runsOutAt = new Date(now.getTime() + (Math.max(0, knownLimit - used) / rate) * 3_600_000);
    return {
      model, role: model === g.model ? 'main' : model === g.fastModel ? 'fast' : 'fallback',
      usedToday: used, exhausted: Boolean(todayRow?.exhaustedAt), averagePerDay: avgPast == null ? null : Math.round(avgPast * 10) / 10,
      projectedToday: projected, knownLimit, runsOutAt, days: past.length,
    };
  });
  // App side: messages today (IST) vs yesterday.
  const istToday = dayIn(now, config.timeZone);
  const istYesterday = dayIn(new Date(now.getTime() - DAY_MS), config.timeZone);
  const [t, y] = await Promise.all([istToday, istYesterday].map(async (day) => (await Usage.aggregate([{ $match: { day } }, { $group: { _id: null, n: { $sum: '$messages' } } }]))[0]?.n ?? 0));
  return { resetsAt: reset, hoursLeft: Math.round(hoursLeft * 10) / 10, models: forecast, messages: { today: t, yesterday: y } };
}

// ---------------------------------------------------------------------------------------------
// Retention

export async function retention(now = new Date()) {
  const tz = config.timeZone;
  const today = dayIn(now, tz);
  const dayOf = (offset) => dayIn(new Date(now.getTime() - offset * DAY_MS), tz);
  const from = dayOf(45);
  // A person is active on a day if they sent a message or used any feature that day.
  const [u, f] = await Promise.all([
    Usage.find({ day: { $gte: from }, messages: { $gt: 0 } }, { user: 1, day: 1 }).lean(),
    FeatureUsage.find({ day: { $gte: from } }, { user: 1, day: 1 }).lean(),
  ]);
  const activeDays = new Map(); // user -> Set(day)
  for (const r of [...u, ...f]) {
    const k = String(r.user);
    if (!activeDays.has(k)) activeDays.set(k, new Set());
    activeDays.get(k).add(r.day);
  }
  const activeWithin = (n) => {
    const days = new Set(Array.from({ length: n }, (_, i) => dayOf(i)));
    let c = 0;
    for (const set of activeDays.values()) if ([...set].some((d) => days.has(d))) c++;
    return c;
  };
  const dau = activeWithin(1); const wau = activeWithin(7); const mau = activeWithin(30);
  const dauPerDay = Array.from({ length: 14 }, (_, i) => {
    const day = dayOf(13 - i);
    let c = 0;
    for (const set of activeDays.values()) if (set.has(day)) c++;
    return { day, active: c };
  });

  const users = await User.find({ createdAt: { $gte: new Date(now.getTime() - 30 * DAY_MS) } }, { createdAt: 1 }).lean();
  const shift = (day, n) => dayIn(new Date(new Date(`${day}T12:00:00Z`).getTime() + n * DAY_MS), 'UTC');
  const cohorts = new Map();
  for (const user of users) {
    const day = dayIn(user.createdAt, tz);
    if (!cohorts.has(day)) cohorts.set(day, { day, size: 0, d1: 0, d7: 0 });
    const c = cohorts.get(day);
    c.size++;
    const set = activeDays.get(String(user._id)) ?? new Set();
    if (set.has(shift(day, 1))) c.d1++;
    if (set.has(shift(day, 7))) c.d7++;
  }
  // A cohort counts towards day-N only once day N is over.
  const list = [...cohorts.values()].sort((a, b) => b.day.localeCompare(a.day)).map((c) => ({
    ...c, d1Ready: shift(c.day, 1) < today, d7Ready: shift(c.day, 7) < today,
  }));
  const rate = (key, ready) => {
    const ok = list.filter((c) => c[ready]);
    const people = ok.reduce((s, c) => s + c.size, 0);
    const returned = ok.reduce((s, c) => s + c[key], 0);
    return { people, returned, rate: people ? Math.round((returned / people) * 100) / 100 : null };
  };
  return { dau, wau, mau, stickiness: mau ? Math.round((dau / mau) * 100) / 100 : null, dauPerDay, cohorts: list, day1: rate('d1', 'd1Ready'), day7: rate('d7', 'd7Ready') };
}

// ---------------------------------------------------------------------------------------------
// Live room monitor: counts only.

export async function liveRooms(now = new Date()) {
  const rooms = await Conversation.find({ 'room.enabled': true, 'room.members.0': { $exists: true }, lastMessageAt: { $gte: new Date(now.getTime() - DAY_MS) } },
    { owner: 1, 'room.members': 1, 'room.settings': 1, lastMessageAt: 1, replyingSince: 1 }).sort({ lastMessageAt: -1 }).limit(50).populate('owner', 'name').lean();
  const ids = rooms.map((r) => r._id);
  const startToday = new Date(nextMidnight(now, config.timeZone).getTime() - DAY_MS);
  const [lastHour, aiToday] = await Promise.all([
    Message.aggregate([{ $match: { conversation: { $in: ids }, role: 'user', createdAt: { $gte: new Date(now.getTime() - 3_600_000) } } }, { $group: { _id: '$conversation', n: { $sum: 1 } } }]),
    Message.aggregate([{ $match: { conversation: { $in: ids }, role: 'assistant', variant: null, createdAt: { $gte: startToday } } }, { $group: { _id: '$conversation', n: { $sum: 1 } } }]),
  ]);
  const hour = new Map(lastHour.map((r) => [String(r._id), r.n]));
  const ai = new Map(aiToday.map((r) => [String(r._id), r.n]));
  const online = await onlineIn(ids);
  return {
    rooms: rooms.map((r) => ({
      id: String(r._id), host: r.owner?.name?.split(' ')[0] ?? '?', members: (r.room.members?.length ?? 0) + 1,
      online: online.get(String(r._id)) ?? 0, messagesLastHour: hour.get(String(r._id)) ?? 0,
      aiRepliesToday: ai.get(String(r._id)) ?? 0, aiLimit: r.room.settings?.aiLimit ?? null, aiMode: r.room.settings?.aiMode ?? 'always',
      replying: Boolean(r.replyingSince), lastMessageAt: r.lastMessageAt,
    })),
    at: now,
  };
}

// ---------------------------------------------------------------------------------------------
// Prompt playground (nothing is saved; uses the shared free quota like any request).

export function playgroundModels() {
  const g = config.ai.gemini;
  return [...new Set([g.model, g.fastModel, ...g.fallbackModels])];
}

export async function playground(admin, { system, systemB, message, model }) {
  if (model && !playgroundModels().includes(model)) throw new HttpError(400, 'unknown_model', 'Pick one of the configured models');
  const run = async (sys) => {
    const r = await getProvider().streamChat({ user: admin, model: model || undefined, system: sys, turns: [{ role: 'user', text: message }], maxOutputTokens: 1200 });
    return { system: clip(sys, 80), text: r.text, model: r.model, latencyMs: r.latencyMs, tokens: r.usage, truncated: r.truncated };
  };
  const results = [await run(system)];
  if (systemB) results.push(await run(systemB));
  return { results };
}
