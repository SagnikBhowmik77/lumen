// Bring your own Gemini key: people can add their own free key from aistudio.google.com/apikey.
// Their replies then use their own Google quota (no app daily limit). The key is checked with
// Google first, stored AES-256-GCM encrypted, and never sent back (only its last 4 characters).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { User } from '../models/index.js';

function secretKey() {
  if (config.aiKeySecret) return crypto.createHash('sha256').update(config.aiKeySecret).digest();
  if (!config.jwt.secret) throw new HttpError(503, 'not_configured', 'The server has no encryption secret set');
  return Buffer.from(crypto.hkdfSync('sha256', config.jwt.secret, 'lumen', 'own-ai-key-encryption', 32));
}

export function encryptKey(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptKey(stored) {
  const [version, iv, tag, data] = String(stored).split('.');
  if (version !== 'v1') return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null; // the secret changed: the key can no longer be read (they add it again)
  }
}

// The person's own key in plain text, or null (none, or unreadable).
export async function ownKeyFor(user) {
  if (!user?.aiKey?.last4) return null;
  const row = await User.findById(user._id).select('+aiKey.cipher').lean();
  return row?.aiKey?.cipher ? decryptKey(row.aiKey.cipher) : null;
}

const hint = (user) => (user.aiKey?.last4 ? { last4: user.aiKey.last4, addedAt: user.aiKey.addedAt } : null);

export async function setOwnKey(user, apiKey, check) {
  await check(apiKey); // throws ai_bad_key when Google refuses it
  const aiKey = { cipher: encryptKey(apiKey), last4: apiKey.slice(-4), addedAt: new Date() };
  await User.updateOne({ _id: user._id }, { $set: { aiKey } });
  user.aiKey = { last4: aiKey.last4, addedAt: aiKey.addedAt };
  return hint(user);
}

export async function removeOwnKey(user) {
  await User.updateOne({ _id: user._id }, { $set: { aiKey: { cipher: null, last4: null, addedAt: null } } });
  user.aiKey = { last4: null, addedAt: null };
}
