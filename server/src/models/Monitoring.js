// Phase P: errors (server and app) grouped by kind per day, and the health samples behind the
// public status page.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const errorLogSchema = new mongoose.Schema({
  // Same error, same day = one row with a count.
  fingerprint: { type: String, required: true, unique: true },
  source: { type: String, enum: ['server', 'client'], required: true },
  message: { type: String, maxlength: 500, required: true },
  stack: { type: String, maxlength: 4000, default: '' },
  path: { type: String, maxlength: 200, default: '' },
  user: { type: ObjectId, ref: 'User', default: null },
  count: { type: Number, default: 1 },
  firstAt: { type: Date, default: Date.now },
  lastAt: { type: Date, default: Date.now },
  sentToSentry: { type: Boolean, default: false },
});
errorLogSchema.index({ lastAt: -1 });
errorLogSchema.index({ firstAt: 1 }, { expireAfterSeconds: 30 * 86_400 });

// Every 5 minutes: is the database answering, can the AI answer (some model not used up), how
// fast were replies, how many errors.
const statusSampleSchema = new mongoose.Schema({
  at: { type: Date, default: Date.now },
  api: { type: Boolean, default: true },
  db: { type: Boolean, default: true },
  ai: { type: Boolean, default: true },
  replyMs: { type: Number, default: null },
  errorCount: { type: Number, default: 0 },
});
statusSampleSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 86_400 });

export const ErrorLog = mongoose.model('ErrorLog', errorLogSchema);
export const StatusSample = mongoose.model('StatusSample', statusSampleSchema);
