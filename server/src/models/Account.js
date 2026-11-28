// Phase Z3: one-use links sent by email: password reset (30 min), email confirmation (24 h) and a
// parent's consent for a child's account (7 days). Only a SHA-256 hash of the token is stored; rows
// delete themselves when they expire.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

export const ACCOUNT_TOKEN_KINDS = ['reset', 'verify', 'parent'];

const accountTokenSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ACCOUNT_TOKEN_KINDS, required: true },
  hash: { type: String, required: true, unique: true },
  // For parent consent: where the link went.
  email: { type: String, maxlength: 254, default: '' },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
accountTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AccountToken = mongoose.model('AccountToken', accountTokenSchema);
