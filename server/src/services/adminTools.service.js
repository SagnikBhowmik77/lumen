// Phase O: admin tools.
//   Abuse alerts: a scan every 15 minutes (and on demand) over real activity: message bursts,
//     API-key bursts, repeated failed sign-ins for one email, sign-up spikes, chats with several
//     reports. One alert per thing per hour; admins are notified of new ones.
//   User journey replay: the app reports pages opened and buttons pressed (by their label, never
//     message text, chat titles or anything typed); people can switch it off in Settings.
//   Bulk announcements: an in-app (and push) notification to a group of people, now or later.
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { HttpError } from '../errors.js';
import { AbuseAlert, Announcement, AuthFailure, FeatureUsage, Job, JourneySession, Message, Report, User } from '../models/index.js';
import { notify } from './notification.service.js';
import { scheduleJob, cancelJobs } from './jobs.service.js';
import './jobKinds.js';

const MIN = 60_000;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------------------------
// Abuse alerts

export function noteFailedLogin(email) {
  return AuthFailure.create({ email: String(email ?? '').toLowerCase().slice(0, 254) }).catch(() => {});
}

export async function scanAbuse(now = new Date()) {
  const t = config.abuse;
  const hour = now.toISOString().slice(0, 13);
  const found = [];
  const [bursts, api, logins, signups, reported] = await Promise.all([
    Message.aggregate([
      { $match: { role: 'user', author: { $ne: null }, createdAt: { $gte: new Date(now - 15 * MIN) } } },
      { $group: { _id: '$author', n: { $sum: 1 } } }, { $match: { n: { $gte: t.burstMessages } } },
    ]),
    FeatureUsage.find({ day: dayIn(now, config.timeZone), feature: 'api_v1', count: { $gte: t.apiCallsPerDay } }, { user: 1, count: 1 }).lean(),
    AuthFailure.aggregate([
      { $match: { at: { $gte: new Date(now - 15 * MIN) } } },
      { $group: { _id: '$email', n: { $sum: 1 } } }, { $match: { n: { $gte: t.loginFailures } } },
    ]),
    User.countDocuments({ createdAt: { $gte: new Date(now - 60 * MIN) } }),
    Report.aggregate([
      { $match: { status: 'open', createdAt: { $gte: new Date(now - DAY_MS) } } },
      { $group: { _id: '$chat', n: { $sum: 1 } } }, { $match: { n: { $gte: t.reportsPerChat } } },
    ]),
  ]);
  for (const b of bursts) found.push({ kind: 'message_burst', key: `message_burst:${b._id}:${hour}`, user: b._id, count: b.n, detail: `${b.n} messages in 15 minutes` });
  for (const a of api) found.push({ kind: 'api_burst', key: `api_burst:${a.user}:${hour}`, user: a.user, count: a.count, detail: `${a.count} API calls today` });
  if (logins.length) {
    const owners = new Map((await User.find({ email: { $in: logins.map((l) => l._id) } }, { email: 1 }).lean()).map((u) => [u.email, u._id]));
    for (const l of logins) found.push({ kind: 'login_failures', key: `login_failures:${l._id}:${hour}`, user: owners.get(l._id) ?? null, count: l.n, detail: `${l.n} wrong passwords for ${l._id} in 15 minutes${owners.has(l._id) ? '' : ' (no such account)'}` });
  }
  if (signups >= t.signupsPerHour) found.push({ kind: 'signup_spike', key: `signup_spike:${hour}`, count: signups, detail: `${signups} new accounts in the last hour` });
  for (const r of reported) found.push({ kind: 'reported_chat', key: `reported_chat:${r._id}:${hour}`, chat: r._id, count: r.n, detail: `${r.n} open reports on one chat today` });

  const created = [];
  for (const a of found) {
    try { created.push(await AbuseAlert.create(a)); } catch (err) { if (err.code !== 11000) throw err; }
  }
  if (created.length) {
    const admins = await User.find({ role: 'admin' }).lean();
    const title = `🚨 ${created.length} new abuse alert${created.length > 1 ? 's' : ''}`;
    const body = created.map((c) => c.detail).join(' · ').slice(0, 300);
    await Promise.all(admins.map((a) => notify(a, { kind: 'abuse', title, body, url: '/admin#abuse' })));
  }
  return { created: created.length };
}

const serializeAlert = (a) => ({
  id: String(a._id), kind: a.kind, detail: a.detail, count: a.count, status: a.status, createdAt: a.createdAt,
  user: a.user ? { id: String(a.user._id ?? a.user), name: a.user.name, email: a.user.email, disabled: Boolean(a.user.disabledAt) } : null,
  chatId: a.chat ? String(a.chat) : null,
});

export async function listAlerts({ status = 'open' } = {}) {
  const rows = await AbuseAlert.find(status === 'all' ? {} : { status }).sort({ createdAt: -1 }).limit(100).populate('user', 'name email disabledAt').lean();
  return rows.map(serializeAlert);
}

export async function resolveAlert(admin, id, { status }) {
  const a = await AbuseAlert.findByIdAndUpdate(id, { $set: { status, resolvedBy: admin._id } }, { returnDocument: 'after' }).populate('user', 'name email disabledAt').lean();
  if (!a) throw new HttpError(404, 'alert_not_found', 'No alert with that id');
  return serializeAlert(a);
}

export async function ensureAbuseScanScheduled() {
  if (await Job.exists({ uniqueKey: 'abuse-scan', status: 'pending' })) return;
  await scheduleJob('abuse-scan', new Date(Date.now() + MIN), {}, { uniqueKey: 'abuse-scan' });
}

// ---------------------------------------------------------------------------------------------
// User journey (UI steps only)

// Labels are made safe on the server too: no emails, no long numbers.
const cleanName = (s) => String(s ?? '').replace(/\S+@\S+\.\S+/g, '[email]').replace(/\d{4,}/g, '#').replace(/\s+/g, ' ').trim().slice(0, 80);
// Paths keep the page, never ids or invite / share tokens.
export const cleanPath = (p) => String(p ?? '/').split(/[?#]/)[0].slice(0, 120)
  .replace(/\/(join|share|persona)\/[^/]+/g, '/$1/:token').replace(/\/[0-9a-f]{24}\b/g, '/:id') || '/';

export async function recordJourney(user, { session, steps }) {
  if (user.settings?.journeyLog === false) return 0;
  const clean = steps.map((s) => ({ t: new Date(s.t), type: s.type, name: cleanName(s.name), path: cleanPath(s.path) }))
    .filter((s) => !Number.isNaN(s.t.getTime()) && Math.abs(Date.now() - s.t.getTime()) < DAY_MS);
  if (!clean.length) return 0;
  await JourneySession.updateOne({ user: user._id, session }, { $push: { steps: { $each: clean, $slice: -1000 } }, $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  return clean.length;
}

export async function listJourneys({ email } = {}) {
  let filter = {};
  if (email) {
    const u = await User.findOne({ email: email.toLowerCase() }, { _id: 1 }).lean();
    if (!u) return [];
    filter = { user: u._id };
  }
  const rows = await JourneySession.aggregate([
    { $match: filter }, { $sort: { createdAt: -1 } }, { $limit: 50 },
    { $project: { user: 1, session: 1, steps: { $size: '$steps' }, first: { $min: '$steps.t' }, last: { $max: '$steps.t' } } },
    { $lookup: { from: 'users', localField: 'user', foreignField: '_id', as: 'u' } }, { $unwind: '$u' },
  ]);
  return rows.map((r) => ({ session: r.session, user: { id: String(r.user), name: r.u.name, email: r.u.email }, steps: r.steps, first: r.first, last: r.last }));
}

export async function getJourney(session) {
  const row = await JourneySession.findOne({ session }).populate('user', 'name email').lean();
  if (!row) throw new HttpError(404, 'journey_not_found', 'No journey with that id');
  return { session, user: { id: String(row.user._id), name: row.user.name, email: row.user.email }, steps: row.steps.sort((a, b) => a.t - b.t) };
}

// ---------------------------------------------------------------------------------------------
// Bulk announcements

function audienceFilter({ segment, emails = [] }, now = new Date()) {
  const base = { disabledAt: null };
  switch (segment) {
    case 'active7': return { ...base, lastActiveAt: { $gte: new Date(now - 7 * DAY_MS) } };
    case 'inactive14': return { ...base, $or: [{ lastActiveAt: null }, { lastActiveAt: { $lt: new Date(now - 14 * DAY_MS) } }] };
    case 'new7': return { ...base, createdAt: { $gte: new Date(now - 7 * DAY_MS) } };
    case 'admins': return { ...base, role: 'admin' };
    case 'emails': return { ...base, email: { $in: emails.map((e) => e.toLowerCase()) } };
    default: return base;
  }
}

export const audienceSize = (q) => User.countDocuments(audienceFilter(q));

const serializeAnnouncement = (a) => ({
  id: String(a._id), title: a.title, body: a.body, url: a.url, segment: a.segment, emails: a.emails, status: a.status,
  sendAt: a.sendAt, sentAt: a.sentAt, sentCount: a.sentCount, createdAt: a.createdAt,
});

export async function createAnnouncement(admin, { title, body = '', url = '/', segment, emails = [], sendAt }) {
  if (segment === 'emails' && !emails.length) throw new HttpError(400, 'no_emails', 'Add at least one email');
  const when = sendAt ? new Date(sendAt) : new Date();
  if (when > new Date(Date.now() + 90 * DAY_MS)) throw new HttpError(400, 'too_far', 'Schedule it within 90 days');
  const a = await Announcement.create({ title, body, url, segment, emails, sendAt: when, createdBy: admin._id });
  if (when <= new Date(Date.now() + MIN)) return serializeAnnouncement(await sendAnnouncement(a._id));
  await scheduleJob('announce', when, { id: String(a._id) }, { uniqueKey: `announce:${a._id}` });
  return serializeAnnouncement(a);
}

// Sends it once (the status change makes a second run do nothing).
export async function sendAnnouncement(id) {
  const a = await Announcement.findOneAndUpdate({ _id: id, status: 'scheduled' }, { $set: { status: 'sending' } }, { returnDocument: 'after' });
  if (!a) return Announcement.findById(id).lean();
  const people = await User.find(audienceFilter(a)).lean();
  let sent = 0;
  for (let i = 0; i < people.length; i += 10) {
    const batch = people.slice(i, i + 10);
    const results = await Promise.allSettled(batch.map((u) => notify(u, { kind: 'announcement', title: `📣 ${a.title}`, body: a.body, url: a.url })));
    sent += results.filter((r) => r.status === 'fulfilled').length;
  }
  return Announcement.findByIdAndUpdate(id, { $set: { status: 'sent', sentCount: sent, sentAt: new Date() } }, { returnDocument: 'after' }).lean();
}

export async function cancelAnnouncement(id) {
  const a = await Announcement.findOneAndUpdate({ _id: id, status: 'scheduled' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' }).lean();
  if (!a) throw new HttpError(409, 'not_cancellable', 'Only scheduled announcements can be cancelled');
  await cancelJobs({ uniqueKey: `announce:${id}` });
  return serializeAnnouncement(a);
}

export async function listAnnouncements() {
  return (await Announcement.find({}).sort({ createdAt: -1 }).limit(50).lean()).map(serializeAnnouncement);
}

export async function removeAdminToolData(userId) {
  await Promise.all([JourneySession.deleteMany({ user: userId }), AbuseAlert.updateMany({ user: userId }, { $set: { user: null } })]);
}
