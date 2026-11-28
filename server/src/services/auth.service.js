import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import {
  User, RevokedToken, Persona, Conversation, Message, Feedback, Memory, Document, DocumentChunk, Usage,
  Notification, PushSubscription, FeatureUsage, Job, Bookmark, Share, SavedPrompt, Upload, Canvas,
} from '../models/index.js';

import { checkSession, recordSession, removeSecurityData, twoFactorTicket } from './security.service.js';

export const authConfigured = () => Boolean(config.jwt.secret);

const isAdminEmail = (email) => config.adminEmails.includes(email);

// ---------------------------------------------------------------------------------------------
// Tokens: HS256 JWT { sub: user id, jti: random id, tv: tokenVersion, iss: lumen }.
// Logout revokes one jti; "log out everywhere" and password changes bump tokenVersion.

export function signToken(user) {
  return jwt.sign({ tv: user.tokenVersion ?? 0 }, config.jwt.secret, {
    algorithm: 'HS256',
    subject: String(user._id),
    jwtid: crypto.randomUUID(),
    issuer: config.jwt.issuer,
    expiresIn: config.jwt.expiresIn,
  });
}

export async function verifyToken(token) {
  let claims;
  try {
    claims = jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'], issuer: config.jwt.issuer });
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw new HttpError(401, 'token_expired', 'Your session has expired. Please log in again.');
    throw new HttpError(401, 'invalid_token', 'Please log in again');
  }
  if (await RevokedToken.exists({ jti: claims.jti })) {
    throw new HttpError(401, 'token_revoked', 'You logged out on this device. Please log in again.');
  }
  // Phase L: this device may have been signed out from another one.
  await checkSession(claims);
  const user = await User.findById(claims.sub).select('+tokenVersion');
  if (!user) throw new HttpError(401, 'invalid_token', 'This account no longer exists');
  if (user.tokenVersion !== claims.tv) {
    throw new HttpError(401, 'token_revoked', 'You were logged out everywhere. Please log in again.');
  }
  if (user.disabledAt) throw new HttpError(403, 'account_disabled', 'This account has been disabled by an admin');
  return { user, claims };
}

// ---------------------------------------------------------------------------------------------

const hashPassword = (password) => bcrypt.hash(password, config.bcryptRounds);

// Compared against when the email is unknown, so a wrong email takes as long as a wrong password
// (otherwise response times would reveal which emails have accounts).
let dummyHash;
const getDummyHash = async () => (dummyHash ??= await hashPassword(crypto.randomUUID()));

export async function register({ name, email, password, ref, consent, adult, parentEmail }, meta = {}) {
  // Phase Z3: the sign-up boxes are checked before the account is made.
  const accounts = await import('./account.service.js');
  if (config.requireConsent || consent) {
    if (!consent?.terms || !consent?.privacy) throw new HttpError(400, 'consent_required', 'Please accept the terms and the privacy policy to sign up.', [{ field: 'consent', message: 'Required' }]);
    if (adult === false) {
      const { emailConfigured } = await import('./email.service.js');
      if (!emailConfigured()) throw new HttpError(503, 'parent_consent_unavailable', 'Accounts for people under 18 need a parent\'s consent by email, which is not set up on this server yet. A parent can sign up and link your account from Settings → Family & class.');
      if (!parentEmail || parentEmail === email) throw new HttpError(400, 'parent_email_required', 'Under 18: enter a parent or guardian\'s email so they can agree for you.', [{ field: 'parentEmail', message: 'A parent\'s email' }]);
    }
  }
  if (await User.exists({ email })) {
    throw new HttpError(409, 'email_taken', 'An account with this email already exists', [{ field: 'email', message: 'Already registered; log in instead' }]);
  }
  try {
    const user = await User.create({
      name, email, passwordHash: await hashPassword(password), role: isAdminEmail(email) ? 'admin' : 'user',
      lastActiveAt: new Date(),
    });
    // Phase K: signed up with a friend's link: both earn messages.
    if (ref) {
      const { applyReferral } = await import('./credits.service.js');
      await applyReferral(user, ref);
    }
    const token = signToken(user);
    await recordSession(user, token, { ...meta, method: 'register' });
    if (consent) await accounts.recordConsent(user, { ...consent, adult, parentEmail });
    await accounts.sendVerification(user);
    return { token, user: await User.findById(user._id) };
  } catch (err) {
    // Two sign-ups with the same email at the same moment: the unique index decides.
    if (err.code === 11000) throw new HttpError(409, 'email_taken', 'An account with this email already exists');
    throw err;
  }
}

export async function login({ email, password }, meta = {}) {
  const user = await User.findOne({ email }).select('+passwordHash +tokenVersion');
  const ok = await bcrypt.compare(password, user?.passwordHash ?? await getDummyHash());
  if (!user || !ok) {
    // Phase O: counted for the abuse alerts (many wrong passwords for one email).
    const { noteFailedLogin } = await import('./adminTools.service.js');
    await noteFailedLogin(email);
    throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
  }
  if (user.disabledAt) throw new HttpError(403, 'account_disabled', 'This account has been disabled by an admin');
  const set = { lastActiveAt: new Date() };
  // An email added to ADMIN_EMAILS after sign-up becomes admin at the next login.
  if (isAdminEmail(user.email) && user.role !== 'admin') set.role = 'admin';
  user.set(set);
  await User.updateOne({ _id: user._id }, { $set: set });
  // Phase L: with two-factor on, the password only earns a 5-minute ticket for the code step.
  if (user.twoFactor?.enabled) return { twoFactorRequired: true, ticket: twoFactorTicket(user) };
  const token = signToken(user);
  await recordSession(user, token, { ...meta, method: 'password' });
  // Phase Z3: signing in during the 14-day grace period keeps the account.
  const deletionCancelled = await (await import('./account.service.js')).cancelDeletion(user);
  return { token, user, ...(deletionCancelled && { deletionCancelled }) };
}

// Ends this one token; the row deletes itself when the token would have expired anyway.
export async function logout(claims) {
  await RevokedToken.updateOne(
    { jti: claims.jti },
    { $setOnInsert: { expiresAt: new Date(claims.exp * 1000) } },
    { upsert: true },
  );
}

export async function logoutEverywhere(user) {
  await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
}

export async function checkPassword(userId, password, field = 'password') {
  const withHash = await User.findById(userId).select('+passwordHash +tokenVersion');
  if (!withHash || !(await bcrypt.compare(password, withHash.passwordHash))) {
    throw new HttpError(400, 'wrong_password', 'That password is not right', [{ field, message: 'Not your current password' }]);
  }
  return withHash;
}

// ---------------------------------------------------------------------------------------------
// The signed-in person's own account.

export async function updateProfile(user, patch) {
  const $set = {};
  if (patch.name !== undefined) $set.name = patch.name;
  if (patch.statusLine !== undefined) $set.statusLine = patch.statusLine;
  if (patch.avatar !== undefined) {
    const { claimUpload } = await import('./appearance.service.js');
    $set.avatar = await claimUpload(user, patch.avatar, 'profile');
    if (!patch.avatar) { const { Upload } = await import('../models/index.js'); await Upload.deleteMany({ owner: user._id, purpose: 'profile' }); }
  }
  return User.findByIdAndUpdate(user._id, { $set }, { returnDocument: 'after', runValidators: true });
}

// Partial update: only the settings sent change ({ voice: { rate: 1.2 } } keeps autoRead as it was).
export async function updateSettings(user, patch) {
  if (patch.defaultPersona && !(await Persona.exists({ _id: patch.defaultPersona, owner: user._id }))) {
    throw new HttpError(400, 'unknown_persona', 'That persona does not exist', [{ field: 'defaultPersona', message: 'Pick one of your personas' }]);
  }
  const $set = {};
  const $unset = {};
  for (const [key, value] of Object.entries(patch)) {
    // Phase L: an account managed by a parent or teacher cannot change its own content filter.
    if (key === 'contentFilter' && user.guardian) throw new HttpError(403, 'managed_setting', 'Your content filter is set by your parent or teacher');
    // Phase M: nested settings change one field at a time; chosen images are kept (claimUpload).
    // Phase Q: tag colours change one tag at a time ('' removes one); brain switches one at a time.
    if (key === 'tagColors') {
      for (const [tag, color] of Object.entries(value)) { if (color) $set[`settings.tagColors.${tag}`] = color; else $unset[`settings.tagColors.${tag}`] = 1; }
      continue;
    }
    if (key === 'brain' || key === 'chat' || key === 'locale' || key === 'home') {
      for (const [k, v] of Object.entries(value)) $set[`settings.${key}.${k}`] = v;
      continue;
    }
    // Phase Z1: notification topics one at a time; quiet hours field by field.
    if (key === 'notify') {
      for (const [group, fields] of Object.entries(value)) for (const [k, v] of Object.entries(fields)) $set[`settings.notify.${group}.${k}`] = v;
      continue;
    }
    if (key === 'appearance' || key === 'accessibility' || key === 'botAvatar') {
      const { claimUpload } = await import('./appearance.service.js');
      for (const [k, v] of Object.entries(value)) {
        if ((key === 'botAvatar' && k === 'upload') || (key === 'appearance' && k === 'wallpaperUpload')) {
          $set[`settings.${key}.${k}`] = await claimUpload(user, v, key === 'botAvatar' ? 'avatar' : 'wallpaper');
        } else $set[`settings.${key}.${k}`] = v;
      }
      continue;
    }
    if (key === 'voice') {
      for (const [vk, vv] of Object.entries(value)) {
        // voices: { bn: '...' } changes only the Bengali voice.
        if (vk === 'voices') for (const [lk, lv] of Object.entries(vv)) $set[`settings.voice.voices.${lk}`] = lv;
        else $set[`settings.voice.${vk}`] = vv;
      }
    } else {
      $set[`settings.${key}`] = value;
    }
  }
  return User.findByIdAndUpdate(user._id, { $set, ...(Object.keys($unset).length && { $unset }) }, { returnDocument: 'after', runValidators: true });
}

// A new password signs out every other device; the caller gets a fresh token for this one.
export async function changePassword(user, { currentPassword, newPassword }, meta = {}) {
  const withHash = await checkPassword(user._id, currentPassword, 'currentPassword');
  withHash.passwordHash = await hashPassword(newPassword);
  withHash.tokenVersion += 1;
  await withHash.save();
  const token = signToken(withHash);
  await recordSession(withHash, token, { ...meta, method: 'password-change' });
  return { token, user: withHash };
}

// Deletes the account and everything that belongs to it. Messages the person wrote in someone
// else's group room stay (the room's history would break otherwise) but lose their author.
// Phase Z3: by default the account waits 14 days (signing in cancels); 'now' deletes at once.
export async function deleteAccount(user, { password, mode = 'scheduled' }) {
  await checkPassword(user._id, password);
  if (mode !== 'now') return (await import('./account.service.js')).scheduleDeletion(user);
  return purgeAccount(user._id);
}

// Removes everything that belongs to an account (also run by the job when the grace period ends).
export async function purgeAccount(id) {
  const chats = (await Conversation.find({ owner: id }, { _id: 1 }).lean()).map((c) => c._id);
  const [messages] = await Promise.all([
    Message.deleteMany({ conversation: { $in: chats } }),
    Feedback.deleteMany({ $or: [{ conversation: { $in: chats } }, { user: id }] }),
  ]);
  const [conversations, leftRooms, , memories, personas, documents] = await Promise.all([
    Conversation.deleteMany({ owner: id }),
    Conversation.updateMany({ 'room.members.user': id }, { $pull: { 'room.members': { user: id } } }),
    Message.updateMany({ author: id }, { $set: { author: null } }),
    Memory.deleteMany({ user: id }),
    Persona.deleteMany({ owner: id }),
    Document.deleteMany({ owner: id }),
    DocumentChunk.deleteMany({ owner: id }),
    Usage.deleteMany({ user: id }),
  ]);
  // Phase A data: inbox, push devices, usage counts, scheduled jobs.
  await Promise.all([
    Notification.deleteMany({ user: id }),
    PushSubscription.deleteMany({ user: id }),
    FeatureUsage.deleteMany({ user: id }),
    Job.deleteMany({ user: id }),
    Bookmark.deleteMany({ user: id }),
    Share.deleteMany({ owner: id }),
    SavedPrompt.deleteMany({ user: id }),
    Upload.deleteMany({ owner: id }),
    Canvas.deleteMany({ owner: id }),
  ]);
  // Phase H: notes, decks, quizzes, vocabulary, solution checks, focus sessions.
  const { removeLearningData } = await import('./learning.service.js');
  await removeLearningData(id);
  // Phase L: sessions, passkeys, invites, reports; accounts this person managed are freed.
  await removeSecurityData(id);
  // Phase K: earned messages and queued questions.
  const { removeCreditData } = await import('./credits.service.js');
  await removeCreditData(id);
  // Phase N: badges, own gallery prompts and ideas (votes removed), API keys, webhooks, bridges.
  const { removeCommunityData } = await import('./community.service.js');
  const { removeDeveloperData } = await import('./developer.service.js');
  const { removeBridgeData } = await import('./bridges.service.js');
  await Promise.all([removeCommunityData(id), removeDeveloperData(id), removeBridgeData(id)]);
  // Phase X: widgets, institutions, classes, payments (and plans given through them).
  const { removeWidgetData } = await import('./widget.service.js');
  const { removeBusinessData } = await import('./business.service.js');
  await removeWidgetData(id);
  await removeBusinessData(id);
  // Phase W: kids-mode PIN, exam plan (and its reminders), bedtime stories.
  const { removeSpecialData } = await import('./special.service.js');
  await removeSpecialData(id);
  // Phase V: daily challenge answers; their name leaves other rooms' game scores.
  const { removeGameData } = await import('./games.service.js');
  await removeGameData(id);
  // Phase U: expenses, budgets, habits, trips, medicines (and their reminders).
  const { removeLifeData } = await import('./life.service.js');
  await removeLifeData(id);
  // Phase T: form / crop guides, official letters, festival and exam reminders.
  const { removeIndiaData } = await import('./india.service.js');
  await removeIndiaData(id);
  // Phase S: recordings, podcasts (and their audio), video summaries, live sessions, pictures.
  const { removeStudioData } = await import('./studio.service.js');
  await removeStudioData(id);
  // Phase R: schedules, workflows and runs, agent runs, MCP servers, Google / Notion tokens.
  const { removeAutomationData } = await import('./automation.service.js');
  const { removeAgentData } = await import('./agent.service.js');
  const { removeMcpData } = await import('./mcp.service.js');
  const { removeIntegrationData } = await import('./integrations.service.js');
  await Promise.all([removeAutomationData(id), removeAgentData(id), removeMcpData(id), removeIntegrationData(id)]);
  // Phase Q: their question vectors, knowledge base and smart folders.
  const { removeBrainData } = await import('./brain.service.js');
  await removeBrainData(id);
  // Phase O: their UI step log; abuse alerts keep the record but lose the link.
  const { removeAdminToolData } = await import('./adminTools.service.js');
  await removeAdminToolData(id);
  // Phase I: timeline, reminders, letters, digests, journal.
  const { removeTimeData } = await import('./time.service.js');
  await removeTimeData(id);
  await User.deleteOne({ _id: id });
  return {
    conversations: conversations.deletedCount,
    messages: messages.deletedCount,
    memories: memories.deletedCount,
    personas: personas.deletedCount,
    documents: documents.deletedCount,
    leftRooms: leftRooms.modifiedCount,
  };
}
