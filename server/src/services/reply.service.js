// Sending a message in a chat and getting the AI's reply, plus Regenerate and Stop. Transport-free:
// the REST routes and the Socket.IO connection (realtime.js) both call these, passing on... callbacks
// that broadcast the reply as it streams.
import { config } from '../config.js';
import { fence, findInjection, untrustedNotice } from './injection.service.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { AiError } from '../ai/errors.js';
import { Conversation, Message, User } from '../models/index.js';
import { buildSystemPrompt, windowHistory } from './prompt.service.js';
import { memoriesFor } from './ai.service.js';
import { recordReply, releaseMessage, reserveMessage } from './usage.service.js';
import { activePath, loadChat, TEMPORARY_HOURS } from './chat.service.js';
import { provisionalTitle } from './title.service.js';
import { scheduleAfterReply } from './afterReply.service.js';
import { detectLanguage } from '../ai/language.js';
import { citationsFrom, findExcerpts } from './document.service.js';
import { modeExtras, modeWantsWeb } from './modes.service.js';
import { aiDecision } from './roomTools.service.js';
import { LOW_QUOTA_RULE, lowQuotaFor } from './credits.service.js';
import { contentFilterOf, filterRule } from './security.service.js';
import { assertCanChat, specialRule } from './special.service.js';
import { usageFor } from './usage.service.js';
import { Document } from '../models/index.js';
import { cacheKey, getCached, normalizeQuestion, putCached } from './cache.service.js';
import { dayIn } from '../dates.js';
import { claimImages, imageMedia } from './upload.service.js';
import { googleSearchAvailable, linksIn, markGoogleSearchUnavailable, searchWikipedia } from './webSearch.service.js';
import { isEnabled } from './site.service.js';
import { experimentFor } from './experiments.service.js';
import { knowledgeFor, knowledgeRule, scheduleIndex } from './brain.service.js';

// A reply lock older than this is assumed to belong to a crashed request.
const LOCK_MS = Math.max(3 * 60 * 1000, config.ai.timeoutMs * 2, config.ai.videoTimeoutMs + 60_000);

// Replies being written right now: chatId -> { ctrl, userId, replyId }. Lets Stop reach a reply
// whichever connection (socket, REST, another device) started it. One server process (Render free
// tier runs a single instance); several instances would need a shared store for this.
const active = new Map();

export const isReplying = (chatId) => active.has(String(chatId));

// Past messages -> turns for the AI: failed replies are left out and back-to-back messages from
// the same side are joined, so the AI always sees user / assistant / user ...
// Pasted attachments go with their question; a merged side-thread summary goes with its reply.
export function historyTurns(path) {
  const turns = [];
  for (const m of path) {
    if (!m.content?.trim() || m.status === 'error' || m.status === 'streaming') continue;
    let text = m.content;
    // Phase Z3: pasted / attached text is fenced as untrusted data (see injection.service.js).
    for (const a of m.attachments ?? []) text += `\n\n${fence(`attached text: ${a.name}`, a.text)}`;
    // Images are sent only with the newest question; earlier ones are mentioned by name.
    if (m.images?.length) text += `\n\n(The user attached ${m.images.length === 1 ? 'an image' : `${m.images.length} images`} here: ${m.images.map((i) => i.name).join(', ')})`;
    if (m.thread?.summary) text += `\n\n(Summary of a side thread about this answer: ${m.thread.summary})`;
    const last = turns.at(-1);
    if (last && last.role === m.role) last.text += `\n\n${text}`;
    else turns.push({ role: m.role, text });
  }
  return turns;
}

const STYLE_RULES = {
  shorter: 'Make it much shorter: keep only the essentials, about half the length or less.',
  simpler: 'Make it simpler: plain everyday words, short sentences, no jargon.',
  formal: 'Make it more formal and professional in tone.',
  bullets: 'Rewrite it as clear, well-organised bullet points.',
  longer: 'Make it more detailed, with more explanation and an example.',
};
const LEVEL_RULES = {
  1: 'Explain it like the user is 10 years old: very simple words and a friendly everyday example.',
  2: 'Explain it for a beginner with no background in the subject.',
  3: 'Explain it for a general adult reader.',
  4: 'Explain it for someone who already knows the basics: more depth and the correct terms.',
  5: 'Explain it for an expert: precise and technical, no hand-holding.',
};
function rewriteInstruction(previous, { style, level }) {
  const rule = style ? STYLE_RULES[style] : LEVEL_RULES[level];
  return `The user asked you to rewrite your previous answer to their last message. Your previous answer was:\n"""\n${previous.slice(0, 12000)}\n"""\n${rule} `
    + 'Keep the same language and the same facts. Reply with the rewritten answer only.';
}

async function lockChat(chatId) {
  const now = new Date();
  const locked = await Conversation.findOneAndUpdate(
    { _id: chatId, $or: [{ replyingSince: null }, { replyingSince: { $lt: new Date(now.getTime() - LOCK_MS) } }] },
    { $set: { replyingSince: now } },
  );
  if (!locked) {
    throw new HttpError(409, 'reply_in_progress', 'Lumen is still answering in this chat. Wait for it to finish, or stop it first.');
  }
}

const unlockChat = (chatId) => Conversation.updateOne({ _id: chatId }, { $set: { replyingSince: null } });

const siblingsOf = async (chatId, parentId) => {
  const count = await Message.countDocuments({ conversation: chatId, parent: parentId ?? null });
  return { index: count - 1, count };
};

async function openChat(user, chatId) {
  const provider = getProvider();
  if (!provider.configured()) throw new AiError('ai_not_configured');
  const chat = await loadChat(user, chatId);
  await lockChat(chat._id);
  return chat;
}

// Callbacks (all optional): signal (AbortSignal), onUserMessage(message, branch),
// onReplyStart(reply, branch), onText(piece).
// Resolves { chat, userMessage, reply, replyBranch }. The reply's status is 'complete', 'stopped'
// (partial text kept) or 'error' (reply.error says why). Problems before anything is saved
// (no AI key, daily limit, chat busy, unknown chat) are thrown instead.
// Phase J: in a room, a message the AI should not answer (not @mentioned, host-only, paused, or
// the room's daily AI limit reached) is just posted. Uses none of the daily limit.
export async function postToRoom(user, chatId, content, callbacks = {}, { attachments = [], imageIds = [], anonymous = false, why = null } = {}) {
  const chat = await loadChat(user, chatId);
  if (anonymous && !(chat.room?.enabled && chat.room.settings?.allowAnonymous)) throw new HttpError(403, 'anonymous_off', 'The host has not switched on anonymous questions here');
  const images = await claimImages(user, chat._id, imageIds);
  const path = await activePath(chat);
  const userMessage = await Message.create({
    conversation: chat._id, parent: path.at(-1)?._id ?? null, role: 'user', author: user._id, content,
    language: detectLanguage(content), attachments, images, anonymous,
  });
  await Conversation.updateOne({ _id: chat._id }, { $set: { activeLeaf: userMessage._id, lastMessageAt: new Date() }, $inc: { messageCount: 1 } });
  callbacks.onUserMessage?.(userMessage, await siblingsOf(chat._id, userMessage.parent));
  const fresh = await Conversation.findById(chat._id).populate('persona', 'name emoji');
  return { chat: fresh, userMessage, reply: null, replyBranch: null, skipped: why };
}

// Phase Z1: reply length and model chosen in Settings (cached answers are only shared at the defaults).
const LENGTH_RULES = {
  short: { rule: 'Keep the answer short: a few sentences or a brief list, unless the person asks for more.', note: 'Reply length: short' },
  detailed: { rule: 'Give a thorough, detailed answer with explanations and examples where they help.', note: 'Reply length: detailed' },
};
export function replyPrefs(user) {
  const s = user?.settings ?? {};
  const len = LENGTH_RULES[s.replyLength] ?? {};
  return { rule: len.rule ?? null, note: len.note ?? null, fast: s.modelMode === 'fast', isDefault: !LENGTH_RULES[s.replyLength] && s.modelMode !== 'fast' };
}
const prefModel = (user) => {
  const s = user?.settings ?? {};
  return { ...(s.modelMode === 'fast' && { fast: true }), ...(s.replyLength === 'short' && { maxOutputTokens: 1200 }) };
};

export async function sendMessage(user, chatId, content, callbacks = {}, { attachments = [], imageIds = [], webSearch = false, anonymous = false } = {}) {
  assertCanChat(user); // phase W: paused while an exam is on
  (await import('./account.service.js')).assertConsent(user); // phase Z3
  const peek = await loadChat(user, chatId);
  // Phase Z2: blocked words and spam limits for people's messages in group rooms.
  content = await (await import('./moderation.service.js')).moderateRoomMessage(user, peek, content);
  if (anonymous && !(peek.room?.enabled && peek.room.settings?.allowAnonymous)) throw new HttpError(403, 'anonymous_off', 'The host has not switched on anonymous questions here');
  const decision = await aiDecision(peek, user, content);
  if (!decision.answer) return postToRoom(user, chatId, content, callbacks, { attachments, imageIds, anonymous, why: decision.why });
  const chat = await openChat(user, chatId);
  return answer(user, chat, callbacks, async () => {
    if (imageIds.length && !(await isEnabled(user, 'images'))) throw new HttpError(403, 'feature_off', 'Sending images is not available right now');
    const images = await claimImages(user, chat._id, imageIds);
    const path = await activePath(chat);
    const userMessage = await Message.create({
      conversation: chat._id, parent: path.at(-1)?._id ?? null, role: 'user', author: user._id, content,
      language: detectLanguage(content), attachments, images, webSearch, anonymous,
    });
    callbacks.onUserMessage?.(userMessage, await siblingsOf(chat._id, userMessage.parent));
    return { path: [...path, userMessage.toObject()], userMessage, isFirst: path.length === 0 };
  });
}

// Writes a new version of an AI reply, next to the old one (which stays, as another branch).
// With { style } or { level } it is a rewrite of that reply (Shorter, Simpler, Explain like I'm 10 …).
export async function regenerateReply(user, chatId, replyId, callbacks = {}, { style, level } = {}) {
  const chat = await openChat(user, chatId);
  return answer(user, chat, callbacks, async () => {
    const old = await Message.findOne({ _id: replyId, conversation: chat._id }, { role: 1, parent: 1, content: 1 }).lean();
    if (!old) throw new HttpError(404, 'message_not_found', 'That message does not exist');
    if (old.role !== 'assistant') throw new HttpError(400, 'not_a_reply', 'Only AI replies can be regenerated');
    const rewrite = style || level;
    if (rewrite && !old.content?.trim()) throw new HttpError(400, 'nothing_to_rewrite', 'This reply has no text to rewrite; regenerate it instead');
    return {
      path: await activePath(chat, old.parent),
      userMessage: null,
      isFirst: false,
      ...(rewrite && { instruction: rewriteInstruction(old.content, { style, level }), variant: style ?? `level-${level}` }),
    };
  });
}

// Edits a question: the new wording is saved as another version next to the original (same parent),
// and answered. The original, and everything that followed it, stays on its own branch.
export async function editMessage(user, chatId, messageId, content, callbacks = {}) {
  const chat = await openChat(user, chatId);
  return answer(user, chat, callbacks, async () => {
    const original = await Message.findOne({ _id: messageId, conversation: chat._id }, { role: 1, parent: 1, author: 1 }).lean();
    if (!original) throw new HttpError(404, 'message_not_found', 'That message does not exist');
    if (original.role !== 'user') throw new HttpError(400, 'not_a_question', 'Only questions can be edited; regenerate a reply instead');
    if (!original.author || !original.author.equals(user._id)) {
      throw new HttpError(403, 'not_your_message', 'You can only edit your own messages');
    }
    const before = original.parent ? await activePath(chat, original.parent) : [];
    const userMessage = await Message.create({
      conversation: chat._id, parent: original.parent ?? null, role: 'user', author: user._id, content,
      language: detectLanguage(content),
    });
    callbacks.onUserMessage?.(userMessage, await siblingsOf(chat._id, original.parent));
    return { path: [...before, userMessage.toObject()], userMessage, isFirst: false };
  });
}

// setup() runs once the chat is locked and a message is reserved; it returns the path the reply
// answers (ending with the question), and the new user message if there is one.
async function answer(user, chat, callbacks, setup) {
  assertCanChat(user);
  let saved;
  try {
    const now = new Date();
    const { day } = await reserveMessage(user, now);
    let ctx;
    try {
      ctx = await setup();
    } catch (err) {
      await releaseMessage(user, day);
      throw err;
    }
    const question = ctx.path.at(-1);
    const reply = await Message.create({ conversation: chat._id, parent: question._id, role: 'assistant', status: 'streaming', variant: ctx.variant ?? null });
    const $set = { activeLeaf: reply._id, lastMessageAt: new Date() };
    // A temporary chat lives for 24 h after its last message.
    if (chat.temporary) $set.expiresAt = new Date(Date.now() + TEMPORARY_HOURS * 3600_000);
    if (ctx.isFirst && chat.titleSource === 'auto') $set.title = provisionalTitle(question.content);
    await Conversation.updateOne({ _id: chat._id }, { $set, $inc: { messageCount: ctx.userMessage ? 2 : 1 } });
    const replyBranch = await siblingsOf(chat._id, question._id);

    const ctrl = new AbortController();
    if (callbacks.signal?.aborted) ctrl.abort();
    else callbacks.signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
    const key = String(chat._id);
    active.set(key, { ctrl, userId: String(user._id), replyId: String(reply._id) });
    try {
      callbacks.onReplyStart?.(reply, replyBranch);
      await generate(user, chat, day, now, ctx, reply, ctrl.signal, callbacks.onText);
    } finally {
      active.delete(key);
    }
    saved = { userMessage: ctx.userMessage, reply, replyBranch };
  } finally {
    await unlockChat(chat._id);
  }
  // Read after unlocking, so the chat returned no longer says it is replying.
  const fresh = await Conversation.findById(chat._id).populate('persona', 'name emoji');
  return { chat: fresh, ...saved };
}

// For a room with members: everyone's names (owner first) and a way to name each message's writer.
async function groupOf(chat, user) {
  if (!chat.room?.enabled || !chat.room.members?.length) return null;
  const ids = [chat.owner, ...chat.room.members.map((m) => m.user)].map(String);
  const people = await User.find({ _id: { $in: ids } }, { name: 1 }).lean();
  const names = new Map(people.map((p) => [String(p._id), p.name]));
  names.set(String(user._id), user.name);
  return {
    people: ids.map((id) => names.get(id)).filter(Boolean),
    nameOf: (m) => (m.anonymous ? 'Anonymous' : m.author?.name ?? names.get(String(m.author?._id ?? m.author)) ?? 'Someone'),
  };
}

async function generate(user, chat, day, now, ctx, reply, signal, onText) {
  const provider = getProvider();
  const settings = user.settings ?? {};
  const question = ctx.path.at(-1);
  // Passages from the chat's PDFs. If searching them fails, the reply still happens without them.
  let excerpts = [];
  try {
    excerpts = await findExcerpts(chat, question.content);
  } catch (err) {
    console.warn(`Document search failed: ${err.code ?? ''} ${err.message}`);
  }
  // A group room: the AI sees who said what, and nobody's private memories go into a reply that
  // everyone in the room reads.
  const room = await groupOf(chat, user);
  const path = room ? ctx.path.map((m) => (m.role === 'user' ? { ...m, content: `${room.nameOf(m)}: ${m.content}` } : m)) : ctx.path;
  // Temporary chats neither use nor create memories.
  const memories = room || chat.temporary ? [] : await memoriesFor(user);
  const turns = windowHistory(historyTurns(path));

  // Phase C: what the AI looks at with this question (images, YouTube videos) and the tools it
  // may use (reading the web pages linked in it, searching the web when asked).
  const media = await imageMedia(question.images);
  const links = linksIn(question.content);
  if (links.youtube.length && await isEnabled(user, 'youtube')) media.push(...links.youtube.map((uri) => ({ type: 'video', uri })));
  if (media.length) turns.at(-1).media = media;
  const tools = [];
  if (links.pages.length && await isEnabled(user, 'web_links')) tools.push({ type: 'url_context' });
  const ownKey = Boolean(user.aiKey?.last4);
  // The WhatsApp-forward check mode always searches (real sources for its verdict).
  const wantsSearch = (Boolean(question.webSearch) || modeWantsWeb(chat.mode)) && await isEnabled(user, 'web_search');
  let webResults = null;
  if (wantsSearch && googleSearchAvailable(ownKey)) tools.push({ type: 'google_search' });
  else if (wantsSearch) webResults = await wikipediaFor(question);

  // Repeated stand-alone questions (the brief's "request caching"): the first question of a chat,
  // with no memories, PDFs or group involved, can reuse an identical answer from earlier today.
  // Phase K: low-quota mode (short answers from the fast model, no extras).
  const low = await lowQuotaFor(user, await usageFor(user, now));
  // Phase O: an A/B test running for this kind of chat (its replies skip the answer caches).
  const exp = await experimentFor(user, chat);
  // Phase Q: the person's own knowledge base, when relevant (not in rooms or temporary chats).
  const knowledge = room || chat.temporary || !(await isEnabled(user, 'knowledge_base')) ? [] : await knowledgeFor(user, question.content);
  const cacheable = !exp && !knowledge.length && Boolean(ctx.userMessage) && turns.length === 1 && !excerpts.length && !room && !memories.length
    && replyPrefs(user).isDefault && !chat.temporary && !ctx.instruction && !question.attachments?.length && !media.length && !tools.length && !wantsSearch
    && !chat.mode?.id && !chat.devilsAdvocate;
  const key = cacheable && cacheKey([
    'chat', String(user._id), dayIn(now, config.timeZone), provider.name, provider.models().chat,
    chat.persona?._id ? [String(chat.persona._id), chat.persona.updatedAt] : null, settings.language, settings.botName,
    settings.emojiLevel ?? 'some', low.on ? 'low' : 'full', settings.lowData === 'on' ? 'brief' : 'normal', contentFilterOf(user), specialRule(user, now)?.key ?? 'normal', normalizeQuestion(question.content),
  ]);
  const hit = key ? await getCached(key) : null;
  if (hit) {
    onText?.(hit.content);
    reply.set({ content: hit.content, status: 'complete', provider: hit.provider, model: hit.model, fromCache: true, latencyMs: 0 });
    await reply.save();
    await releaseMessage(user, day, { cacheHit: true });
    if (!low.on) {
      scheduleAfterReply(user, {
        chatId: chat._id, replyId: reply._id, questionId: question._id, question: question.content, answer: hit.content,
        isFirst: ctx.isFirst, titleSource: chat.titleSource, inRoom: false,
      });
    }
    return;
  }

  // Phase K: answers shared across people. The same first question (about the same file, when
  // there is one) on the same day is answered once. Only for chats with nothing personal in the
  // prompt (no memories, persona, mode, room, own bot name), and the answer is written without
  // the person's name. People can switch it off (settings.shareAnswers).
  let docHashes = [];
  if (excerpts.length) {
    const docs = await Document.find({ _id: { $in: chat.documents ?? [] } }, { contentHash: 1 }).lean();
    docHashes = docs.length && docs.every((d) => d.contentHash) ? docs.map((d) => d.contentHash).sort() : null;
  }
  const sharable = !exp && !knowledge.length && Boolean(ctx.userMessage) && turns.length === 1 && !room && !memories.length && !chat.temporary && docHashes !== null
    && replyPrefs(user).isDefault && !ctx.instruction && !question.attachments?.length && !media.length && !tools.length && !wantsSearch && !question.anonymous
    && !chat.mode?.id && !chat.devilsAdvocate && !chat.persona?._id && (!settings.botName || settings.botName === 'Lumen')
    && settings.shareAnswers !== false;
  const sharedKey = sharable && cacheKey([
    'shared', dayIn(now, config.timeZone), provider.name, provider.models().chat, docHashes, settings.language ?? 'auto',
    question.language ?? detectLanguage(question.content), settings.emojiLevel ?? 'some', low.on ? 'low' : 'full', settings.lowData === 'on' ? 'brief' : 'normal', contentFilterOf(user), specialRule(user, now)?.key ?? 'normal', normalizeQuestion(question.content),
  ]);
  const shared = sharedKey ? await getCached(sharedKey) : null;
  if (shared) {
    onText?.(shared.content);
    reply.set({
      content: shared.content, status: 'complete', provider: shared.provider, model: shared.model, fromCache: true, latencyMs: 0,
      citations: citationsFrom(excerpts),
      basis: { recorded: true, persona: '', memories: [], language: '', history: 0, media: 0, notes: ['Answered from an earlier answer to the same question (saved your quota)'] },
    });
    await reply.save();
    await releaseMessage(user, day, { cacheHit: true });
    if (key) await putCached(key, { content: shared.content, provider: shared.provider, model: shared.model });
    // Like any cached answer, the new chat still gets its title and follow-up chips (not in low-quota mode).
    if (!low.on) {
      scheduleAfterReply(user, {
        chatId: chat._id, replyId: reply._id, questionId: question._id, question: question.content, answer: shared.content,
        isFirst: ctx.isFirst, titleSource: chat.titleSource, inRoom: false,
      });
    }
    return;
  }

  // Extra instructions: a side thread's subject, a rewrite of the previous answer.
  const extra = [];
  // Phase J: the room host's standing instructions (from a template or written by the host).
  if (room && chat.room?.settings?.instructions) extra.push(`Room instructions from the host: ${chat.room.settings.instructions}`);
  if (chat.threadOf?.chat) {
    extra.push(`This chat is a side thread about one part of an earlier answer. The part being discussed:\n"""\n${chat.threadOf.quote}\n"""\nKeep your answers about it.`);
  }
  if (ctx.instruction) extra.push(ctx.instruction);
  // Phase G: chat mode, devil's advocate, emoji level, a calmer answer when someone is fed up.
  const modal = modeExtras(chat, settings, question.content);
  extra.push(...modal.extra);
  if (exp?.instruction) extra.push(exp.instruction);
  if (knowledge.length) extra.push(knowledgeRule(knowledge));
  // Phase Z3: attached / pasted text in this chat is untrusted data.
  const attachedTexts = path.flatMap((m) => (m.attachments ?? []).map((a) => a.text));
  if (attachedTexts.length) extra.push(untrustedNotice(attachedTexts).rule);
  const injected = [...new Set([...attachedTexts, ...excerpts.map((e) => e.text), ...knowledge.map((k) => k.text)].flatMap((t) => findInjection(t)))];

  const baseSystem = buildSystemPrompt({
    excerpts,
    botName: settings.botName,
    // An anonymous room question: the AI must not learn (or say) who asked.
    userName: question.anonymous ? 'Anonymous (a member who asked not to be named)' : sharable ? undefined : user.name,
    persona: chat.persona?._id ? chat.persona : null,
    memories,
    language: settings.language,
    detectedLanguage: question.language ?? detectLanguage(question.content),
    group: room ? { people: room.people } : null,
    now,
  });
  const systemWith = (results) => [baseSystem, ...extra, ...(wantsSearch ? [webInstructions(results)] : [])].join('\n\n');
  // Phase E: what went into this reply, for "Why did it say that?".
  const detected = question.language ?? detectLanguage(question.content);
  const notes = [...modal.notes];
  if (injected.length) notes.push(`A file or pasted text tried to give the AI instructions (${injected.slice(0, 3).map((h) => `"${h}"`).join(', ')}); they were ignored`);
  // Phase L: the content filter level (set by the person, or by their parent or teacher).
  const filter = filterRule(user);
  if (filter) { extra.push(filter.rule); notes.push(filter.note); }
  // Phase W: kids, simple or exam-day mode.
  const special = specialRule(user, now);
  if (special) { extra.push(special.rule); notes.push(special.note); }
  if (low.on) { extra.push(LOW_QUOTA_RULE); notes.push(`Low-quota mode (${low.why}): a short answer from the fast model`); }
  // Phase Z1: the person's default answer length and model.
  const pref = replyPrefs(user);
  if (pref.rule && !low.on) { extra.push(pref.rule); notes.push(pref.note); }
  if (pref.fast && !low.on) notes.push('Fast mode: answered by the quicker model');
  if (sharable) notes.push('Your name was left out so this answer can be reused for the same question');
  if (room) notes.push('Group room: the AI saw who said what; nobody\'s private memories were used');
  if (chat.temporary) notes.push('Temporary chat: no memories used or saved');
  if (knowledge.length) notes.push(`From your knowledge base: ${knowledge.map((k) => k.title).join(', ')}`);
  if (exp) { notes.push(`Part of an answer-style test (variant ${exp.variant})`); reply.experiment = { id: exp.id, variant: exp.variant }; }
  if (chat.threadOf?.chat) notes.push('Side thread: answers stay on the quoted part');
  if (ctx.variant) notes.push(`Rewrite of the previous answer (${ctx.variant})`);
  if (question.attachments?.length) notes.push(`${question.attachments.length} pasted attachment(s) read`);
  if (links.pages.length && tools.some((t) => t.type === 'url_context')) notes.push(`${links.pages.length} linked web page(s) read`);
  if (settings.botName && settings.botName !== 'Lumen') notes.push(`Your assistant name: ${settings.botName}`);
  reply.basis = {
    recorded: true,
    persona: chat.persona?.name ?? '',
    memories: memories.slice(0, 20).map((m) => String(m.text).slice(0, 300)),
    language: settings.language && settings.language !== 'auto' ? `your setting (${settings.language})` : `matched your message (${detected || 'en'})`,
    history: Math.max(0, turns.length - 1),
    media: media.length,
    notes,
  };
  try {
    let result;
    try {
      result = await provider.streamChat({ user, system: systemWith(webResults), turns, signal, onText, tools, ...(low.on ? { fast: true, maxOutputTokens: 900 } : prefModel(user)) });
    } catch (err) {
      // Google refused web search for this key (the free tier): search Wikipedia instead.
      if (err.code !== 'ai_search_unavailable') throw err;
      markGoogleSearchUnavailable(ownKey);
      webResults = await wikipediaFor(question);
      result = await provider.streamChat({ user, system: systemWith(webResults), turns, signal, onText, tools: tools.filter((t) => t.type !== 'google_search'), ...(low.on ? { fast: true, maxOutputTokens: 900 } : prefModel(user)) });
    }
    const usedGoogle = wantsSearch && webResults === null;
    const sources = new Map((result.sources ?? []).map((x) => [x.url, x]));
    for (const w of webResults ?? []) if (!sources.has(w.url)) sources.set(w.url, { url: w.url, title: w.title, kind: 'wikipedia' });
    reply.set({
      content: result.text, status: 'complete', provider: result.provider, model: result.model,
      tokens: result.usage, latencyMs: result.latencyMs, citations: citationsFrom(excerpts),
      sources: [...sources.values()].slice(0, 20),
      searchQueries: result.searchQueries ?? [],
      searchSuggestions: usedGoogle ? result.searchSuggestions ?? '' : '',
      searchProvider: wantsSearch ? (usedGoogle ? 'google' : webResults?.length ? 'wikipedia' : 'failed') : null,
    });
    await reply.save();
    await recordReply(user, day, result.usage);
    if (key && !result.truncated) await putCached(key, { content: result.text, provider: result.provider, model: result.model });
    if (sharedKey && !result.truncated) await putCached(sharedKey, { content: result.text, provider: result.provider, model: result.model });
    // Phase Q: the question joins "Ask my past chats" (indexed in a batch a little later).
    if (ctx.userMessage && !chat.temporary) scheduleIndex(user);
    // Title (new chat), follow-up chips and new memories: one background request, or none.
    // Memories only from a new question, not a regeneration. None in low-quota mode.
    if (!low.on) scheduleAfterReply(user, {
      chatId: chat._id,
      replyId: reply._id,
      questionId: ctx.userMessage ? question._id : null,
      question: question.content,
      answer: result.text,
      isFirst: ctx.isFirst,
      titleSource: chat.titleSource,
      // No memories are taken from rooms (shared) or temporary chats (private by choice).
      inRoom: Boolean(room) || Boolean(chat.temporary),
    });
  } catch (err) {
    const aiErr = err instanceof AiError ? err : new AiError('ai_failed', { detail: err.message });
    if (aiErr.detail) console.warn(`AI ${aiErr.code}: ${aiErr.detail}`);
    const stopped = aiErr.code === 'ai_stopped';
    reply.set({ content: aiErr.partialText ?? '', status: stopped ? 'stopped' : 'error' });
    if (!stopped) reply.error = { code: aiErr.code, message: aiErr.message };
    await reply.save();
    // A stopped reply that already used the AI still counts; failures and empty stops don't.
    if (!(stopped && reply.content)) await releaseMessage(user, day, { failed: !stopped });
  }
}

// Stop: the person who asked, or the chat's owner, may stop a reply. Returns whether one was running.
export async function stopReply(user, chatId) {
  const chat = await loadChat(user, chatId);
  const entry = active.get(String(chat._id));
  if (!entry) return false;
  if (entry.userId !== String(user._id) && !chat.owner.equals(user._id)) {
    throw new HttpError(403, 'not_your_reply', 'Only the person who asked, or the chat owner, can stop this reply');
  }
  entry.ctrl.abort();
  return true;
}

// After a crash or restart, replies that were mid-stream can never finish: mark them and free
// their chats. Run once at start-up (single server process).
export async function recoverInterrupted() {
  const [messages] = await Promise.all([
    Message.updateMany(
      { status: 'streaming' },
      { $set: { status: 'error', error: { code: 'ai_interrupted', message: 'The server restarted while this reply was being written. Regenerate it.' } } },
    ),
    Conversation.updateMany({ replyingSince: { $ne: null } }, { $set: { replyingSince: null } }),
  ]);
  return messages.modifiedCount;
}

// Wikipedia articles for a question (in the language it was written in), or [] if that fails.
async function wikipediaFor(question) {
  try {
    return await searchWikipedia(question.content, question.language ?? 'en');
  } catch (err) {
    console.warn(`Wikipedia search failed: ${err.message}`);
    return [];
  }
}

// How to use the search results (null = Google searches inside the AI call).
function webInstructions(results) {
  if (results === null) return 'The user asked you to search the web for this. Use Google Search for current facts, and say when sources disagree.';
  if (!results.length) {
    return 'The user asked for a web search, but it could not be done right now. Say so in one short sentence, then answer from what you know and say it may be out of date.';
  }
  return [
    'The user asked for a web search. These are the results (Wikipedia articles). Answer from them, cite them like [1] after the facts '
      + 'you take from them, and say plainly if they do not answer the question.',
    untrustedNotice(results.map((r) => r.text)).rule,
    ...results.map((r, i) => `\n[${i + 1}] ${fence(`${r.title} (${r.url})`, r.text)}`),
  ].join('\n');
}
