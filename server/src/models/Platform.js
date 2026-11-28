// Phase A foundations: site-wide settings (feature flags, announcement, maintenance), notifications
// (in-app inbox + Web Push subscriptions), timed jobs, and per-feature usage counts.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const FLAG_MODES = ['off', 'admins', 'some', 'all'];
export const ANNOUNCEMENT_LEVELS = ['info', 'warning', 'success'];

// One document (key 'site'). Flags: { featureKey: { mode, users: [ids], percent } }.
const flagSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: FLAG_MODES, default: 'all' },
    // mode 'some': these people, plus this share of everyone else (stable per person).
    users: { type: [ObjectId], default: [] },
    percent: { type: Number, min: 0, max: 100, default: 0 },
  },
  { _id: false },
);
const siteSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'site', unique: true },
    maintenance: {
      on: { type: Boolean, default: false },
      message: { type: String, trim: true, maxlength: 300, default: '' },
    },
    announcement: {
      text: { type: String, trim: true, maxlength: 300, default: '' },
      level: { type: String, enum: ANNOUNCEMENT_LEVELS, default: 'info' },
      // Changes with every new text, so a dismissed banner comes back for a new announcement.
      version: { type: Number, default: 0 },
    },
    flags: { type: Map, of: flagSchema, default: () => new Map() },
    // Phase Z2: settings admins change without a redeploy (see services/runtime.service.js).
    runtime: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true, minimize: false },
);
export const SiteSettings = mongoose.model('SiteSettings', siteSchema);

// The in-app inbox; also sent as a push to devices that allowed it. Kept for 90 days.
const notificationSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    kind: { type: String, required: true, trim: true, maxlength: 40 },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, trim: true, maxlength: 500, default: '' },
    // Where clicking it goes inside the app, e.g. /?chat=<id>. Always a path on this site.
    url: { type: String, trim: true, maxlength: 300, default: '/' },
    readAt: { type: Date, default: null },
  },
  { timestamps: true },
);
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });
export const Notification = mongoose.model('Notification', notificationSchema);

// One browser/device that allowed push notifications.
const pushSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true, index: true },
    endpoint: { type: String, required: true, unique: true, maxlength: 1000 },
    keys: {
      p256dh: { type: String, required: true, maxlength: 200 },
      auth: { type: String, required: true, maxlength: 100 },
    },
    device: { type: String, trim: true, maxlength: 200, default: '' },
    lastSuccessAt: { type: Date, default: null },
  },
  { timestamps: true },
);
export const PushSubscription = mongoose.model('PushSubscription', pushSchema);

// Timed work: run `kind` with `payload` at `runAt`. Claimed one at a time with a lock, retried
// with back-off, finished jobs removed after 30 days.
export const JOB_STATUSES = ['pending', 'running', 'done', 'failed', 'cancelled'];
const jobSchema = new mongoose.Schema(
  {
    kind: { type: String, required: true, maxlength: 60 },
    runAt: { type: Date, required: true },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    user: { type: ObjectId, ref: 'User', default: null },
    // Optional: at most one pending job per key (scheduling again replaces it).
    uniqueKey: { type: String, default: null },
    status: { type: String, enum: JOB_STATUSES, default: 'pending' },
    attempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastError: { type: String, maxlength: 500, default: '' },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ uniqueKey: 1 }, { unique: true, partialFilterExpression: { status: 'pending', uniqueKey: { $type: 'string' } } });
jobSchema.index({ finishedAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 });
export const Job = mongoose.model('Job', jobSchema);

// How often each feature is used, per IST day and person (admin "per-feature stats").
const featureUsageSchema = new mongoose.Schema(
  {
    day: { type: String, required: true },
    feature: { type: String, required: true, maxlength: 40 },
    user: { type: ObjectId, ref: 'User', required: true },
    count: { type: Number, default: 0 },
  },
  { timestamps: false },
);
featureUsageSchema.index({ day: 1, feature: 1, user: 1 }, { unique: true });
featureUsageSchema.index({ user: 1 });
export const FeatureUsage = mongoose.model('FeatureUsage', featureUsageSchema);
