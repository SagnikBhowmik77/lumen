// Phase B tools on a chat: fork from a message, side threads (and merging a summary back), pinned
// messages, reactions, every version of a message (for the version diff), export, and the
// clean-up of temporary chats.
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Conversation, Job, Message } from '../models/index.js';
import { activePath, chatWithMessages, loadChat, removeChats, serializeChat } from './chat.service.js';
import { scheduleJob } from './jobs.service.js';

async function messageOf(chat, messageId, fields = { role: 1 }) {
  const m = await Message.findOne({ _id: messageId, conversation: chat._id }, fields).lean();
  if (!m) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  return m;
}
const isOwner = (chat, user) => chat.owner.equals(user._id);

// ---------------------------------------------------------------------------------------------
// Fork: a new chat of my own with the conversation up to (and including) this message.

export async function forkChat(user, chatId, messageId) {
  const chat = await loadChat(user, chatId);
  await messageOf(chat, messageId);
  const path = (await activePath(chat, messageId)).filter((m) => m.status !== 'streaming');
  if (!path.length) throw new HttpError(400, 'nothing_to_fork', 'There is nothing to copy yet');
  const mine = isOwner(chat, user);
  const fork = await Conversation.create({
    owner: user._id,
    title: `${chat.title} (copy)`.slice(0, 120),
    titleSource: 'user',
    category: chat.category,
    // The persona, tags and PDFs belong to the chat's owner: only they keep them in a copy.
    persona: mine ? chat.persona?._id ?? null : null,
    tags: mine ? chat.tags : [],
    documents: mine ? chat.documents : [],
  });
  let parent = null;
  for (const m of path) {
    const copy = await Message.create({
      conversation: fork._id, parent, role: m.role, author: m.author?._id ?? m.author ?? null, content: m.content,
      status: m.status, error: m.error?.code ? m.error : undefined, provider: m.provider, model: m.model, tokens: m.tokens,
      latencyMs: m.latencyMs, citations: m.citations, language: m.language, attachments: m.attachments ?? [], variant: m.variant ?? null,
    });
    parent = copy._id;
  }
  await Conversation.updateOne({ _id: fork._id }, { $set: { activeLeaf: parent, messageCount: path.length, lastMessageAt: new Date() } });
  return chatWithMessages(user, await loadChat(user, fork._id));
}

// ---------------------------------------------------------------------------------------------
// Side threads: a separate chat about one message, without cluttering the main chat.

export async function openThread(user, chatId, messageId) {
  const chat = await loadChat(user, chatId);
  if (chat.threadOf?.chat) throw new HttpError(400, 'no_nested_threads', 'Threads cannot have threads of their own');
  const m = await messageOf(chat, messageId, { content: 1, role: 1 });
  if (!m.content?.trim()) throw new HttpError(400, 'empty_message', 'That message has no text to talk about');
  const existing = await Conversation.findOne({ owner: user._id, 'threadOf.message': m._id }).populate('persona', 'name emoji');
  if (existing) return { chat: serializeChat(existing, user), created: false };
  const quote = m.content.slice(0, 4000);
  const thread = await Conversation.create({
    owner: user._id,
    title: `Thread: ${quote.replace(/\s+/g, ' ').trim().slice(0, 60)}`,
    titleSource: 'user',
    category: chat.category,
    persona: isOwner(chat, user) ? chat.persona?._id ?? null : null,
    ...(chat.temporary && { temporary: true, expiresAt: chat.expiresAt }),
    threadOf: { chat: chat._id, message: m._id, quote },
  });
  await thread.populate('persona', 'name emoji');
  return { chat: serializeChat(thread, user), created: true };
}

// Summarises the thread (fast model) and attaches the summary to the message it started from;
// the main chat shows it there and the AI sees it in later replies.
export async function mergeThread(user, threadId) {
  const thread = await loadChat(user, threadId, { owner: true });
  if (!thread.threadOf?.chat) throw new HttpError(400, 'not_a_thread', 'This chat is not a side thread');
  const parent = await loadChat(user, thread.threadOf.chat);
  const path = (await activePath(thread)).filter((m) => m.content?.trim() && m.status !== 'error' && m.status !== 'streaming');
  if (!path.some((m) => m.role === 'assistant')) throw new HttpError(400, 'thread_empty', 'Ask something in the thread first');
  const transcript = path.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n').slice(-12000);
  const result = await getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 400,
    system: 'You summarise conversations briefly and accurately.',
    turns: [{
      role: 'user',
      text: 'Summarise this side conversation in 2 or 3 sentences: what was asked and what was concluded. '
        + `Write in the language the conversation used. Reply with the summary only.\n\nThe part it was about:\n${thread.threadOf.quote.slice(0, 1500)}\n\n${transcript}`,
    }],
  });
  const summary = result.text.trim().slice(0, 2000);
  if (!summary) throw new HttpError(502, 'ai_failed', 'The summary came back empty; try again');
  await Message.updateOne({ _id: thread.threadOf.message, conversation: parent._id }, { $set: { thread: { chat: thread._id, summary, mergedAt: new Date() } } });
  return { summary, chatId: String(parent._id), messageId: String(thread.threadOf.message) };
}

// ---------------------------------------------------------------------------------------------
// Pinned messages (shared by everyone in the chat).

export async function setPinned(user, chatId, messageId, pinned) {
  const chat = await loadChat(user, chatId);
  await messageOf(chat, messageId);
  const already = (chat.pinnedMessages ?? []).some((id) => String(id) === String(messageId));
  if (pinned && !already && chat.pinnedMessages.length >= 20) throw new HttpError(400, 'too_many_pins', 'A chat can have at most 20 pinned messages');
  await Conversation.updateOne({ _id: chat._id }, pinned ? { $addToSet: { pinnedMessages: messageId } } : { $pull: { pinnedMessages: messageId } });
  const { pins } = await chatWithMessages(user, await loadChat(user, chat._id));
  return { pins };
}

// ---------------------------------------------------------------------------------------------
// Reactions: ❤️ 😂 🤯, one of each per person; pressing again takes it back.

export async function toggleReaction(user, chatId, messageId, emoji) {
  const chat = await loadChat(user, chatId);
  const m = await messageOf(chat, messageId, { reactions: 1 });
  const had = (m.reactions ?? []).some((r) => r.user.equals(user._id) && r.emoji === emoji);
  await Message.updateOne({ _id: m._id }, had ? { $pull: { reactions: { user: user._id, emoji } } } : { $push: { reactions: { user: user._id, emoji } } });
  const fresh = await Message.findById(m._id, { reactions: 1 }).lean();
  const reactions = {};
  for (const r of fresh.reactions) reactions[r.emoji] = (reactions[r.emoji] ?? 0) + 1;
  const myReactions = fresh.reactions.filter((r) => r.user.equals(user._id)).map((r) => r.emoji);
  return { chatId: String(chat._id), messageId: String(m._id), reactions, myReactions, added: !had };
}

// ---------------------------------------------------------------------------------------------
// Every version of a message (siblings), oldest first: the app compares two of them.

export async function messageVersions(user, chatId, messageId) {
  const chat = await loadChat(user, chatId);
  const m = await messageOf(chat, messageId, { parent: 1 });
  const versions = await Message.find({ conversation: chat._id, parent: m.parent ?? null }, { content: 1, status: 1, variant: 1, createdAt: 1, role: 1 })
    .sort({ createdAt: 1, _id: 1 }).lean();
  return {
    versions: versions.map((v, index) => ({ id: String(v._id), index, role: v.role, content: v.content, status: v.status, variant: v.variant ?? null, createdAt: v.createdAt })),
  };
}

// ---------------------------------------------------------------------------------------------
// Export the conversation as shown (the active branch) as Markdown or plain text.

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'chat';

export async function exportChat(user, chatId, format) {
  const chat = await loadChat(user, chatId);
  const path = (await activePath(chat)).filter((m) => m.content?.trim() && m.status !== 'streaming');
  const bot = user.settings?.botName || 'Lumen';
  const when = (d) => new Date(d).toLocaleString('en-IN', { timeZone: config.timeZone, dateStyle: 'medium', timeStyle: 'short' });
  const who = (m) => (m.role === 'assistant' ? bot : (m.author?.name ?? user.name));
  const note = `Exported from Lumen on ${when(new Date())}. Replies were written by AI and can contain mistakes.`;
  let body;
  if (format === 'md') {
    body = [`# ${chat.title}`, '', `_${note}_`, ''];
    for (const m of path) {
      body.push(`### ${who(m)} · ${when(m.createdAt)}`, '', m.content, '');
      for (const a of m.attachments ?? []) body.push(`<details><summary>Attached: ${a.name}</summary>`, '', '```', a.text, '```', '', '</details>', '');
      if (m.status === 'error') body.push(`> This reply failed: ${m.error?.message ?? 'error'}`, '');
    }
  } else {
    body = [chat.title, '='.repeat(Math.min(60, chat.title.length)), note, ''];
    for (const m of path) {
      body.push(`[${when(m.createdAt)}] ${who(m)}:`, m.content, '');
      for (const a of m.attachments ?? []) body.push(`--- Attached: ${a.name} ---`, a.text, `--- End of ${a.name} ---`, '');
    }
  }
  return {
    filename: `${slug(chat.title)}.${format}`,
    contentType: format === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8',
    body: body.join('\n'),
  };
}

// ---------------------------------------------------------------------------------------------
// Temporary chats are removed once they expire (24 h after their last message). Runs as a timed
// job every hour (see jobKinds.js).

export async function cleanupTemporary(now = new Date()) {
  const expired = await Conversation.find({ temporary: true, expiresAt: { $lte: now } }, { _id: 1 }).lean();
  await removeChats(expired.map((c) => c._id));
  return expired.length;
}

export async function ensureCleanupScheduled() {
  if (await Job.exists({ uniqueKey: 'cleanup-temporary', status: 'pending' })) return;
  await scheduleJob('cleanup-temporary', new Date(Date.now() + 60_000), {}, { uniqueKey: 'cleanup-temporary' });
}
