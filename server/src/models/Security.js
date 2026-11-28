// Phase L: accounts, security and safety. Sign-in sessions (one per device), passkeys, short-lived
// WebAuthn challenges, parent/teacher invite codes, and reports about replies.
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

// One per sign-in. The token's id (jti) finds it; revoking it signs that device out at once.
const sessionSchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  jti: { type: String, required: true, unique: true },
  browser: { type: String, maxlength: 40, default: 'Browser' },
  os: { type: String, maxlength: 40, default: 'Unknown' },
  deviceType: { type: String, enum: ['desktop', 'mobile', 'tablet'], default: 'desktop' },
  method: { type: String, enum: ['password', 'passkey', 'google', 'github', 'register', 'password-change'], default: 'password' },
  lastSeenAt: { type: Date, default: Date.now },
  revokedAt: { type: Date, default: null },
  // When the token itself expires; the row removes itself then.
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const passkeySchema = new mongoose.Schema({
  user: { type: ObjectId, ref: 'User', required: true, index: true },
  credentialId: { type: String, required: true, unique: true },
  publicKey: { type: Buffer, required: true },
  counter: { type: Number, default: 0 },
  transports: { type: [String], default: [] },
  name: { type: String, trim: true, maxlength: 60, default: 'Passkey' },
  backedUp: { type: Boolean, default: false },
  lastUsedAt: { type: Date, default: null },
}, { timestamps: true });

// A WebAuthn challenge, valid for 5 minutes and usable once.
const challengeSchema = new mongoose.Schema({
  challenge: { type: String, required: true },
  purpose: { type: String, enum: ['passkey-register', 'passkey-login'], required: true },
  user: { type: ObjectId, ref: 'User', default: null },
  expiresAt: { type: Date, required: true },
});
challengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// A parent or teacher's one-time code; the child/student enters it to be managed by them.
const guardianInviteSchema = new mongoose.Schema({
  guardian: { type: ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['parent', 'teacher'], required: true },
  codeHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
});
guardianInviteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const REPORT_REASONS = ['harmful', 'wrong', 'inappropriate', 'privacy', 'other'];
const reportSchema = new mongoose.Schema({
  reporter: { type: ObjectId, ref: 'User', required: true },
  chat: { type: ObjectId, ref: 'Conversation', required: true },
  message: { type: ObjectId, ref: 'Message', required: true },
  reason: { type: String, enum: REPORT_REASONS, required: true },
  note: { type: String, trim: true, maxlength: 1000, default: '' },
  // A copy of the reply as it was, so admins can review it even if the chat is deleted later.
  excerpt: { type: String, maxlength: 4000, default: '' },
  status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
  resolvedBy: { type: ObjectId, ref: 'User', default: null },
  adminNote: { type: String, maxlength: 1000, default: '' },
}, { timestamps: true });
reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ message: 1, reporter: 1 }, { unique: true });

export const Session = mongoose.model('Session', sessionSchema);
export const Passkey = mongoose.model('Passkey', passkeySchema);
export const AuthChallenge = mongoose.model('AuthChallenge', challengeSchema);
export const GuardianInvite = mongoose.model('GuardianInvite', guardianInviteSchema);
export const Report = mongoose.model('Report', reportSchema);
