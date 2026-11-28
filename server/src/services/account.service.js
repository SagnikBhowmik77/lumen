// Phase Z3: account safety and data rights.
// - Forgot password: a one-use link by email (30 min); using it signs out every device.
// - Email confirmation at sign-up (24 h link); a welcome email once confirmed.
// - Consent: terms + privacy policy accepted at sign-up and again after a policy changes; people
//   under 18 need a parent's consent (link to the parent's email, 7 days) before they can chat.
// - Account deletion with a 14-day grace period: signing in again cancels it.
// - Download my data: everything stored for the account, as one JSON file.
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { AccountToken, Conversation, Message, User } from '../models/index.js';
import { assertEmailConfigured, emailConfigured, sendTemplate, trySendTemplate } from './email.service.js';
import { page } from './runtime.service.js';
import { cancelJobs, scheduleJob } from './jobs.service.js';

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const link = (path, token) => `${config.appUrl}${path}?token=${encodeURIComponent(token)}`;

async function makeToken(user, kind, minutes, email = '') {
  const raw = crypto.randomBytes(32).toString('base64url');
  // One live link per person and kind: a new request replaces the old one.
  await AccountToken.deleteMany({ user: user._id, kind });
  await AccountToken.create({ user: user._id, kind, hash: sha(raw), email, expiresAt: new Date(Date.now() + minutes * 60_000) });
  return raw;
}
async function useToken(kind, raw) {
  const row = await AccountToken.findOneAndDelete({ kind, hash: sha(raw), expiresAt: { $gt: new Date() } });
  if (!row) throw new HttpError(400, 'link_expired', 'This link has expired or was already used. Ask for a new one.');
  return row;
}

// ---------------------------------------------------------------------------------------------
// Password reset

// Always the same answer, so nobody can find out which emails have accounts.
export async function forgotPassword(email) {
  assertEmailConfigured();
  const user = await User.findOne({ email: String(email).toLowerCase() });
  if (user && !user.disabledAt) {
    const token = await makeToken(user, 'reset', 30);
    await sendTemplate('reset', user, { name: user.name, link: link('/reset-password', token) });
  }
  return { sent: true };
}

export async function resetPassword(token, password) {
  const row = await useToken('reset', token);
  const user = await User.findById(row.user).select('+tokenVersion');
  if (!user || user.disabledAt) throw new HttpError(400, 'link_expired', 'This link has expired or was already used. Ask for a new one.');
  user.passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  user.passwordSet = true;
  user.tokenVersion += 1; // signs out every device
  // Proving you own the email also confirms it.
  if (!user.emailVerifiedAt) user.emailVerifiedAt = new Date();
  await user.save();
  return { reset: true };
}

// ---------------------------------------------------------------------------------------------
// Email confirmation

export async function sendVerification(user) {
  if (!emailConfigured() || user.emailVerifiedAt) return false;
  const token = await makeToken(user, 'verify', 24 * 60);
  return trySendTemplate('verify', user, { name: user.name, link: link('/verify-email', token) });
}

export async function resendVerification(user) {
  assertEmailConfigured();
  if (user.emailVerifiedAt) return { alreadyVerified: true };
  const token = await makeToken(user, 'verify', 24 * 60);
  await sendTemplate('verify', user, { name: user.name, link: link('/verify-email', token) });
  return { sent: true };
}

export async function verifyEmail(token) {
  const row = await useToken('verify', token);
  const user = await User.findById(row.user);
  if (!user) throw new HttpError(400, 'link_expired', 'This link has expired or was already used.');
  const first = !user.emailVerifiedAt;
  user.emailVerifiedAt = user.emailVerifiedAt ?? new Date();
  await user.save();
  if (first) await trySendTemplate('welcome', user, { name: user.name, link: config.appUrl });
  return { verified: true };
}

// ---------------------------------------------------------------------------------------------
// Consent (terms + privacy policy, and a parent's consent for under-18s)

// The newest change to either legal page: consent given before it is asked for again.
export function policyVersion() {
  const dates = ['privacy', 'terms'].map((s) => page(s)?.updatedAt).filter(Boolean).map((d) => new Date(d).getTime());
  return dates.length ? new Date(Math.max(...dates)) : null;
}

export function consentState(user) {
  const c = user.consent ?? {};
  const version = policyVersion();
  const needed = !c.at || Boolean(version && new Date(c.at) < version);
  const parentPending = c.adult === false && !c.parentConsentAt;
  return { needed, parentPending, adult: c.adult ?? null, at: c.at ?? null, policyUpdatedAt: version };
}

// Recorded at sign-up, or later (existing accounts, or after the policy changed).
export async function recordConsent(user, { terms, privacy, adult, parentEmail }) {
  if (!terms || !privacy) throw new HttpError(400, 'consent_required', 'Please accept the terms and the privacy policy to use Lumen.', [{ field: 'consent', message: 'Required' }]);
  const set = { 'consent.at': new Date(), 'consent.adult': adult !== false };
  if (adult === false) {
    const parent = String(parentEmail ?? '').trim().toLowerCase();
    if (!parent) throw new HttpError(400, 'parent_email_required', 'Under 18: enter a parent or guardian\'s email so they can agree for you.', [{ field: 'parentEmail', message: 'Required' }]);
    if (parent === user.email) throw new HttpError(400, 'parent_email_same', 'Use a parent or guardian\'s own email, not yours.', [{ field: 'parentEmail', message: 'Must be a parent\'s email' }]);
    if (!emailConfigured()) throw new HttpError(503, 'parent_consent_unavailable', 'Accounts for people under 18 need a parent\'s consent by email, which is not set up on this server yet. A parent can sign up and link your account from Settings → Family & class.');
    if (!user.consent?.parentConsentAt || user.consent.parentEmail !== parent) {
      set['consent.parentEmail'] = parent;
      set['consent.parentConsentAt'] = null;
      const token = await makeToken(user, 'parent', 7 * 24 * 60, parent);
      await sendTemplate('parent', { email: parent }, { name: user.name.split(' ')[0], link: link('/parent-consent', token), privacyLink: `${config.appUrl}/privacy` });
    }
  }
  return User.findByIdAndUpdate(user._id, { $set: set }, { returnDocument: 'after' });
}

// What the parent sees before agreeing (the child's first name only).
export async function previewParentConsent(token) {
  const row = await AccountToken.findOne({ kind: 'parent', hash: sha(token), expiresAt: { $gt: new Date() } }).lean();
  if (!row) throw new HttpError(400, 'link_expired', 'This link has expired or was already used.');
  const child = await User.findById(row.user, { name: 1 }).lean();
  if (!child) throw new HttpError(400, 'link_expired', 'This account no longer exists.');
  return { childName: child.name.split(' ')[0] };
}

export async function giveParentConsent(token) {
  const row = await useToken('parent', token);
  const child = await User.findByIdAndUpdate(row.user, { $set: { 'consent.parentConsentAt': new Date() } }, { returnDocument: 'after' });
  if (!child) throw new HttpError(400, 'link_expired', 'This account no longer exists.');
  const { notify } = await import('./notification.service.js');
  await notify(child._id, { kind: 'guardian', title: 'Your parent agreed: you can use Lumen now', url: '/' });
  return { approved: true, childName: child.name.split(' ')[0] };
}

// Chatting needs consent (when required on this server) and, for under-18s, a parent's consent.
export function assertConsent(user) {
  if (!config.requireConsent) return;
  const s = consentState(user);
  if (s.needed) throw new HttpError(403, 'consent_required', 'Please accept the terms and privacy policy first.');
  if (s.parentPending) throw new HttpError(403, 'parent_consent_pending', 'Waiting for your parent or guardian to agree. We emailed them a link.');
}

// ---------------------------------------------------------------------------------------------
// Deletion with a grace period

export async function scheduleDeletion(user, now = new Date()) {
  const deleteAt = new Date(now.getTime() + config.deletionGraceDays * 86_400_000);
  await User.updateOne({ _id: user._id }, { $set: { 'deletion.requestedAt': now, 'deletion.deleteAt': deleteAt }, $inc: { tokenVersion: 1 } });
  await scheduleJob('account-delete', deleteAt, { userId: String(user._id) }, { user: user._id, uniqueKey: `delete:${user._id}` });
  const date = deleteAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: config.timeZone });
  await trySendTemplate('deletion', user, { name: user.name, date, link: `${config.appUrl}/login` });
  return { scheduled: true, deleteAt };
}

// Signing in during the grace period keeps the account.
export async function cancelDeletion(user) {
  if (!user.deletion?.deleteAt) return false;
  await User.updateOne({ _id: user._id }, { $unset: { deletion: 1 } });
  await cancelJobs({ uniqueKey: `delete:${user._id}` });
  user.deletion = undefined;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Download my data

const SECRET = /hash|cipher|secret|token|vector|embedding|^keys$|^endpoint$/i;
function clean(v) {
  if (v === null || v === undefined || typeof v !== 'object' || v instanceof Date) return v;
  if (v instanceof mongoose.Types.ObjectId) return String(v);
  if (Buffer.isBuffer(v) || v._bsontype) return undefined;
  if (Array.isArray(v)) return v.map(clean);
  return Object.fromEntries(Object.entries(v).filter(([k]) => !SECRET.test(k) && k !== '__v').map(([k, x]) => [k === '_id' ? 'id' : k, clean(x)]));
}
const SKIP = new Set(['User', 'Conversation', 'Message', 'RevokedToken', 'AccountToken', 'DocumentChunk', 'QuestionVector', 'ChatVector', 'AuthFailure', 'ResponseCache', 'Job']);

export async function exportData(user) {
  const out = { exportedAt: new Date().toISOString(), note: 'Everything stored for your account. Passwords, keys and AI search vectors are left out.' };
  out.account = clean(await User.findById(user._id).lean());
  const chats = await Conversation.find({ $or: [{ owner: user._id }, { 'room.members.user': user._id }] }).lean();
  const ids = chats.map((c) => c._id);
  const messages = await Message.find({ conversation: { $in: ids } }, { role: 1, content: 1, conversation: 1, author: 1, createdAt: 1, attachments: 1 }).sort({ createdAt: 1 }).lean();
  const byChat = new Map(ids.map((id) => [String(id), []]));
  for (const m of messages) {
    byChat.get(String(m.conversation))?.push({ role: m.role, mine: String(m.author) === String(user._id), content: m.content, at: m.createdAt, attachments: (m.attachments ?? []).map((a) => a.name) });
  }
  // In other people's rooms, only my own messages and the AI's replies.
  out.chats = chats.map((c) => {
    const mine = String(c.owner) === String(user._id);
    return { id: String(c._id), title: c.title, category: c.category, createdAt: c.createdAt, mine, messages: (byChat.get(String(c._id)) ?? []).filter((m) => mine || m.mine || m.role === 'assistant') };
  });
  for (const [name, Model] of Object.entries(mongoose.models)) {
    if (SKIP.has(name)) continue;
    const field = ['user', 'owner'].find((f) => Model.schema.path(f));
    if (!field) continue;
    const docs = await Model.find({ [field]: user._id }).limit(5000).lean();
    if (docs.length) out[name] = clean(docs);
  }
  return out;
}

// What the app shows: consent needed, email confirmed, email available, deletion scheduled.
export async function accountState(user) {
  return {
    consent: consentState(user),
    emailVerified: Boolean(user.emailVerifiedAt),
    emailService: emailConfigured(),
    requireConsent: config.requireConsent,
    deletion: user.deletion?.deleteAt ? { deleteAt: user.deletion.deleteAt } : null,
  };
}
