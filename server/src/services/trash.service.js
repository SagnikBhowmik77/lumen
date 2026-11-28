// Phase P: the trash bin and bulk actions.
//   Delete moves a chat (and its side threads) to the trash for 30 days: hidden everywhere, can be
//   restored, removed for good after 30 days by the hourly clean-up (or at once with "Delete
//   forever"). Temporary chats skip the trash. A room in the trash cannot be opened or joined.
//   Bulk: delete / archive / unarchive / move to a category / add a tag / restore / export, for up
//   to 100 of my own chats at once.
import { HttpError } from '../errors.js';
import { Conversation } from '../models/index.js';
import { loadChat, removeChats } from './chat.service.js';
import { exportChat } from './chatTools.service.js';

export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;

async function trash(ids, now = new Date()) {
  if (!ids.length) return;
  const threads = await Conversation.find({ 'threadOf.chat': { $in: ids } }, { _id: 1 }).lean();
  await Conversation.updateMany({ _id: { $in: [...ids, ...threads.map((t) => t._id)] } }, { $set: { deletedAt: now } });
}

export async function deleteChat(user, id, { forever = false } = {}) {
  const chat = await loadChat(user, id, { owner: true });
  if (forever || chat.temporary) return { ...(await removeChats([chat._id])), trashed: false };
  await trash([chat._id]);
  return { trashed: true, purgeAt: new Date(Date.now() + TRASH_DAYS * DAY_MS) };
}

export async function listTrash(user) {
  const rows = await Conversation.find({ owner: user._id, deletedAt: { $ne: null }, 'threadOf.chat': null }, { title: 1, deletedAt: 1, messageCount: 1, 'room.enabled': 1 })
    .sort({ deletedAt: -1 }).limit(200).lean();
  return rows.map((c) => ({
    id: String(c._id), title: c.title, deletedAt: c.deletedAt, messageCount: c.messageCount ?? 0, room: Boolean(c.room?.enabled),
    purgeAt: new Date(c.deletedAt.getTime() + TRASH_DAYS * DAY_MS),
  }));
}

async function ownTrashed(user, ids) {
  const rows = await Conversation.find({ _id: { $in: ids }, owner: user._id, deletedAt: { $ne: null } }, { _id: 1 }).lean();
  return rows.map((r) => r._id);
}

export async function restoreChats(user, ids) {
  const found = await ownTrashed(user, ids);
  if (!found.length) throw new HttpError(404, 'not_in_trash', 'Nothing to restore');
  const threads = await Conversation.find({ 'threadOf.chat': { $in: found } }, { _id: 1 }).lean();
  await Conversation.updateMany({ _id: { $in: [...found, ...threads.map((t) => t._id)] } }, { $set: { deletedAt: null } });
  return { restored: found.length };
}

export async function purgeChats(user, ids) {
  const found = await ownTrashed(user, ids);
  return { deleted: found.length, ...(await removeChats(found)) };
}

export async function emptyTrash(user) {
  const rows = await Conversation.find({ owner: user._id, deletedAt: { $ne: null }, 'threadOf.chat': null }, { _id: 1 }).lean();
  return { deleted: rows.length, ...(await removeChats(rows.map((r) => r._id))) };
}

// Hourly: chats in the trash for more than 30 days are removed for good.
export async function purgeExpiredTrash(now = new Date()) {
  const rows = await Conversation.find({ deletedAt: { $ne: null, $lte: new Date(now.getTime() - TRASH_DAYS * DAY_MS) } }, { _id: 1 }).lean();
  await removeChats(rows.map((r) => r._id));
  return rows.length;
}

// ---------------------------------------------------------------------------------------------
// Bulk actions on my own chats.

export const BULK_ACTIONS = ['delete', 'archive', 'unarchive', 'move', 'tag', 'restore', 'purge', 'export'];

export async function bulk(user, { ids, action, category, tag, format = 'md' }) {
  const unique = [...new Set(ids.map(String))];
  if (action === 'restore') return restoreChats(user, unique);
  if (action === 'purge') return purgeChats(user, unique);
  const mine = await Conversation.find({ _id: { $in: unique }, owner: user._id, deletedAt: null }, { _id: 1, temporary: 1 }).lean();
  if (!mine.length) throw new HttpError(404, 'chat_not_found', 'None of those chats are yours');
  const ids2 = mine.map((c) => c._id);
  switch (action) {
    case 'delete': {
      const temp = mine.filter((c) => c.temporary).map((c) => c._id);
      if (temp.length) await removeChats(temp);
      await trash(mine.filter((c) => !c.temporary).map((c) => c._id));
      return { done: mine.length };
    }
    case 'archive':
    case 'unarchive':
      await Conversation.updateMany({ _id: { $in: ids2 } }, { $set: { archivedAt: action === 'archive' ? new Date() : null } });
      return { done: mine.length };
    case 'move':
      if (!category) throw new HttpError(400, 'category_required', 'Pick a category');
      await Conversation.updateMany({ _id: { $in: ids2 } }, { $set: { category } }, { runValidators: true });
      return { done: mine.length };
    case 'tag':
      if (!tag) throw new HttpError(400, 'tag_required', 'Type a tag');
      await Conversation.updateMany({ _id: { $in: ids2 }, 'tags.9': { $exists: false } }, { $addToSet: { tags: tag } });
      return { done: mine.length };
    case 'export': {
      // One file with every chat, one after another.
      const parts = [];
      for (const c of ids2) parts.push((await exportChat(user, c, format)).body);
      const sep = format === 'md' ? '\n\n---\n\n' : `\n\n${'#'.repeat(40)}\n\n`;
      return { filename: `lumen-chats-${new Date().toISOString().slice(0, 10)}.${format}`, contentType: format === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8', body: parts.join(sep) };
    }
    default:
      throw new HttpError(400, 'unknown_action', 'Unknown action');
  }
}
