import mongoose from 'mongoose';

// Sign-in tokens ended by "log out" before they expire. Each row disappears by itself once
// the token would have expired anyway.
const revokedTokenSchema = new mongoose.Schema({
  jti: { type: String, required: true },
  expiresAt: { type: Date, required: true },
});

revokedTokenSchema.index({ jti: 1 }, { unique: true });
revokedTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RevokedToken = mongoose.model('RevokedToken', revokedTokenSchema);
