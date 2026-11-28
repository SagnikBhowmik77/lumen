// Phase O: admin tools. A/B tests of prompts/personas, abuse alerts (and the failed sign-ins they
// are built from), the UI step log for journey replay (no message text), bulk announcements.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// An A/B test: each person is put in one variant (stable, from a hash of their id). A variant's
// instruction is added to the system prompt of their replies; the 👍 rate decides the winner.
// personaName '' = chats without a persona; otherwise only chats using a persona of that name.
const variantSchema = new mongoose.Schema({
  key: { type: String, enum: ['A', 'B', 'C'], required: true },
  label: { type: String, trim: true, maxlength: 60, required: true },
  instruction: { type: String, trim: true, maxlength: 1500, default: '' },
}, { _id: false });
const experimentSchema = new mongoose.Schema({
  name: { type: String, trim: true, minlength: 3, maxlength: 80, required: true },
  personaName: { type: String, trim: true, maxlength: 60, default: '' },
  variants: { type: [variantSchema], validate: (v) => v.length >= 2 && v.length <= 3 },
  status: { type: String, enum: ['running', 'stopped'], default: 'running' },
  startedAt: { type: Date, default: Date.now },
  stoppedAt: { type: Date, default: null },
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
experimentSchema.index({ status: 1, personaName: 1 });

export const ABUSE_KINDS = ['message_burst', 'api_burst', 'login_failures', 'signup_spike', 'reported_chat', 'room_spam', 'blocked_words'];
const abuseSchema = new mongoose.Schema({
  kind: { type: String, enum: ABUSE_KINDS, required: true },
  // One alert per thing per hour (kind + subject + hour).
  key: { type: String, required: true, unique: true },
  user: { type: ObjectId, ref: 'User', default: null },
  chat: { type: ObjectId, ref: 'Conversation', default: null },
  detail: { type: String, maxlength: 300, default: '' },
  count: { type: Number, default: 0 },
  status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
  resolvedBy: { type: ObjectId, ref: 'User', default: null },
}, { timestamps: true });
abuseSchema.index({ status: 1, createdAt: -1 });

// A failed password sign-in (email as typed, lower-cased). Kept one day.
const authFailureSchema = new mongoose.Schema({
  email: { type: String, maxlength: 254, required: true },
  at: { type: Date, default: Date.now },
});
authFailureSchema.index({ at: 1 }, { expireAfterSeconds: 86_400 });
authFailureSchema.index({ email: 1, at: -1 });

// UI steps from one browser tab ("session"): pages opened and buttons pressed, by their label.
// Never message text. Kept 30 days.
const stepSchema = new mongoose.Schema({
  t: { type: Date, required: true },
  type: { type: String, enum: ['page', 'click', 'error'], required: true },
  name: { type: String, maxlength: 80, default: '' },
  path: { type: String, maxlength: 120, default: '' },
}, { _id: false });
const journeySchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  session: { type: String, required: true, maxlength: 40 },
  steps: { type: [stepSchema], default: [] },
  createdAt: { type: Date, default: Date.now },
});
journeySchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 86_400 });
journeySchema.index({ session: 1, createdAt: 1 });
journeySchema.index({ user: 1, createdAt: -1 });

export const SEGMENTS = ['all', 'active7', 'inactive14', 'new7', 'admins', 'emails'];
const announcementSchema = new mongoose.Schema({
  title: { type: String, trim: true, minlength: 3, maxlength: 120, required: true },
  body: { type: String, trim: true, maxlength: 500, default: '' },
  url: { type: String, trim: true, maxlength: 300, default: '/' },
  segment: { type: String, enum: SEGMENTS, required: true },
  emails: { type: [String], default: [] },
  status: { type: String, enum: ['scheduled', 'sending', 'sent', 'cancelled'], default: 'scheduled' },
  sendAt: { type: Date, default: Date.now },
  sentCount: { type: Number, default: 0 },
  sentAt: { type: Date, default: null },
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });

export const Experiment = mongoose.model('Experiment', experimentSchema);
export const AbuseAlert = mongoose.model('AbuseAlert', abuseSchema);
export const AuthFailure = mongoose.model('AuthFailure', authFailureSchema);
export const JourneySession = mongoose.model('JourneySession', journeySchema);
export const Announcement = mongoose.model('Announcement', announcementSchema);
