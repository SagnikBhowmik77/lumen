// Phase L: accounts, security and safety.
//   Sessions: every sign-in is a session (browser, OS, device); people see them all and can sign
//   one device out (or all others). A sign-in from a new browser/OS sends a login alert.
//   Two-factor sign-in with an authenticator app (TOTP, RFC 6238, built on node:crypto), with
//   one-time recovery codes; after the password a 5-minute ticket waits for the code.
//   Passkeys (WebAuthn via @simplewebauthn/server).
//   Content filter levels (standard / strict / kids), set by the person, or locked by a parent or
//   teacher who manages the account (they set the level and the daily limit; they never see chats).
//   Report a reply: goes to the admins (and the guardian is told that a report was made).
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import QRCode from 'qrcode';
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { HttpError } from '../errors.js';
import { AuthChallenge, GuardianInvite, Message, Passkey, Report, Session, Usage, User } from '../models/index.js';
import { encryptKey, decryptKey } from './aiKey.service.js';
import { notify } from './notification.service.js';

const DAY_MS = 86_400_000;
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------------------------------------------------------------------------------------------
// Sessions

export function parseUserAgent(ua = '') {
  const s = String(ua);
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /SamsungBrowser/.test(s) ? 'Samsung Internet'
    : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : /node|undici|curl|postman/i.test(s) ? 'App or script' : 'Browser';
  const os = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad|iPod/.test(s) ? 'iOS' : /Mac OS X|Macintosh/.test(s) ? 'macOS'
    : /CrOS/.test(s) ? 'ChromeOS' : /Linux/.test(s) ? 'Linux' : 'Unknown';
  const deviceType = /iPad|Tablet/.test(s) ? 'tablet' : /Mobi|Android|iPhone/.test(s) ? 'mobile' : 'desktop';
  return { browser, os, deviceType };
}

// After a token is made: the session row, and a login alert for a browser/OS not seen before.
export async function recordSession(user, token, { userAgent = '', method = 'password' } = {}) {
  const claims = jwt.decode(token);
  const device = parseUserAgent(userAgent);
  const seenBefore = await Session.exists({ user: user._id, browser: device.browser, os: device.os });
  const hadAny = await Session.exists({ user: user._id });
  await Session.create({ user: user._id, jti: claims.jti, ...device, method, expiresAt: new Date(claims.exp * 1000) });
  const alerts = user.settings?.loginAlerts !== false;
  if (alerts && hadAny && !seenBefore && method !== 'register') {
    await notify(user._id, {
      kind: 'security',
      title: `🔐 New sign-in: ${device.browser} on ${device.os}`,
      body: `At ${new Date().toLocaleString('en-IN', { timeZone: config.timeZone, dateStyle: 'medium', timeStyle: 'short' })}. Not you? Sign that device out in Settings → Security and change your password.`,
      url: '/?settings=security',
    });
    // Phase Z3: and by email, to a confirmed address.
    if (user.emailVerifiedAt) {
      const { trySendTemplate } = await import('./email.service.js');
      await trySendTemplate('loginAlert', user, { name: user.name, device: `${device.browser} on ${device.os}`, time: new Date().toLocaleString('en-IN', { timeZone: config.timeZone, dateStyle: 'medium', timeStyle: 'short' }), link: `${config.appUrl}/?settings=security` });
    }
  }
}

// Called on every request with a token. Older tokens (from before sessions) have no row and stay valid.
export async function checkSession(claims) {
  const s = await Session.findOne({ jti: claims.jti }, { revokedAt: 1, lastSeenAt: 1 }).lean();
  if (!s) return;
  if (s.revokedAt) throw new HttpError(401, 'session_revoked', 'This device was signed out. Please log in again.');
  if (Date.now() - new Date(s.lastSeenAt).getTime() > 5 * 60_000) Session.updateOne({ _id: s._id }, { $set: { lastSeenAt: new Date() } }).catch(() => {});
}

export async function listSessions(user, currentJti) {
  const rows = await Session.find({ user: user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1 }).lean();
  return rows.map((s) => ({
    id: String(s._id), browser: s.browser, os: s.os, deviceType: s.deviceType, method: s.method,
    signedInAt: s.createdAt, lastSeenAt: s.lastSeenAt, current: s.jti === currentJti,
  }));
}

async function disconnect(jtis) {
  const { disconnectSessions } = await import('../realtime.js');
  disconnectSessions?.(jtis);
}

export async function revokeSession(user, id) {
  const s = await Session.findOneAndUpdate({ _id: id, user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  if (!s) throw new HttpError(404, 'session_not_found', 'That device is not signed in');
  await disconnect([s.jti]);
}

export async function revokeOtherSessions(user, currentJti) {
  const others = await Session.find({ user: user._id, revokedAt: null, jti: { $ne: currentJti } }, { jti: 1 }).lean();
  await Session.updateMany({ _id: { $in: others.map((o) => o._id) } }, { $set: { revokedAt: new Date() } });
  await disconnect(others.map((o) => o.jti));
  return { signedOut: others.length };
}

// ---------------------------------------------------------------------------------------------
// Two-factor sign-in (TOTP)

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(str) {
  let bits = 0; let value = 0; const out = [];
  for (const ch of String(str).toUpperCase().replace(/[\s=]/g, '')) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}
export function totp(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
export const stepAt = (ms = Date.now()) => Math.floor(ms / 30_000);

// The step a code matches (now, or 30 s either side for clock drift), or null.
function matchStep(secret, code, now = Date.now()) {
  const c = String(code).replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  for (const d of [0, -1, 1]) {
    const st = stepAt(now) + d;
    if (crypto.timingSafeEqual(Buffer.from(totp(secret, st)), Buffer.from(c))) return st;
  }
  return null;
}

export async function startTwoFactor(user) {
  const fresh = await User.findById(user._id).select('+twoFactor.secretCipher');
  if (fresh.twoFactor?.enabled) throw new HttpError(409, 'already_on', 'Two-factor sign-in is already on');
  const secret = base32Encode(crypto.randomBytes(20));
  fresh.twoFactor = { ...(fresh.twoFactor?.toObject?.() ?? {}), pendingCipher: encryptKey(secret), enabled: false };
  await fresh.save();
  const uri = `otpauth://totp/${encodeURIComponent(`Lumen:${user.email}`)}?secret=${secret}&issuer=Lumen&algorithm=SHA1&digits=6&period=30`;
  return { secret, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
}

const newRecoveryCodes = () => Array.from({ length: 8 }, () => {
  const s = base32Encode(crypto.randomBytes(5)).toLowerCase();
  return `${s.slice(0, 4)}-${s.slice(4, 8)}`;
});

export async function confirmTwoFactor(user, code) {
  const fresh = await User.findById(user._id).select('+twoFactor.pendingCipher +twoFactor.secretCipher');
  const secret = fresh.twoFactor?.pendingCipher ? decryptKey(fresh.twoFactor.pendingCipher) : null;
  if (!secret) throw new HttpError(400, 'not_started', 'Start setting up two-factor sign-in first');
  const step = matchStep(secret, code);
  if (step === null) throw new HttpError(400, 'wrong_code', 'That code is not right. Check the time on your phone and try the newest code.');
  const codes = newRecoveryCodes();
  fresh.twoFactor = { enabled: true, secretCipher: fresh.twoFactor.pendingCipher, pendingCipher: null, lastStep: step, enabledAt: new Date(), recoveryHashes: codes.map(sha256) };
  await fresh.save();
  return { recoveryCodes: codes };
}

// A code from the app, or one of the recovery codes (each works once).
export async function checkSecondFactor(userId, code) {
  const fresh = await User.findById(userId).select('+twoFactor.secretCipher +twoFactor.recoveryHashes');
  if (!fresh?.twoFactor?.enabled) return true;
  const c = String(code ?? '').trim().toLowerCase();
  if (/^[a-z2-7]{4}-[a-z2-7]{4}$/.test(c)) {
    const r = await User.updateOne({ _id: userId, 'twoFactor.recoveryHashes': sha256(c) }, { $pull: { 'twoFactor.recoveryHashes': sha256(c) } });
    return r.modifiedCount === 1;
  }
  const step = matchStep(decryptKey(fresh.twoFactor.secretCipher), c);
  // Each code works once: never a step at or before the last one used.
  if (step === null || step <= (fresh.twoFactor.lastStep ?? -1)) return false;
  await User.updateOne({ _id: userId }, { $set: { 'twoFactor.lastStep': step } });
  return true;
}

export async function disableTwoFactor(user, code) {
  if (!(await checkSecondFactor(user._id, code))) throw new HttpError(400, 'wrong_code', 'That code is not right');
  await User.updateOne({ _id: user._id }, { $set: { twoFactor: { enabled: false } } });
}

export const twoFactorTicket = (user) => jwt.sign({ purpose: '2fa', tv: user.tokenVersion ?? 0 }, config.jwt.secret, {
  algorithm: 'HS256', subject: String(user._id), expiresIn: '5m', issuer: config.jwt.issuer,
});

export async function readTicket(ticket) {
  let claims;
  try {
    claims = jwt.verify(ticket, config.jwt.secret, { algorithms: ['HS256'], issuer: config.jwt.issuer });
  } catch {
    throw new HttpError(401, 'ticket_expired', 'That took too long. Sign in again.');
  }
  if (claims.purpose !== '2fa') throw new HttpError(401, 'ticket_expired', 'Sign in again');
  const user = await User.findById(claims.sub).select('+tokenVersion');
  if (!user || user.tokenVersion !== claims.tv) throw new HttpError(401, 'ticket_expired', 'Sign in again');
  return user;
}

// ---------------------------------------------------------------------------------------------
// Passkeys

const rp = () => ({ id: new URL(config.appUrl).hostname, origin: config.appUrl, name: 'Lumen' });
const toB64u = (buf) => Buffer.from(buf).toString('base64url');

async function newChallenge(purpose, challenge, user = null) {
  const c = await AuthChallenge.create({ challenge, purpose, user: user?._id ?? null, expiresAt: new Date(Date.now() + 5 * 60_000) });
  return String(c._id);
}
async function takeChallenge(id, purpose, user = null) {
  const c = await AuthChallenge.findOneAndDelete({ _id: id, purpose, ...(user && { user: user._id }), expiresAt: { $gt: new Date() } }).lean();
  if (!c) throw new HttpError(400, 'challenge_expired', 'That took too long. Try again.');
  return c.challenge;
}

export async function passkeyRegisterOptions(user) {
  const existing = await Passkey.find({ user: user._id }, { credentialId: 1, transports: 1 }).lean();
  if (existing.length >= 10) throw new HttpError(409, 'too_many_passkeys', 'You can have up to 10 passkeys');
  const options = await generateRegistrationOptions({
    rpName: rp().name, rpID: rp().id, userName: user.email, userDisplayName: user.name,
    userID: new Uint8Array(Buffer.from(String(user._id), 'hex')),
    attestationType: 'none',
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  });
  return { challengeId: await newChallenge('passkey-register', options.challenge, user), options };
}

export async function passkeyRegister(user, { challengeId, response, name }) {
  const expectedChallenge = await takeChallenge(challengeId, 'passkey-register', user);
  let v;
  try {
    v = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: rp().origin, expectedRPID: rp().id, requireUserVerification: false });
  } catch (err) {
    throw new HttpError(400, 'passkey_failed', `The passkey could not be checked: ${err.message}`);
  }
  if (!v.verified) throw new HttpError(400, 'passkey_failed', 'The passkey could not be checked');
  const { credential, credentialBackedUp } = v.registrationInfo;
  const p = await Passkey.create({
    user: user._id, credentialId: credential.id, publicKey: Buffer.from(credential.publicKey), counter: credential.counter,
    transports: credential.transports ?? [], backedUp: credentialBackedUp, name: (name || `Passkey ${new Date().toLocaleDateString('en-IN')}`).slice(0, 60),
  });
  return serializePasskey(p);
}

const serializePasskey = (p) => ({ id: String(p._id), name: p.name, createdAt: p.createdAt, lastUsedAt: p.lastUsedAt, backedUp: p.backedUp });
export async function listPasskeys(user) { return (await Passkey.find({ user: user._id }).sort({ createdAt: 1 }).lean()).map(serializePasskey); }
export async function deletePasskey(user, id) {
  const r = await Passkey.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'passkey_not_found', 'That passkey does not exist');
}

export async function passkeyLoginOptions() {
  const options = await generateAuthenticationOptions({ rpID: rp().id, userVerification: 'preferred', allowCredentials: [] });
  return { challengeId: await newChallenge('passkey-login', options.challenge), options };
}

// A passkey proves who it is: no password and no second factor needed.
export async function passkeyLogin({ challengeId, response }) {
  const expectedChallenge = await takeChallenge(challengeId, 'passkey-login');
  const p = await Passkey.findOne({ credentialId: response?.id });
  if (!p) throw new HttpError(401, 'unknown_passkey', 'This passkey is not linked to a Lumen account');
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response, expectedChallenge, expectedOrigin: rp().origin, expectedRPID: rp().id, requireUserVerification: false,
      credential: { id: p.credentialId, publicKey: new Uint8Array(p.publicKey), counter: p.counter, transports: p.transports },
    });
  } catch (err) {
    throw new HttpError(401, 'passkey_failed', `The passkey could not be checked: ${err.message}`);
  }
  if (!v.verified) throw new HttpError(401, 'passkey_failed', 'The passkey could not be checked');
  p.counter = v.authenticationInfo.newCounter;
  p.lastUsedAt = new Date();
  await p.save();
  const user = await User.findById(p.user).select('+tokenVersion');
  if (!user) throw new HttpError(401, 'unknown_passkey', 'This passkey is not linked to a Lumen account');
  if (user.disabledAt) throw new HttpError(403, 'account_disabled', 'This account has been disabled by an admin');
  return user;
}
export const __b64u = toB64u;

// ---------------------------------------------------------------------------------------------
// Content filter levels

export const FILTERS = ['standard', 'strict', 'kids'];
const FILTER_RULES = {
  strict: 'CONTENT FILTER: STRICT. Keep everything suitable for a general audience: no sexual content, no graphic violence or gore, '
    + 'no instructions for drugs, weapons, hacking or self-harm, no profanity. Decline politely and offer a safe alternative.',
  kids: 'CONTENT FILTER: KIDS (under 13). Talk like a kind teacher for children: simple words, short answers, positive. Nothing scary, '
    + 'violent, sexual, or about drugs, alcohol, gambling or dating; no links to outside websites; never ask for personal details '
    + '(address, school, phone, photos). If asked about something unsuitable, gently suggest asking a parent or teacher. If the child '
    + 'seems upset or unsafe, or says someone is hurting them, kindly tell them to talk to a trusted adult straight away.',
};
// Phase W: kids mode always uses the kids filter, whatever the setting says.
export const contentFilterOf = (user) => (user.settings?.special?.mode === 'kids' ? 'kids' : FILTERS.includes(user.settings?.contentFilter) ? user.settings.contentFilter : 'standard');
export function filterRule(user) {
  const level = contentFilterOf(user);
  return level === 'standard' ? null : { level, rule: FILTER_RULES[level], note: `Content filter: ${level}${user.guardian ? ` (set by your ${user.guardianRole ?? 'guardian'})` : ''}` };
}

// ---------------------------------------------------------------------------------------------
// Parent / teacher managed accounts

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export async function createGuardianInvite(guardian, role) {
  if (guardian.guardian) throw new HttpError(403, 'managed_account', 'A managed account cannot manage others');
  if (await User.countDocuments({ guardian: guardian._id }) >= 60) throw new HttpError(409, 'too_many', 'You can manage up to 60 accounts');
  const code = [...crypto.randomBytes(8)].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
  await GuardianInvite.create({ guardian: guardian._id, role, codeHash: sha256(code), expiresAt: new Date(Date.now() + DAY_MS) });
  return { code, role, expiresAt: new Date(Date.now() + DAY_MS) };
}

export async function acceptGuardian(user, code) {
  if (user.guardian) throw new HttpError(409, 'already_managed', 'This account is already managed');
  const inv = await GuardianInvite.findOne({ codeHash: sha256(String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')), expiresAt: { $gt: new Date() } }).lean();
  if (!inv) throw new HttpError(404, 'code_invalid', 'That code is not valid any more. Ask for a new one.');
  if (String(inv.guardian) === String(user._id)) throw new HttpError(400, 'own_code', 'You cannot manage your own account');
  const guardian = await User.findById(inv.guardian, { name: 1 }).lean();
  if (!guardian) throw new HttpError(404, 'code_invalid', 'That code is not valid any more');
  const filter = contentFilterOf(user) === 'standard' ? 'strict' : contentFilterOf(user);
  await User.updateOne({ _id: user._id }, { $set: { guardian: inv.guardian, guardianRole: inv.role, guardianSince: new Date(), 'settings.contentFilter': filter } });
  await GuardianInvite.deleteOne({ _id: inv._id });
  await notify(inv.guardian, { kind: 'guardian', title: `👪 ${user.name} is now linked to you`, body: 'Set their content filter and daily limit in Settings → Family & class.', url: '/?settings=family' });
  return { guardian: { name: guardian.name, role: inv.role } };
}

export async function managedAccounts(guardian) {
  const kids = await User.find({ guardian: guardian._id }, { name: 1, email: 1, settings: 1, dailyMessageLimit: 1, guardianRole: 1, guardianSince: 1, lastActiveAt: 1 }).lean();
  const day = dayIn(new Date(), config.timeZone);
  const usage = new Map((await Usage.find({ user: { $in: kids.map((k) => k._id) }, day }).lean()).map((u) => [String(u.user), u.messages]));
  const reports = new Map((await Report.aggregate([{ $match: { reporter: { $in: kids.map((k) => k._id) } } }, { $group: { _id: '$reporter', n: { $sum: 1 } } }])).map((r) => [String(r._id), r.n]));
  return kids.map((k) => ({
    id: String(k._id), name: k.name, email: k.email, role: k.guardianRole, since: k.guardianSince, lastActiveAt: k.lastActiveAt,
    contentFilter: contentFilterOf(k), dailyMessageLimit: k.dailyMessageLimit ?? null, messagesToday: usage.get(String(k._id)) ?? 0,
    reports: reports.get(String(k._id)) ?? 0,
    kidsMode: k.settings?.special?.mode === 'kids', kidsModeBy: k.settings?.special?.mode === 'kids' ? k.settings.special.kidsBy ?? 'self' : null,
  }));
}

export async function updateManaged(guardian, id, { contentFilter, dailyMessageLimit, kidsMode }) {
  const $set = {};
  if (contentFilter !== undefined) $set['settings.contentFilter'] = contentFilter;
  if (dailyMessageLimit !== undefined) $set.dailyMessageLimit = dailyMessageLimit;
  const r = await User.updateOne({ _id: id, guardian: guardian._id }, { $set });
  if (!r.matchedCount) throw new HttpError(404, 'not_managed', 'You do not manage that account');
  // Phase W: the parent / teacher switches kids mode (then only they can switch it off).
  if (kidsMode !== undefined) { const { setKidsByGuardian } = await import('./special.service.js'); await setKidsByGuardian(id, kidsMode); }
  return (await managedAccounts(guardian)).find((k) => k.id === String(id));
}

export async function unlinkManaged(guardian, id) {
  const r = await User.updateOne({ _id: id, guardian: guardian._id }, { $set: { guardian: null, guardianRole: null, guardianSince: null } });
  if (!r.matchedCount) throw new HttpError(404, 'not_managed', 'You do not manage that account');
  await notify(id, { kind: 'guardian', title: 'Your account is no longer managed', body: 'You can now change your own content filter.', url: '/' });
}

export async function guardianInfo(user) {
  if (!user.guardian) return null;
  const g = await User.findById(user.guardian, { name: 1 }).lean();
  return g ? { name: g.name, role: user.guardianRole } : null;
}

// ---------------------------------------------------------------------------------------------
// Report a reply

export async function reportReply(user, chatId, messageId, { reason, note = '' }) {
  const { loadChat } = await import('./chat.service.js');
  const chat = await loadChat(user, chatId);
  const m = await Message.findOne({ _id: messageId, conversation: chat._id }, { role: 1, content: 1 }).lean();
  if (!m) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  if (m.role !== 'assistant') throw new HttpError(400, 'not_a_reply', 'Only replies from Lumen can be reported');
  try {
    await Report.create({ reporter: user._id, chat: chat._id, message: m._id, reason, note, excerpt: m.content.slice(0, 4000) });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'already_reported', 'You already reported this reply. Thank you.');
    throw err;
  }
  const admins = await User.find({ role: 'admin' }, { _id: 1 }).lean();
  await Promise.all(admins.map((a) => notify(a._id, { kind: 'report', title: `🚩 A reply was reported (${reason})`, body: note.slice(0, 120), url: '/admin?tab=reports' })));
  if (user.guardian) await notify(user.guardian, { kind: 'guardian', title: `🚩 ${user.name} reported a reply as ${reason}`, body: 'The team will review it. Chats stay private to them.', url: '/?settings=family' });
  return { reported: true };
}

export async function listReports({ status = 'open' } = {}) {
  const rows = await Report.find(status === 'all' ? {} : { status }).sort({ createdAt: -1 }).limit(100).populate('reporter', 'name email').lean();
  return rows.map((r) => ({
    id: String(r._id), reason: r.reason, note: r.note, excerpt: r.excerpt, status: r.status, adminNote: r.adminNote,
    reporter: r.reporter ? { name: r.reporter.name, email: r.reporter.email } : null, chatId: String(r.chat), messageId: String(r.message), createdAt: r.createdAt,
  }));
}

export async function resolveReport(admin, id, { status, adminNote = '' }) {
  const r = await Report.findByIdAndUpdate(id, { $set: { status, adminNote, resolvedBy: admin._id } }, { returnDocument: 'after' });
  if (!r) throw new HttpError(404, 'report_not_found', 'That report does not exist');
  return { id: String(r._id), status: r.status };
}

export async function removeSecurityData(userId) {
  await Promise.all([Session.deleteMany({ user: userId }), Passkey.deleteMany({ user: userId }), GuardianInvite.deleteMany({ guardian: userId }), Report.deleteMany({ reporter: userId })]);
  await User.updateMany({ guardian: userId }, { $set: { guardian: null, guardianRole: null, guardianSince: null } });
}
