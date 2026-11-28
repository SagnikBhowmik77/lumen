// Group rooms: the owner of a chat invites people with a secret link; everyone in the room sees
// the conversation stream live and can ask Lumen. Only a hash of the invite token is stored, so the
// link can't be recovered from the database; making a new link or revoking it ends the old one.
import crypto from 'node:crypto';
import { signedUrl } from '../uploadLinks.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Conversation } from '../models/index.js';
import { loadChat } from './chat.service.js';

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const isOwner = (chat, user) => String(chat.owner?._id ?? chat.owner) === String(user._id);

const invalidInvite = () => new HttpError(404, 'invite_invalid', 'This invite link is not valid any more. Ask for a new one.');

// Who is in the room. Anyone in it may look; only the owner learns whether a link is active.
export async function roomInfo(user, chatId) {
  const chat = await loadChat(user, chatId);
  await chat.populate([{ path: 'owner', select: 'name avatar statusLine' }, { path: 'room.members.user', select: 'name avatar statusLine' }]);
  const owner = isOwner(chat, user);
  return {
    chatId: String(chat._id),
    enabled: Boolean(chat.room?.enabled),
    isOwner: owner,
    owner: { id: String(chat.owner._id), name: chat.owner.name, statusLine: chat.owner.statusLine ?? '', avatarUrl: chat.owner.avatar ? signedUrl(chat.owner.avatar) : null },
    members: (chat.room?.members ?? [])
      .filter((m) => m.user) // a deleted account
      .map((m) => ({ id: String(m.user._id), name: m.user.name, joinedAt: m.joinedAt, statusLine: m.user.statusLine ?? '', avatarUrl: m.user.avatar ? signedUrl(m.user.avatar) : null })),
    maxMembers: config.rooms.maxMembers,
    // Phase J: what the host decided (everyone may see the rules of the room).
    settings: {
      template: chat.room?.settings?.template ?? null, aiMode: chat.room?.settings?.aiMode ?? 'always', aiLimit: chat.room?.settings?.aiLimit ?? null,
      allowAnonymous: Boolean(chat.room?.settings?.allowAnonymous), recap: Boolean(chat.room?.settings?.recap), instructions: chat.room?.settings?.instructions ?? '',
      icon: chat.room?.settings?.icon ?? '', bannerUrl: chat.room?.settings?.banner ? signedUrl(chat.room.settings.banner) : null,
      rules: chat.room?.settings?.rules ?? '', welcome: chat.room?.settings?.welcome ?? '',
    },
    ...(owner && { inviteActive: Boolean(chat.room?.inviteTokenHash) }),
  };
}

// A new invite link (the previous one stops working). Turns the chat into a room.
export async function createInvite(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  const token = crypto.randomBytes(24).toString('base64url');
  await Conversation.updateOne({ _id: chat._id }, { $set: { 'room.enabled': true, 'room.inviteTokenHash': hashToken(token) } });
  return { token, url: `${config.appUrl}/join/${token}`, room: await roomInfo(user, chatId) };
}

export async function revokeInvite(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  await Conversation.updateOne({ _id: chat._id }, { $set: { 'room.inviteTokenHash': null } });
  return roomInfo(user, chatId);
}

async function chatForToken(token) {
  const chat = await Conversation.findOne({ 'room.enabled': true, deletedAt: null, 'room.inviteTokenHash': hashToken(token) }).populate('owner', 'name');
  if (!chat) throw invalidInvite();
  return chat;
}

const isMember = (chat, user) => chat.room.members.some((m) => String(m.user) === String(user._id));

// What the invite page shows before joining.
export async function previewInvite(user, token) {
  const chat = await chatForToken(token);
  return {
    chat: { id: String(chat._id), title: chat.title, owner: chat.owner?.name ?? 'Someone', memberCount: chat.room.members.length },
    alreadyIn: isOwner(chat, user) || isMember(chat, user),
    full: chat.room.members.length >= config.rooms.maxMembers,
  };
}

// Returns { chatId, joined } (joined is false for the owner or someone already in).
export async function joinRoom(user, token) {
  const chat = await chatForToken(token);
  if (isOwner(chat, user) || isMember(chat, user)) return { chatId: String(chat._id), joined: false };
  const max = config.rooms.maxMembers;
  // One atomic update: the link must still be the same, the person not in yet, and a place free.
  const res = await Conversation.updateOne(
    {
      _id: chat._id,
      'room.enabled': true,
      'room.inviteTokenHash': hashToken(token),
      'room.members.user': { $ne: user._id },
      [`room.members.${max - 1}`]: { $exists: false },
    },
    { $push: { 'room.members': { user: user._id, joinedAt: new Date() } } },
  );
  if (!res.modifiedCount) {
    const fresh = await Conversation.findById(chat._id, { room: 1 }).lean();
    if (fresh?.room?.members?.some((m) => String(m.user) === String(user._id))) return { chatId: String(chat._id), joined: false };
    if ((fresh?.room?.members?.length ?? 0) >= max) throw new HttpError(409, 'room_full', `This room is full (${max} people)`);
    throw invalidInvite();
  }
  // Phase K: someone new in one of your rooms earns the host messages (once per person).
  const { earn } = await import('./credits.service.js');
  await earn(chat.owner, 'room_invite', { ref: String(user._id) });
  return { chatId: String(chat._id), joined: true };
}

// The owner removes anyone; a member can remove only themselves (leave).
export async function removeMember(user, chatId, memberId) {
  const chat = await loadChat(user, chatId);
  const owner = isOwner(chat, user);
  if (String(chat.owner) === memberId) {
    throw new HttpError(400, 'owner_cannot_leave', 'The owner cannot leave their own room; close it instead');
  }
  if (!owner && String(user._id) !== memberId) {
    throw new HttpError(403, 'owner_only', 'Only the room owner can remove other people');
  }
  const res = await Conversation.updateOne({ _id: chat._id }, { $pull: { 'room.members': { user: memberId } } });
  return { removed: res.modifiedCount > 0, chatId: String(chat._id) };
}

// Ends the room: everyone else loses access, the link stops working. The chat stays the owner's.
export async function closeRoom(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  const removed = chat.room.members.map((m) => String(m.user));
  await Conversation.updateOne(
    { _id: chat._id },
    { $set: { 'room.enabled': false, 'room.members': [], 'room.inviteTokenHash': null, 'room.settings.recap': false } },
  );
  const { cancelJobs } = await import('./jobs.service.js');
  await cancelJobs({ uniqueKey: `recap:${chat._id}` });
  return { chatId: String(chat._id), removed };
}
