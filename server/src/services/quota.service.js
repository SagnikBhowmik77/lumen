// Gemini's free tier gives each model a small daily request quota (seen live: "20 requests per day"),
// reset at midnight US Pacific time. This counts requests per model per day and remembers which
// models are used up, so Lumen skips them until the reset instead of spending a request (and a few
// seconds) finding out again on every message. Kept in memory, written through to the database so
// a restart (Render's free tier sleeps) doesn't forget.
import { dayIn, nextMidnight } from '../dates.js';
import { ModelUsage } from '../models/index.js';

const RESET_TZ = 'America/Los_Angeles';
let state = { day: null, models: new Map() };

const entry = (model) => {
  if (!state.models.has(model)) state.models.set(model, { requests: 0, exhausted: false });
  return state.models.get(model);
};

async function ensureToday() {
  const day = dayIn(new Date(), RESET_TZ);
  if (state.day === day) return day;
  state = { day, models: new Map() };
  try {
    for (const row of await ModelUsage.find({ day }).lean()) {
      state.models.set(row.model, { requests: row.requests, exhausted: Boolean(row.exhaustedAt) });
    }
  } catch { /* database unavailable: start from zero */ }
  return day;
}

const save = (day, model, update) => ModelUsage.updateOne({ day, model }, update, { upsert: true }).catch(() => {});

export async function noteRequest(model) {
  const day = await ensureToday();
  entry(model).requests += 1;
  save(day, model, { $inc: { requests: 1 } });
}

export async function noteExhausted(model) {
  const day = await ensureToday();
  entry(model).exhausted = true;
  save(day, model, { $set: { exhaustedAt: new Date() } });
}

export async function isExhausted(model) {
  await ensureToday();
  return state.models.get(model)?.exhausted ?? false;
}

// For admins: requests per model today, which are used up, and when the quota resets.
export async function quotaStatus() {
  const day = await ensureToday();
  return {
    day,
    resetsAt: nextMidnight(new Date(), RESET_TZ).toISOString(),
    models: [...state.models.entries()]
      .map(([model, e]) => ({ model, requests: e.requests, exhausted: e.exhausted }))
      .sort((a, b) => a.model.localeCompare(b.model)),
  };
}

// Tests start each case with a fresh quota.
export async function __resetQuota() {
  state = { day: null, models: new Map() };
  await ModelUsage.deleteMany({}).catch(() => {});
}
