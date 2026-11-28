// Timed jobs stored in MongoDB, so they survive restarts: reminders, queued questions, digests,
// expiring memories and so on (later phases register their own kinds). A loop looks for due jobs
// every few seconds and claims them one at a time with a lock, so two server copies never run
// the same job. Failures retry with back-off (1, 5, 30 minutes), then the job is marked failed.
// On hosts that sleep when idle (Render free), due jobs run as soon as the server wakes.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Job } from '../models/index.js';

const handlers = new Map();
const LOCK_MS = 5 * 60 * 1000;
const BACKOFF_MS = [60_000, 5 * 60_000, 30 * 60_000];
const MAX_ATTEMPTS = BACKOFF_MS.length + 1;

export function registerJob(kind, handler) {
  handlers.set(kind, handler);
}

export async function scheduleJob(kind, runAt, payload = {}, { user = null, uniqueKey = null } = {}) {
  if (!handlers.has(kind)) throw new Error(`No job handler for ${kind}`);
  const when = new Date(runAt);
  if (Number.isNaN(when.getTime())) throw new HttpError(400, 'bad_time', 'That time is not valid');
  if (uniqueKey) await Job.deleteMany({ uniqueKey, status: 'pending' });
  return Job.create({ kind, runAt: when, payload, user: user?._id ?? user, uniqueKey });
}

export async function cancelJobs(filter) {
  const res = await Job.updateMany({ ...filter, status: 'pending' }, { $set: { status: 'cancelled', finishedAt: new Date() } });
  return res.modifiedCount;
}

function claim(now) {
  return Job.findOneAndUpdate(
    {
      $or: [
        { status: 'pending', runAt: { $lte: now } },
        // A server that died mid-job: its lock runs out and someone else picks it up.
        { status: 'running', lockedUntil: { $lt: now } },
      ],
    },
    { $set: { status: 'running', lockedUntil: new Date(now.getTime() + LOCK_MS) }, $inc: { attempts: 1 } },
    { sort: { runAt: 1 }, returnDocument: 'after' },
  );
}

// Runs every job that is due now. Returns how many ran (tests call it directly).
export async function runDueJobs(now = new Date(), { max = 50 } = {}) {
  let ran = 0;
  for (; ran < max; ran++) {
    const job = await claim(now);
    if (!job) break;
    const handler = handlers.get(job.kind);
    try {
      if (!handler) throw new Error(`No handler for job kind ${job.kind}`);
      await handler(job.payload, job);
      await Job.updateOne({ _id: job._id }, { $set: { status: 'done', finishedAt: new Date(), lockedUntil: null, lastError: '' } });
    } catch (err) {
      const giveUp = job.attempts >= MAX_ATTEMPTS || !handler;
      const lastError = String(err.message).slice(0, 500);
      await Job.updateOne({ _id: job._id }, {
        $set: giveUp
          ? { status: 'failed', finishedAt: new Date(), lockedUntil: null, lastError }
          : { status: 'pending', runAt: new Date(now.getTime() + BACKOFF_MS[job.attempts - 1]), lockedUntil: null, lastError },
      });
      console.warn(`Job ${job.kind} failed (attempt ${job.attempts}${giveUp ? ', giving up' : ''}): ${err.message}`);
    }
  }
  return ran;
}

let timer = null;
let busy = false;
export function startJobs() {
  if (!config.jobs.enabled || timer) return;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await runDueJobs(); } catch (err) { console.warn(`Job loop: ${err.message}`); } finally { busy = false; }
  };
  timer = setInterval(tick, config.jobs.pollMs);
  timer.unref?.();
  tick();
}
export function stopJobs() {
  clearInterval(timer);
  timer = null;
}

export async function jobSummary() {
  const [rows, next, failed] = await Promise.all([
    Job.aggregate([{ $group: { _id: { kind: '$kind', status: '$status' }, count: { $sum: 1 } } }]),
    Job.findOne({ status: 'pending' }).sort({ runAt: 1 }).lean(),
    Job.find({ status: 'failed' }).sort({ finishedAt: -1 }).limit(10).lean(),
  ]);
  return {
    counts: rows.map((r) => ({ kind: r._id.kind, status: r._id.status, count: r.count })),
    nextRunAt: next?.runAt ?? null,
    recentFailures: failed.map((j) => ({ id: String(j._id), kind: j.kind, attempts: j.attempts, error: j.lastError, finishedAt: j.finishedAt })),
    pollSeconds: config.jobs.pollMs / 1000,
    running: Boolean(timer),
  };
}
