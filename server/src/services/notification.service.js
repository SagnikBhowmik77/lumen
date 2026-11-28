// Notifications: an in-app inbox (live over Socket.IO) plus Web Push to every device that allowed
// it (the installable app shows them even when Lumen is closed). Push needs VAPID keys in .env.
import webpush from 'web-push';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Notification, PushSubscription, User } from '../models/index.js';
import { isEnabled } from './site.service.js';

const listeners = new Set();
// realtime.js listens: sends notification:new to the person's open tabs.
export function onNotification(fn) { listeners.add(fn); return () => listeners.delete(fn); }

const realSend = (subscription, payload, options) => webpush.sendNotification(subscription, payload, options);
let sendPush = realSend;
// Tests swap in a fake push service.
export function __setPushSender(fn) { sendPush = fn ?? realSend; }

export const pushConfigured = () => Boolean(config.push.publicKey && config.push.privateKey);

export const serializeNotification = (n) => ({
  id: String(n._id), kind: n.kind, title: n.title, body: n.body, url: n.url, read: Boolean(n.readAt), createdAt: n.createdAt,
});

// Only paths inside the app, so a notification can never send someone to another site.
const safeUrl = (url) => (typeof url === 'string' && /^\/(?![/\\])/.test(url) ? url.slice(0, 300) : '/');

// user: a User document or an id.
// Phase Z1: notification topics people can switch off. Account, security, billing and safety
// notices (anything not listed) always arrive.
export const TOPICS = {
  reminders: ['reminder', 'letter', 'habit', 'medicine', 'exam', 'india', 'automation', 'queue'],
  study: ['study', 'study-due'],
  rooms: ['recap', 'room', 'school'],
  community: ['badge', 'idea', 'credits'],
  updates: ['announcement', 'digest', 'money', 'studio', 'whats-new'],
};
export const topicOf = (kind) => Object.keys(TOPICS).find((t) => TOPICS[t].includes(kind)) ?? null;
const toMinutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
// Quiet hours in the app's time zone; "23:00 to 07:00" wraps past midnight.
export function inQuietHours(settings, now = new Date()) {
  const q = settings?.notify?.quiet;
  if (!q?.enabled) return false;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: config.timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const mins = Number(parts.find((p) => p.type === 'hour').value) * 60 + Number(parts.find((p) => p.type === 'minute').value);
  const from = toMinutes(q.from ?? '23:00'); const to = toMinutes(q.to ?? '07:00');
  return from === to ? false : from < to ? mins >= from && mins < to : mins >= from || mins < to;
}

export async function notify(user, { kind, title, body = '', url = '/' }) {
  const userDoc = user?.role ? user : await User.findById(user?._id ?? user).lean();
  if (!userDoc) return { notification: null, pushed: 0 };
  const topic = topicOf(kind);
  if (topic && userDoc.settings?.notify?.topics?.[topic] === false) return { notification: null, pushed: 0, skipped: 'topic_off' };
  const n = await Notification.create({ user: userDoc._id, kind, title: String(title).slice(0, 120), body: String(body).slice(0, 500), url: safeUrl(url) });
  const item = serializeNotification(n);
  for (const fn of listeners) fn({ userId: String(userDoc._id), notification: item });
  // Quiet hours: it waits in the inbox, but the phone is not buzzed.
  if (inQuietHours(userDoc.settings)) return { notification: item, pushed: 0, quiet: true };
  const pushed = await pushTo(userDoc, item).catch((err) => { console.warn(`Push failed: ${err.message}`); return 0; });
  return { notification: item, pushed };
}

async function pushTo(user, item) {
  if (!pushConfigured()) return 0;
  if (!(await isEnabled(user, 'push_notifications'))) return 0;
  const subs = await PushSubscription.find({ user: user._id }).lean();
  const payload = JSON.stringify({ title: item.title, body: item.body, url: item.url, id: item.id });
  const options = { vapidDetails: { subject: config.push.subject, publicKey: config.push.publicKey, privateKey: config.push.privateKey }, TTL: 24 * 3600 };
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await sendPush({ endpoint: s.endpoint, keys: s.keys }, payload, options);
      sent++;
      await PushSubscription.updateOne({ _id: s._id }, { $set: { lastSuccessAt: new Date() } });
    } catch (err) {
      // 404/410: the browser dropped this subscription (uninstalled, permission removed).
      if (err.statusCode === 404 || err.statusCode === 410) await PushSubscription.deleteOne({ _id: s._id });
      else console.warn(`Push to one device failed: ${err.statusCode ?? ''} ${err.message}`);
    }
  }));
  return sent;
}

export async function listNotifications(user, { limit = 30, before } = {}) {
  const filter = { user: user._id, ...(before && { createdAt: { $lt: new Date(before) } }) };
  const [rows, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
    Notification.countDocuments({ user: user._id, readAt: null }),
  ]);
  return { notifications: rows.map(serializeNotification), unread };
}

export async function markRead(user, { ids, all }) {
  const filter = { user: user._id, readAt: null, ...(all ? {} : { _id: { $in: ids ?? [] } }) };
  const res = await Notification.updateMany(filter, { $set: { readAt: new Date() } });
  return { marked: res.modifiedCount, unread: await Notification.countDocuments({ user: user._id, readAt: null }) };
}

export async function deleteNotification(user, id) {
  const res = await Notification.deleteOne({ _id: id, user: user._id });
  if (!res.deletedCount) throw new HttpError(404, 'notification_not_found', 'That notification does not exist');
}

// ---- Push subscriptions (one per browser/device) ----

export async function pushInfo(user) {
  return {
    configured: pushConfigured(),
    publicKey: config.push.publicKey || null,
    enabled: await isEnabled(user, 'push_notifications'),
    devices: await PushSubscription.countDocuments({ user: user._id }),
  };
}

export async function subscribe(user, { endpoint, keys, device }) {
  if (!pushConfigured()) throw new HttpError(503, 'push_not_configured', 'Push notifications are not set up on this server');
  if (!(await isEnabled(user, 'push_notifications'))) throw new HttpError(403, 'feature_off', 'Push notifications are not available right now');
  // The same browser signing in to another account moves the subscription to that account.
  await PushSubscription.updateOne(
    { endpoint },
    { $set: { user: user._id, keys, device: device ?? '' } },
    { upsert: true, runValidators: true },
  );
  return { subscribed: true, devices: await PushSubscription.countDocuments({ user: user._id }) };
}

export async function unsubscribe(user, endpoint) {
  await PushSubscription.deleteOne({ user: user._id, endpoint });
  return { devices: await PushSubscription.countDocuments({ user: user._id }) };
}
