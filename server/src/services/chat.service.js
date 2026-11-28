// Chats (conversations) and their history: who can see them, listing, changing, deleting,
// the active branch of messages, search across all chats, tags and reply ratings.
import { HttpError } from '../errors.js';
import { Bookmark, Canvas, Conversation, Feedback, Game, Message, Persona, Poll, RoomTodo, Share, Upload } from '../models/index.js';
import { signedUrl } from './upload.service.js';
import { cleanMode } from './modes.service.js';

export const TEMPORARY_HOURS = 24;

// My own chats, plus group rooms I was invited to (step 9).
// Phase P: chats in the trash are hidden everywhere (only the trash list shows them).
export const accessFilter = (user) => ({
  deletedAt: null,
  $or: [{ owner: user._id }, { 'room.enabled': true, 'room.members.user': user._id }],
});

const PERSONA_FIELDS = 'name emoji description tone instructions updatedAt';

export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Loads a chat the person may see (404 otherwise, so other people's chats don't reveal they exist).
// owner: true also requires being the chat's owner (403 for room members).
export async function loadChat(user, id, { owner = false } = {}) {
  const chat = await Conversation.findOne({ _id: id, ...accessFilter(user) }).populate('persona', PERSONA_FIELDS);
  if (!chat) throw new HttpError(404, 'chat_not_found', 'That chat does not exist');
  if (owner && !chat.owner.equals(user._id)) {
    throw new HttpError(403, 'owner_only', 'Only the person who started this chat can change it');
  }
  return chat;
}

async function personaFor(user, personaId) {
  if (personaId === null) return null;
  if (personaId === undefined) {
    const id = user.settings?.defaultPersona;
    return id && (await Persona.exists({ _id: id, owner: user._id })) ? id : null;
  }
  if (!(await Persona.exists({ _id: personaId, owner: user._id }))) {
    throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
  }
  return personaId;
}

// ---------------------------------------------------------------------------------------------
// JSON shapes sent to the app.

export function serializeChat(chat, user) {
  const p = chat.persona;
  return {
    id: String(chat._id),
    title: chat.title,
    titleSource: chat.titleSource,
    category: chat.category,
    persona: p && p._id ? { id: String(p._id), name: p.name, emoji: p.emoji } : null,
    tags: [...chat.tags],
    pinned: Boolean(chat.pinnedAt),
    pinnedAt: chat.pinnedAt,
    archived: Boolean(chat.archivedAt),
    isOwner: String(chat.owner?._id ?? chat.owner) === String(user._id),
    room: {
      enabled: Boolean(chat.room?.enabled), memberCount: chat.room?.members?.length ?? 0,
      settings: { aiMode: chat.room?.settings?.aiMode ?? 'always', allowAnonymous: Boolean(chat.room?.settings?.allowAnonymous), template: chat.room?.settings?.template ?? null },
    },
    replying: Boolean(chat.replyingSince),
    // PDFs this chat answers from (details: GET /api/chats/:id/documents).
    documents: (chat.documents ?? []).map(String),
    messageCount: chat.messageCount,
    pinnedMessages: (chat.pinnedMessages ?? []).map(String),
    temporary: Boolean(chat.temporary),
    expiresAt: chat.expiresAt ?? null,
    threadOf: chat.threadOf?.chat
      ? { chatId: String(chat.threadOf.chat), messageId: String(chat.threadOf.message), quote: chat.threadOf.quote }
      : null,
    mode: chat.mode?.id ? { id: chat.mode.id, options: chat.mode.options ?? {} } : null,
    devilsAdvocate: Boolean(chat.devilsAdvocate),
    modeResult: chat.modeResult?.at ? {
      score: chat.modeResult.score, summary: chat.modeResult.summary, strengths: [...(chat.modeResult.strengths ?? [])],
      improve: [...(chat.modeResult.improve ?? [])], at: chat.modeResult.at, turns: chat.modeResult.turns,
    } : null,
    lastMessageAt: chat.lastMessageAt,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
  };
}

// me: the viewer's id (for "my reactions"); bookmarks: ids of messages they saved.
export function serializeMessage(m, { ratings = new Map(), branch = null, me = null, bookmarks = new Set() } = {}) {
  const id = String(m._id);
  const reactions = {};
  for (const r of m.reactions ?? []) reactions[r.emoji] = (reactions[r.emoji] ?? 0) + 1;
  return {
    id,
    parent: m.parent ? String(m.parent) : null,
    role: m.role,
    // Anonymous room questions: nobody sees who asked.
    author: m.anonymous ? null : m.author?._id ? { id: String(m.author._id), name: m.author.name } : null,
    anonymous: Boolean(m.anonymous),
    content: m.content,
    removed: Boolean(m.removedAt),
    status: m.status,
    error: m.error?.code ? { code: m.error.code, message: m.error.message } : null,
    model: m.model ?? null,
    tokens: m.tokens ?? { input: 0, output: 0 },
    latencyMs: m.latencyMs ?? null,
    suggestions: m.suggestions ?? [],
    citations: (m.citations ?? []).map((c) => ({ document: String(c.document), name: c.name, page: c.page, unit: c.unit ?? 'page', snippet: c.snippet })),
    images: (m.images ?? []).map((i) => ({ id: String(i.upload), name: i.name, mime: i.mime, url: signedUrl(i.upload) })),
    webSearch: Boolean(m.webSearch),
    sources: (m.sources ?? []).map((x) => ({ url: x.url, title: x.title, kind: x.kind })),
    searchQueries: m.searchQueries ?? [],
    searchSuggestions: m.searchSuggestions ?? '',
    searchProvider: m.searchProvider ?? null,
    branch: branch ?? m.branch ?? { index: 0, count: 1 },
    myRating: ratings.get(id)?.rating ?? null,
    myComment: ratings.get(id)?.comment ?? '',
    attachments: (m.attachments ?? []).map((a) => ({ name: a.name, text: a.text, chars: a.text.length })),
    reactions,
    myReactions: me ? (m.reactions ?? []).filter((r) => String(r.user) === me).map((r) => r.emoji) : [],
    variant: m.variant ?? null,
    thread: m.thread?.summary ? { chatId: m.thread.chat ? String(m.thread.chat) : null, summary: m.thread.summary, mergedAt: m.thread.mergedAt } : null,
    bookmarked: bookmarks.has(id),
    // Phase E: the badge (✓ checked / ⚠ disagreed / ? unsure); details come from /why.
    factCheck: m.factCheck?.verdict && m.factCheck.contentLength === m.content?.length
      ? { verdict: m.factCheck.verdict, confidence: m.factCheck.confidence, issues: (m.factCheck.issues ?? []).length, flags: (m.factCheck.flags ?? []).length }
      : null,
    createdAt: m.createdAt,
  };
}

// ---------------------------------------------------------------------------------------------
// The conversation as shown: the path from the first message to the active leaf. Each message
// carries branch { index, count } = its position among siblings (versions made by editing).

// leafId picks another end point (e.g. the question being re-answered by Regenerate).
export async function activePath(chat, leafId = chat.activeLeaf) {
  const all = await Message.find({ conversation: chat._id }).sort({ createdAt: 1, _id: 1 }).populate('author', 'name').lean();
  const byId = new Map(all.map((m) => [String(m._id), m]));
  const siblings = new Map();
  for (const m of all) {
    const key = String(m.parent ?? 'root');
    if (!siblings.has(key)) siblings.set(key, []);
    siblings.get(key).push(m);
  }
  let node = leafId ? byId.get(String(leafId)) : all.at(-1);
  const path = [];
  const seen = new Set();
  while (node && !seen.has(String(node._id))) {
    seen.add(String(node._id));
    path.unshift(node);
    node = node.parent ? byId.get(String(node.parent)) : null;
  }
  return path.map((m) => {
    const sibs = siblings.get(String(m.parent ?? 'root'));
    return { ...m, branch: { index: sibs.findIndex((s) => s._id.equals(m._id)), count: sibs.length } };
  });
}

async function myRatings(user, messageIds) {
  if (!messageIds.length) return new Map();
  const rows = await Feedback.find({ user: user._id, message: { $in: messageIds } }, { message: 1, rating: 1, comment: 1 }).lean();
  return new Map(rows.map((r) => [String(r.message), { rating: r.rating, comment: r.comment ?? '' }]));
}

export async function getChat(user, id) {
  const chat = await loadChat(user, id);
  return chatWithMessages(user, chat);
}

export async function chatWithMessages(user, chat) {
  const path = await activePath(chat);
  const ratings = await myRatings(user, path.filter((m) => m.role === 'assistant').map((m) => m._id));
  const saved = await Bookmark.find({ user: user._id, conversation: chat._id }, { message: 1 }).lean();
  const bookmarks = new Set(saved.map((b) => String(b.message)));
  const me = String(user._id);
  // Pinned messages (any branch), shown at the top of the chat.
  const pinnedIds = (chat.pinnedMessages ?? []).map(String);
  const pinnedDocs = pinnedIds.length ? await Message.find({ _id: { $in: pinnedIds }, conversation: chat._id }, { role: 1, content: 1 }).lean() : [];
  const byId = new Map(pinnedDocs.map((m) => [String(m._id), m]));
  const pins = pinnedIds.filter((id) => byId.has(id)).map((id) => {
    const m = byId.get(id);
    return { id, role: m.role, excerpt: m.content.replace(/\s+/g, ' ').trim().slice(0, 160) };
  });
  return {
    chat: serializeChat(chat, user),
    messages: path.map((m) => serializeMessage(m, { ratings, me, bookmarks })),
    pins,
  };
}

// Switching versions ("‹ 2/3 ›"): shows version `index` of the message's sibling group, then
// follows that branch down to its newest message, so the whole conversation that continued from
// that version comes back. The choice is saved on the chat (in a room, everyone sees it).
export async function switchBranch(user, chatId, { messageId, index }) {
  const chat = await loadChat(user, chatId);
  if (chat.replyingSince) {
    throw new HttpError(409, 'reply_in_progress', 'Wait for the current reply to finish before switching versions');
  }
  const message = await Message.findOne({ _id: messageId, conversation: chat._id }, { parent: 1 }).lean();
  if (!message) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  const all = await Message.find({ conversation: chat._id }, { parent: 1 }).sort({ createdAt: 1, _id: 1 }).lean();
  const children = new Map();
  for (const m of all) {
    const key = String(m.parent ?? 'root');
    if (!children.has(key)) children.set(key, []);
    children.get(key).push(m);
  }
  const versions = children.get(String(message.parent ?? 'root'));
  if (index >= versions.length) {
    throw new HttpError(400, 'no_such_version', `This message has ${versions.length} version${versions.length === 1 ? '' : 's'}`);
  }
  let node = versions[index];
  for (let kids = children.get(String(node._id)); kids?.length; kids = children.get(String(node._id))) node = kids.at(-1);
  await Conversation.updateOne({ _id: chat._id }, { $set: { activeLeaf: node._id } });
  chat.activeLeaf = node._id;
  return chatWithMessages(user, chat);
}

// ---------------------------------------------------------------------------------------------

export async function listChats(user, query) {
  // Temporary chats and side threads never appear in the list.
  const filter = { ...accessFilter(user), archivedAt: query.archived ? { $ne: null } : null, temporary: { $ne: true }, 'threadOf.chat': null };
  if (query.pinned !== undefined) filter.pinnedAt = query.pinned ? { $ne: null } : null;
  if (query.category) filter.category = query.category;
  if (query.tag) filter.tags = query.tag;
  if (query.q) filter.title = { $regex: escapeRegex(query.q), $options: 'i' };
  const [chats, total] = await Promise.all([
    Conversation.find(filter)
      // Pinned first (null pinnedAt sorts last when descending), then most recent.
      .sort({ pinnedAt: -1, lastMessageAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .populate('persona', 'name emoji'),
    Conversation.countDocuments(filter),
  ]);
  return {
    chats: chats.map((c) => serializeChat(c, user)),
    total,
    page: query.page,
    pages: Math.max(1, Math.ceil(total / query.limit)),
  };
}

export async function createChat(user, { title, category, personaId, tags, temporary = false, mode }) {
  const cleaned = mode ? cleanMode(mode) : null;
  const chat = await Conversation.create({
    ...(cleaned && { mode: cleaned }),
    owner: user._id,
    ...(temporary && { temporary: true, expiresAt: new Date(Date.now() + TEMPORARY_HOURS * 3600_000), title: 'Temporary chat' }),
    ...(title && { title, titleSource: 'user' }),
    ...(category && { category }),
    persona: await personaFor(user, personaId),
    ...(tags && { tags }),
  });
  await chat.populate('persona', PERSONA_FIELDS);
  return serializeChat(chat, user);
}

export async function updateChat(user, id, patch) {
  const chat = await loadChat(user, id, { owner: true });
  const $set = {};
  if (patch.title !== undefined) Object.assign($set, { title: patch.title, titleSource: 'user' });
  if (patch.category !== undefined) $set.category = patch.category;
  if (patch.personaId !== undefined) $set.persona = await personaFor(user, patch.personaId);
  if (patch.tags !== undefined) $set.tags = patch.tags;
  if (patch.pinned !== undefined) $set.pinnedAt = patch.pinned ? (chat.pinnedAt ?? new Date()) : null;
  if (patch.archived !== undefined) $set.archivedAt = patch.archived ? (chat.archivedAt ?? new Date()) : null;
  // A new mode starts a fresh score.
  if (patch.mode !== undefined) $set.mode = cleanMode(patch.mode) ?? { id: null };
  if (patch.devilsAdvocate !== undefined) $set.devilsAdvocate = patch.devilsAdvocate;
  const update = patch.mode !== undefined ? { $set, $unset: { modeResult: 1 } } : { $set };
  const updated = await Conversation.findByIdAndUpdate(chat._id, update,{ returnDocument: 'after', runValidators: true })
    .populate('persona', PERSONA_FIELDS);
  return serializeChat(updated, user);
}

export async function deleteChat(user, id) {
  const chat = await loadChat(user, id, { owner: true });
  return removeChats([chat._id]);
}

// Deletes chats with everything hanging off them: messages, ratings, bookmarks, share links and
// their side threads. Used by Delete, by account deletion and by the temporary-chat clean-up.
export async function removeChats(ids) {
  if (!ids.length) return { messages: 0 };
  const threads = await Conversation.find({ 'threadOf.chat': { $in: ids } }, { _id: 1 }).lean();
  const all = [...ids, ...threads.map((t) => t._id)];
  const [messages] = await Promise.all([
    Message.deleteMany({ conversation: { $in: all } }),
    Feedback.deleteMany({ conversation: { $in: all } }),
    Bookmark.deleteMany({ conversation: { $in: all } }),
    Share.deleteMany({ conversation: { $in: all } }),
    Upload.deleteMany({ conversation: { $in: all } }),
    Canvas.deleteMany({ conversation: { $in: all } }),
    RoomTodo.deleteMany({ chat: { $in: all } }),
    Poll.deleteMany({ conversation: { $in: all } }),
    Game.deleteMany({ chat: { $in: all } }),
  ]);
  await Conversation.deleteMany({ _id: { $in: all } });
  // Phase Q: their meaning vectors go too.
  const { removeChatVectors } = await import('./brain.service.js');
  await removeChatVectors(all);
  return { messages: messages.deletedCount };
}

// ---------------------------------------------------------------------------------------------
// Search across every chat the person can see: chat titles, and message text. Whole words go
// through the text index; if that finds nothing (part of a word, e.g. "photosyn"), a plain
// case-insensitive match is tried instead.

function snippet(content, q) {
  const text = content.replace(/\s+/g, ' ').trim();
  const first = q.split(/\s+/)[0].toLowerCase();
  const at = Math.max(0, text.toLowerCase().indexOf(first));
  const start = Math.max(0, at - 60);
  const end = Math.min(text.length, start + 180);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

export async function searchChats(user, { q, limit }) {
  const chats = await Conversation.find({ ...accessFilter(user), temporary: { $ne: true } }, { title: 1, lastMessageAt: 1 }).lean();
  const titles = new Map(chats.map((c) => [String(c._id), c.title]));
  const ids = chats.map((c) => c._id);
  const fields = { content: 1, role: 1, conversation: 1, createdAt: 1 };

  let hits = await Message.find({ $text: { $search: q }, conversation: { $in: ids } }, { ...fields, score: { $meta: 'textScore' } })
    .sort({ score: { $meta: 'textScore' } })
    .limit(limit)
    .lean();
  let mode = 'words';
  if (!hits.length) {
    hits = await Message.find({ conversation: { $in: ids }, content: { $regex: escapeRegex(q), $options: 'i' } }, fields)
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    mode = 'partial';
  }
  const titleRe = new RegExp(escapeRegex(q), 'i');
  return {
    q,
    mode,
    chats: chats.filter((c) => titleRe.test(c.title)).slice(0, 10).map((c) => ({ id: String(c._id), title: c.title, lastMessageAt: c.lastMessageAt })),
    messages: hits.map((h) => ({
      chat: { id: String(h.conversation), title: titles.get(String(h.conversation)) },
      message: { id: String(h._id), role: h.role, createdAt: h.createdAt, snippet: snippet(h.content, q) },
    })),
  };
}

export async function listTags(user) {
  const rows = await Conversation.aggregate([
    { $match: { owner: user._id } },
    { $unwind: '$tags' },
    { $group: { _id: '$tags', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  return rows.map((r) => ({ tag: r._id, count: r.count }));
}

// ---------------------------------------------------------------------------------------------
// Ratings on AI replies (the brief's "rate responses or provide feedback").

async function loadReply(user, chatId, messageId) {
  const chat = await loadChat(user, chatId);
  const reply = await Message.findOne({ _id: messageId, conversation: chat._id }, { role: 1, conversation: 1 }).lean();
  if (!reply) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  if (reply.role !== 'assistant') throw new HttpError(400, 'not_a_reply', 'Only AI replies can be rated');
  return { chat, reply };
}

export async function rateReply(user, chatId, messageId, { rating, comment }) {
  const { chat, reply } = await loadReply(user, chatId, messageId);
  const row = await Feedback.findOneAndUpdate(
    { message: reply._id, user: user._id },
    { $set: { rating, comment, conversation: chat._id } },
    { upsert: true, returnDocument: 'after', runValidators: true },
  );
  // Phase K: a helpful written comment earns a message (a few a day, once per reply).
  let earned = 0;
  if ((comment ?? '').trim().length >= 20) {
    const { earn } = await import('./credits.service.js');
    earned = await earn(user._id, 'feedback', { ref: String(reply._id) });
  }
  return { rating: row.rating, comment: row.comment, updatedAt: row.updatedAt, earned };
}

export async function removeRating(user, chatId, messageId) {
  const { reply } = await loadReply(user, chatId, messageId);
  await Feedback.deleteOne({ message: reply._id, user: user._id });
}
