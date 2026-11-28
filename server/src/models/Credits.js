// Phase K: free-quota features. Extra messages people earn (helpful feedback, friends joining
// their rooms, referrals) and questions queued to be sent when the limit or the free AI quota resets.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const CREDIT_REASONS = ['welcome', 'referral', 'referred', 'feedback', 'room_invite', 'admin'];

// One line per earning. ref identifies what earned it (a message, a person), so the same thing
// never pays twice.
const creditSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true },
  reason: { type: String, enum: CREDIT_REASONS, required: true },
  ref: { type: String, default: null },
  note: { type: String, maxlength: 200, default: '' },
}, { timestamps: true });
creditSchema.index({ user: 1, createdAt: -1 });
creditSchema.index({ user: 1, reason: 1, ref: 1 }, { unique: true, partialFilterExpression: { ref: { $type: 'string' } } });

const queuedSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  chat: { type: ObjectId, ref: 'Conversation', required: true },
  content: { type: String, trim: true, maxlength: 8000, required: true },
  runAt: { type: Date, required: true },
  status: { type: String, enum: ['pending', 'sent', 'failed', 'cancelled'], default: 'pending' },
  attempts: { type: Number, default: 0 },
  reply: { type: ObjectId, ref: 'Message', default: null },
  error: { type: String, maxlength: 300, default: '' },
}, { timestamps: true });

export const CreditEntry = mongoose.model('CreditEntry', creditSchema);
export const QueuedQuestion = mongoose.model('QueuedQuestion', queuedSchema);
