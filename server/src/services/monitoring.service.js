// Phase P: error tracking and the public status page.
//   Every unexpected server error (500) and every error the app reports from the browser is kept
//   in ErrorLog (grouped per kind per day, 30 days) and, when SENTRY_DSN is set, also sent to
//   Sentry (free tier) through its plain HTTP "envelope" endpoint — no SDK needed.
//   A sample every 5 minutes (database up? any AI model left today? reply speed, errors) feeds
//   /api/status: shown to everyone at /status.
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { ErrorLog, Job, Message, StatusSample } from '../models/index.js';
import { quotaStatus } from './quota.service.js';
import { scheduleJob } from './jobs.service.js';
import './jobKinds.js';

const MIN = 60_000;
let fetcher = (...a) => fetch(...a);
export function __setSentryFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }

// "https://<key>@<host>/<project>" → where and how to send.
export function parseDsn(dsn) {
  const m = /^https:\/\/([0-9a-f]+)@([\w.-]+)\/(\d+)$/.exec(String(dsn ?? '').trim());
  return m ? { key: m[1], host: m[2], project: m[3], url: `https://${m[2]}/api/${m[3]}/envelope/` } : null;
}
export const sentryConfigured = () => Boolean(parseDsn(config.sentryDsn));

async function toSentry({ source, message, stack, path, userId }) {
  const dsn = parseDsn(config.sentryDsn);
  if (!dsn) return false;
  const eventId = crypto.randomUUID().replace(/-/g, '');
  const event = {
    event_id: eventId, timestamp: Date.now() / 1000, platform: source === 'client' ? 'javascript' : 'node', level: 'error',
    environment: config.env, server_name: 'lumen-api', tags: { source, path: path || '-' },
    ...(userId && { user: { id: String(userId) } }), // an id only; no names or emails
    exception: { values: [{ type: message.split(':')[0].slice(0, 60) || 'Error', value: message.slice(0, 500) }] },
    extra: { stack: String(stack ?? '').slice(0, 4000) },
  };
  const body = [JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString(), dsn: config.sentryDsn }), JSON.stringify({ type: 'event' }), JSON.stringify(event)].join('\n');
  try {
    const res = await fetcher(dsn.url, {
      method: 'POST', body, signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/x-sentry-envelope', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${dsn.key}, sentry_client=lumen/1.0` },
    });
    return res.ok;
  } catch { return false; }
}

// Never throws (reporting an error must not cause another one).
export async function reportError({ source = 'server', message, stack = '', path = '', userId = null }) {
  try {
    const msg = String(message ?? 'Error').replace(/\s+/g, ' ').slice(0, 500);
    const firstFrame = String(stack).split('\n').find((l) => /^\s*at /.test(l))?.trim() ?? '';
    const fingerprint = crypto.createHash('sha1').update(`${dayIn(new Date(), config.timeZone)}|${source}|${msg}|${firstFrame}`).digest('hex');
    const row = await ErrorLog.findOneAndUpdate({ fingerprint },
      { $inc: { count: 1 }, $set: { lastAt: new Date() }, $setOnInsert: { source, message: msg, stack: String(stack).slice(0, 4000), path: String(path).slice(0, 200), user: userId, firstAt: new Date() } },
      { upsert: true, returnDocument: 'after' });
    // Each new kind of error goes to Sentry once a day (not every repeat).
    if (row.count === 1 && await toSentry({ source, message: msg, stack, path, userId })) await ErrorLog.updateOne({ _id: row._id }, { $set: { sentToSentry: true } });
  } catch (err) { console.warn(`Error report failed: ${err.message}`); }
}

export async function listErrors({ source } = {}) {
  const rows = await ErrorLog.find(source ? { source } : {}).sort({ lastAt: -1 }).limit(100).lean();
  return {
    sentry: sentryConfigured(),
    errors: rows.map((e) => ({ id: String(e._id), source: e.source, message: e.message, stack: e.stack, path: e.path, count: e.count, firstAt: e.firstAt, lastAt: e.lastAt, sentToSentry: e.sentToSentry })),
  };
}

// ---------------------------------------------------------------------------------------------
// Status

export async function sampleStatus(now = new Date(), { save = true } = {}) {
  const db = mongoose.connection.readyState === 1;
  let ai = false; let replyMs = null; let errors = 0;
  if (db) {
    const q = await quotaStatus();
    const g = config.ai.gemini;
    const used = new Set(q.models.filter((m) => m.exhausted).map((m) => m.model));
    ai = Boolean(g.apiKey) && [g.model, g.fastModel, ...g.fallbackModels].some((m) => !used.has(m));
    const since = new Date(now - 5 * MIN);
    const lat = (await Message.find({ role: 'assistant', status: 'complete', createdAt: { $gte: since }, latencyMs: { $gt: 0 } }, { latencyMs: 1 }).lean()).map((m) => m.latencyMs).sort((a, b) => a - b);
    replyMs = lat.length ? lat[Math.floor(lat.length / 2)] : null;
    errors = (await ErrorLog.aggregate([{ $match: { lastAt: { $gte: since }, source: 'server' } }, { $group: { _id: null, n: { $sum: 1 } } }]))[0]?.n ?? 0;
    if (save) await StatusSample.create({ at: now, api: true, db, ai, replyMs, errorCount: errors });
  }
  return { api: true, db, ai, replyMs, errors };
}

export async function ensureStatusSampling() {
  if (await Job.exists({ uniqueKey: 'status-sample', status: 'pending' })) return;
  await scheduleJob('status-sample', new Date(Date.now() + MIN), {}, { uniqueKey: 'status-sample' });
}

// Public: no user data, only up / down and speed.
export async function publicStatus(now = new Date()) {
  const current = await sampleStatus(now, { save: false }).catch(() => ({ api: true, db: false, ai: false, replyMs: null, errors: 0 }));
  const since = new Date(now - 7 * 86_400_000);
  const rows = mongoose.connection.readyState === 1 ? await StatusSample.find({ at: { $gte: since } }, { at: 1, db: 1, ai: 1 }).sort({ at: 1 }).lean() : [];
  const days = new Map();
  for (const r of rows) {
    const d = dayIn(r.at, config.timeZone);
    if (!days.has(d)) days.set(d, { day: d, samples: 0, up: 0, aiUp: 0 });
    const x = days.get(d);
    x.samples++; if (r.db) x.up++; if (r.ai) x.aiUp++;
  }
  const last24 = rows.filter((r) => r.at >= new Date(now - 86_400_000));
  const share = (list, k) => (list.length ? Math.round((list.filter((r) => r[k]).length / list.length) * 1000) / 10 : null);
  return {
    now: now.toISOString(),
    overall: !current.db ? 'down' : !current.ai ? 'degraded' : 'ok',
    components: [
      { id: 'api', name: 'App and API', ok: true },
      { id: 'db', name: 'Database', ok: current.db },
      { id: 'ai', name: 'AI replies (free Gemini quota)', ok: current.ai, note: current.ai ? '' : 'The free daily AI quota is used up or the AI is unreachable; it resets at midnight US Pacific time (1:30 pm IST).' },
    ],
    replyMs: current.replyMs,
    uptime24h: { database: share(last24, 'db'), ai: share(last24, 'ai'), samples: last24.length },
    days: [...days.values()].map((d) => ({ day: d.day, database: Math.round((d.up / d.samples) * 1000) / 10, ai: Math.round((d.aiUp / d.samples) * 1000) / 10 })),
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
  };
}
