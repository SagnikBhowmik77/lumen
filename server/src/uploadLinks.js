// Signed links for uploaded files: /api/uploads/<id>?exp=…&sig=… works for a day without the login
// token (so <img> tags can show it). Kept apart from upload.service so models can use it too.
import crypto from 'node:crypto';
import { config } from './config.js';

const LINK_HOURS = 24;

function signingKey() {
  return crypto.createHash('sha256').update(`lumen-uploads:${config.jwt.secret ?? ''}`).digest();
}
const sign = (id, exp) => crypto.createHmac('sha256', signingKey()).update(`${id}.${exp}`).digest('base64url');

export function signedUrl(id) {
  const exp = Math.floor(Date.now() / 1000) + LINK_HOURS * 3600;
  return `/api/uploads/${id}?exp=${exp}&sig=${sign(String(id), exp)}`;
}

export function checkSignature(id, exp, sig) {
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const expected = Buffer.from(sign(String(id), Number(exp)));
  const given = Buffer.from(String(sig));
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}
