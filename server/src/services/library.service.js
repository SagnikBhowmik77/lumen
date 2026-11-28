// Phase B: what people keep. Bookmarks (the Saved page), their own prompt library (slash
// commands), and public read-only share links (snapshots).
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { Bookmark, Conversation, Message, SavedPrompt, Share } from '../models/index.js';
import { accessFilter, activePath, loadChat } from './chat.service.js';

// ---------------------------------------------------------------------------------------------
// Bookmarks

// A plain-text preview: Markdown symbols (**bold**, # headings, `code`) removed.
const excerpt = (text, n = 300) => {
  const t = text.replace(/[*_`#>~]+/g, '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

export async function listBookmarks(user) {
  const rows = await Bookmark.find({ user: user._id }).sort({ createdAt: -1 }).limit(300).lean();
  const [messages, chats] = await Promise.all([
    Message.find({ _id: { $in: rows.map((r) => r.message) } }, { role: 1, content: 1, createdAt: 1 }).lean(),
    Conversation.find({ _id: { $in: rows.map((r) => r.conversation) }, ...accessFilter(user) }, { title: 1 }).lean(),
  ]);
  const msgById = new Map(messages.map((m) => [String(m._id), m]));
  const chatById = new Map(chats.map((c) => [String(c._id), c]));
  return {
    bookmarks: rows
      // A chat that was deleted, or a room the person left, takes its bookmarks with it.
      .filter((r) => msgById.has(String(r.message)) && chatById.has(String(r.conversation)))
      .map((r) => {
        const m = msgById.get(String(r.message));
        return {
          id: String(r._id), note: r.note, createdAt: r.createdAt,
          chat: { id: String(r.conversation), title: chatById.get(String(r.conversation)).title },
          message: { id: String(m._id), role: m.role, createdAt: m.createdAt, excerpt: excerpt(m.content), content: m.content },
        };
      }),
  };
}

export async function addBookmark(user, { chatId, messageId, note = '' }) {
  const chat = await loadChat(user, chatId);
  if (!(await Message.exists({ _id: messageId, conversation: chat._id }))) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  if (await Bookmark.countDocuments({ user: user._id }) >= 500) throw new HttpError(400, 'too_many_bookmarks', 'You can keep at most 500 saved messages');
  const row = await Bookmark.findOneAndUpdate(
    { user: user._id, message: messageId },
    { $set: { conversation: chat._id, note } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  return { id: String(row._id), messageId: String(messageId), chatId: String(chat._id), note: row.note };
}

export async function removeBookmark(user, { id, messageId }) {
  const res = await Bookmark.deleteOne({ user: user._id, ...(id ? { _id: id } : { message: messageId }) });
  if (!res.deletedCount) throw new HttpError(404, 'bookmark_not_found', 'That message is not saved');
}

// ---------------------------------------------------------------------------------------------
// Prompt library: built-in slash commands plus the person's own (up to 50).

export const BUILT_IN_PROMPTS = [
  { command: 'summarize', title: 'Summarise', text: 'Summarise the following in 5 short bullet points:\n\n' },
  { command: 'translate', title: 'Translate to English', text: 'Translate the following into English, keeping the meaning and tone:\n\n' },
  { command: 'email', title: 'Write an email', text: 'Write a short, polite email about the following. Include a subject line.\n\nAbout: ' },
  { command: 'explain', title: 'Explain simply', text: 'Explain this in simple words, with one everyday example:\n\n' },
  { command: 'fix', title: 'Fix grammar', text: 'Correct the grammar and spelling of this text and keep my wording otherwise. Show only the corrected text:\n\n' },
  { command: 'notes', title: 'Study notes', text: 'Make clear study notes on this topic, with headings and key points:\n\n' },
  { command: 'leave', title: 'Leave application', text: 'Write a polite leave application. Details: ' },
];
const BUILT_IN_COMMANDS = new Set(BUILT_IN_PROMPTS.map((p) => p.command));
const serializePrompt = (p) => ({ id: String(p._id), command: p.command, title: p.title, text: p.text, updatedAt: p.updatedAt });

export async function listPrompts(user) {
  const mine = await SavedPrompt.find({ user: user._id }).sort({ command: 1 }).lean();
  return { builtIns: BUILT_IN_PROMPTS, mine: mine.map(serializePrompt) };
}

function checkCommand(command) {
  if (BUILT_IN_COMMANDS.has(command)) throw new HttpError(409, 'command_taken', `/${command} is a built-in command; pick another name`, [{ field: 'command', message: 'Already a built-in command' }]);
}

export async function createPrompt(user, body) {
  checkCommand(body.command);
  if (await SavedPrompt.countDocuments({ user: user._id }) >= 50) throw new HttpError(400, 'too_many_prompts', 'You can keep at most 50 prompts');
  try {
    return serializePrompt(await SavedPrompt.create({ user: user._id, ...body }));
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'command_taken', `You already have /${body.command}`, [{ field: 'command', message: 'You already have this command' }]);
    throw err;
  }
}

export async function updatePrompt(user, id, patch) {
  if (patch.command) checkCommand(patch.command);
  try {
    const row = await SavedPrompt.findOneAndUpdate({ _id: id, user: user._id }, { $set: patch }, { returnDocument: 'after', runValidators: true });
    if (!row) throw new HttpError(404, 'prompt_not_found', 'That prompt does not exist');
    return serializePrompt(row);
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'command_taken', `You already have /${patch.command}`);
    throw err;
  }
}

export async function deletePrompt(user, id) {
  const res = await SavedPrompt.deleteOne({ _id: id, user: user._id });
  if (!res.deletedCount) throw new HttpError(404, 'prompt_not_found', 'That prompt does not exist');
}

// ---------------------------------------------------------------------------------------------
// Share links: a public, read-only copy of the chat as it is now. Group rooms (other people's
// words) and temporary chats can't be shared.

const serializeShare = (s) => ({
  token: s.token, url: `${config.appUrl}/share/${s.token}`, title: s.title, messages: s.messages.length, views: s.views, createdAt: s.createdAt,
});

export async function createShare(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  if (chat.room?.enabled && chat.room.members?.length) {
    throw new HttpError(400, 'room_share_blocked', 'Group rooms can\'t be shared publicly, because other people\'s messages are in them');
  }
  if (chat.temporary) throw new HttpError(400, 'temporary_share_blocked', 'Temporary chats can\'t be shared');
  const path = (await activePath(chat)).filter((m) => m.content?.trim() && m.status !== 'error' && m.status !== 'streaming');
  if (!path.length) throw new HttpError(400, 'empty_chat', 'There is nothing to share yet');
  if (await Share.countDocuments({ owner: user._id }) >= 100) throw new HttpError(400, 'too_many_shares', 'You can have at most 100 share links; remove some first');
  const share = await Share.create({
    token: crypto.randomBytes(18).toString('base64url'),
    owner: user._id,
    conversation: chat._id,
    title: chat.title,
    botName: user.settings?.botName || 'Lumen',
    messages: path.map((m) => ({
      role: m.role,
      content: m.attachments?.length ? `${m.content}\n\n*(${m.attachments.length} attached text${m.attachments.length === 1 ? '' : 's'} not shared)*` : m.content,
      createdAt: m.createdAt,
    })),
  });
  return serializeShare(share);
}

export async function listShares(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  const rows = await Share.find({ owner: user._id, conversation: chat._id }).sort({ createdAt: -1 }).lean();
  return { shares: rows.map(serializeShare) };
}

export async function deleteShare(user, token) {
  const res = await Share.deleteOne({ token, owner: user._id });
  if (!res.deletedCount) throw new HttpError(404, 'share_not_found', 'That share link does not exist');
}

// Anyone with the link. Counts views. Says plainly that it was written with AI.
export async function publicShare(token) {
  const s = await Share.findOneAndUpdate({ token }, { $inc: { views: 1 } }, { returnDocument: 'after' }).lean();
  if (!s) throw new HttpError(404, 'share_not_found', 'This link does not exist or was removed by its owner');
  return {
    title: s.title,
    botName: s.botName,
    createdAt: s.createdAt,
    messages: s.messages,
    notice: 'AI-generated conversation shared from Lumen. A snapshot: anything said after it was shared is not shown.',
  };
}
