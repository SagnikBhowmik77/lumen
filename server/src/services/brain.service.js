// Phase Q: the second brain.
//   Ask my past chats: the person's own questions are turned into meaning vectors (Gemini
//     embeddings, batched in the background so each question costs a share of one request). A
//     search finds past questions by meaning, shows the answers they got, and can write one
//     answer from them (one AI request, citing the chats).
//   "You asked this before": before a new chat's first question is sent, a very similar earlier
//     question is shown with its answer (saves a reply from the daily quota).
//   Related chats: chats whose questions point the same way.
//   Knowledge base: notes, snippets and links (the page is read once). The most relevant ones are
//     added to replies when the person allows it, and named in "Why did it say that?".
//   Smart folders: chats matching a meaning query ("JavaScript") and/or tags and a category.
import crypto from 'node:crypto';
import { fence, untrustedNotice } from './injection.service.js';
import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from '../errors.js';
import { embedTexts } from '../ai/gemini.js';
import { getProvider } from '../ai/provider.js';
import { ChatVector, Conversation, KnowledgeItem, Message, QuestionVector, SmartFolder } from '../models/index.js';
import { accessFilter } from './chat.service.js';
import { track } from './background.js';

const DAY_MS = 86_400_000;
const clip = (t, n) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
// A reply as plain text for short previews (no Markdown marks).
const plain = (t) => String(t ?? '').replace(/```[\s\S]*?```/g, ' [code] ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`#>|]+/g, '');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const norm = (a) => Math.sqrt(dot(a, a)) || 1;
export const cosine = (a, b) => (a?.length && b?.length === a.length ? dot(a, b) / (norm(a) * norm(b)) : 0);

// How close two questions must be (cosine of their Gemini embeddings). Measured live on
// gemini-embedding-2 (2026-11-25): the same question reworded 0.96, in Bengali vs English 0.92,
// near topic 0.80, same topic but a different question 0.66, unrelated 0.50-0.54.
export const THRESHOLDS = { search: 0.6, askedBefore: 0.88, related: 0.68, knowledge: 0.65 };

// Questions are embedded the same way everywhere, so they can be compared with each other.
const asQuestion = (text) => `task: question answering | query: ${clip(text, 1500)}`;
const asDocument = (title, text) => `title: ${clip(title, 120)} | text: ${clip(text, 3000)}`;

// A few minutes' memory of fresh question vectors (the "asked before" check, then the indexer,
// reuse one embedding instead of paying for two).
const recent = new Map();
const debounce = new Map();
const remember = (text, vector) => { recent.set(sha(text), { vector, at: Date.now() }); if (recent.size > 500) recent.delete(recent.keys().next().value); };
const recall = (text) => { const r = recent.get(sha(text)); return r && Date.now() - r.at < 10 * 60_000 ? r.vector : null; };
export function __resetBrain() { recent.clear(); for (const t of debounce.values()) clearTimeout(t); debounce.clear(); }

export async function embedQuestion(text) {
  const hit = recall(text);
  if (hit) return hit;
  const [v] = await embedTexts([asQuestion(text)]);
  remember(text, v);
  return v;
}

// ---------------------------------------------------------------------------------------------
// Indexing the person's questions (background, batched)

// Called after each reply: indexes this person's new questions a little later, in one request.
export function scheduleIndex(user, delayMs = 20_000) {
  const key = String(user._id);
  if (debounce.has(key)) return;
  const timer = setTimeout(() => {
    debounce.delete(key);
    track(indexQuestions(user._id), 'Question index');
  }, delayMs);
  timer.unref?.();
  debounce.set(key, timer);
}

// Embeds up to `limit` of the person's questions that have no vector yet (newest first).
export async function indexQuestions(userId, { limit = 60 } = {}) {
  const done = new Set((await QuestionVector.find({ user: userId }, { message: 1 }).sort({ at: -1 }).limit(5000).lean()).map((q) => String(q.message)));
  const candidates = await Message.find({ author: userId, role: 'user' }, { content: 1, conversation: 1, createdAt: 1 })
    .sort({ createdAt: -1 }).limit(limit * 4).lean();
  const todo = candidates.filter((m) => !done.has(String(m._id)) && String(m.content ?? '').trim().length >= 8).slice(0, limit);
  if (!todo.length) return 0;
  // Only chats that still exist, are not temporary and not in the trash.
  const chats = new Set((await Conversation.find({ _id: { $in: todo.map((m) => m.conversation) }, temporary: { $ne: true }, deletedAt: null }, { _id: 1 }).lean()).map((c) => String(c._id)));
  const items = todo.filter((m) => chats.has(String(m.conversation)));
  if (!items.length) return 0;
  const need = items.filter((m) => !recall(m.content));
  const fresh = need.length ? await embedTexts(need.map((m) => asQuestion(m.content))) : [];
  need.forEach((m, i) => remember(m.content, fresh[i]));
  let saved = 0;
  for (const m of items) {
    const vector = recall(m.content);
    try {
      await QuestionVector.create({ user: userId, chat: m.conversation, message: m._id, text: clip(m.content, 590), vector, at: m.createdAt });
    } catch (err) { if (err.code === 11000) continue; throw err; }
    saved++;
    const unit = vector.map((x) => x / norm(vector));
    const cv = await ChatVector.findOne({ user: userId, chat: m.conversation });
    if (cv) { cv.sum = cv.sum.map((x, j) => x + unit[j]); cv.count += 1; await cv.save(); }
    else await ChatVector.create({ user: userId, chat: m.conversation, sum: unit, count: 1 });
  }
  return saved;
}

export async function brainStatus(user) {
  const [indexed, questions, knowledge, folders] = await Promise.all([
    QuestionVector.countDocuments({ user: user._id }),
    Message.countDocuments({ author: user._id, role: 'user' }),
    KnowledgeItem.countDocuments({ user: user._id }),
    SmartFolder.countDocuments({ user: user._id }),
  ]);
  return { indexed, questions, knowledge, folders };
}

// ---------------------------------------------------------------------------------------------
// Ask my past chats

// The reply a question got (the newest answer to it).
async function answersFor(questionIds) {
  const replies = await Message.find({ parent: { $in: questionIds }, role: 'assistant', status: 'complete' }, { parent: 1, content: 1, createdAt: 1 }).sort({ createdAt: -1 }).lean();
  const map = new Map();
  for (const r of replies) if (!map.has(String(r.parent))) map.set(String(r.parent), r);
  return map;
}

// "What did Lumen say about my resume?" → "my resume". Seen live: the wrapper words pulled the
// match below the threshold (0.60), while a bare topic matches its questions well (0.78).
export function topicOf(q) {
  const topic = String(q).trim()
    .replace(/^(please\s+)?(find|show|search|look\s+up)\s+(me\s+)?(my\s+)?((old|past|earlier|previous)\s+)?(chats?|conversations?|questions?)\s+(about|on|for|where)\s+/i, '')
    .replace(/^(what|when|where|how|which)\s+(did|do|have|has)\s+(lumen|you|the\s+bot|the\s+ai|ai|it|i)\s+(say|said|tell|told|mention(ed)?|suggest(ed)?|recommend(ed)?|answer(ed)?|ask(ed)?|write|wrote)\s+(me\s+|you\s+)?(about|on|regarding|for)?\s*/i, '')
    .replace(/[?.!]+$/, '').trim();
  return topic.length >= 2 ? topic : String(q).trim();
}

export async function searchPast(user, { q, days = null, limit = 8 }) {
  const vector = await embedQuestion(topicOf(q));
  const filter = { user: user._id, ...(days && { at: { $gte: new Date(Date.now() - days * DAY_MS) } }) };
  const rows = await QuestionVector.find(filter, { chat: 1, message: 1, text: 1, vector: 1, at: 1 }).sort({ at: -1 }).limit(3000).lean();
  const scored = rows.map((r) => ({ r, score: cosine(vector, r.vector) })).filter((x) => x.score >= THRESHOLDS.search).sort((a, b) => b.score - a.score);
  // Only chats the person can still open.
  const visible = new Map((await Conversation.find({ _id: { $in: [...new Set(scored.map((x) => String(x.r.chat)))] }, ...accessFilter(user) }, { title: 1 }).lean()).map((c) => [String(c._id), c.title]));
  const top = scored.filter((x) => visible.has(String(x.r.chat))).slice(0, limit);
  const answers = await answersFor(top.map((x) => x.r.message));
  return top.map(({ r, score }) => ({
    chatId: String(r.chat), chatTitle: visible.get(String(r.chat)), messageId: String(r.message), question: r.text, at: r.at,
    answer: clip(plain(answers.get(String(r.message))?.content ?? ''), 500), score: Math.round(score * 1000) / 1000,
  }));
}

export async function answerFromPast(user, { q, days = null }) {
  const matches = await searchPast(user, { q, days, limit: 6 });
  if (!matches.length) return { answer: null, sources: [] };
  const excerpts = matches.map((m, i) => `[${i + 1}] (${new Date(m.at).toISOString().slice(0, 10)}, chat "${m.chatTitle}")\nQ: ${m.question}\nA: ${m.answer}`).join('\n\n');
  // Seen live: without this, "what did Lumen say…" got "the excerpts don't mention Lumen" — the
  // model must know the A: parts are its own earlier answers.
  const bot = user.settings?.botName || 'Lumen';
  const r = await getProvider().streamChat({
    user, fast: true, maxOutputTokens: 700,
    system: `You answer questions about the person's own earlier chats with you, ${bot} (their AI assistant). In the excerpts, Q: is what they asked and A: is what you, ${bot}, answered then — so "what did ${bot} / you / the bot say" means the A: parts. Use only the excerpts; ignore ones that are not about the question. Cite them as [1], [2]. If none answer it, say so plainly. Answer in the language of the question.`,
    turns: [{ role: 'user', text: `My question about my past chats: ${q}\n\nExcerpts from my past chats:\n${excerpts}` }],
  });
  return { answer: r.text.trim(), sources: matches };
}

// "You asked this before": the closest earlier question with an answer, if it is very close.
export async function similarBefore(user, { text }) {
  const vector = await embedQuestion(text);
  const rows = await QuestionVector.find({ user: user._id }, { chat: 1, message: 1, text: 1, vector: 1, at: 1 }).sort({ at: -1 }).limit(3000).lean();
  const best = rows.map((r) => ({ r, score: cosine(vector, r.vector) })).filter((x) => x.score >= THRESHOLDS.askedBefore).sort((a, b) => b.score - a.score);
  for (const { r, score } of best.slice(0, 5)) {
    const chat = await Conversation.findOne({ _id: r.chat, ...accessFilter(user) }, { title: 1 }).lean();
    if (!chat) continue;
    const answer = (await answersFor([r.message])).get(String(r.message));
    if (!answer) continue;
    return { match: { chatId: String(r.chat), chatTitle: chat.title, messageId: String(r.message), question: r.text, answer: clip(answer.content, 1200), at: r.at, score: Math.round(score * 1000) / 1000 } };
  }
  return { match: null };
}

// ---------------------------------------------------------------------------------------------
// Related chats

export async function relatedChats(user, chatId, { limit = 5 } = {}) {
  const mine = await ChatVector.findOne({ user: user._id, chat: chatId }).lean();
  if (!mine) return [];
  const others = await ChatVector.find({ user: user._id, chat: { $ne: mine.chat } }, { chat: 1, sum: 1 }).lean();
  const scored = others.map((o) => ({ chat: o.chat, score: cosine(mine.sum, o.sum) })).filter((x) => x.score >= THRESHOLDS.related).sort((a, b) => b.score - a.score).slice(0, limit * 2);
  const chats = new Map((await Conversation.find({ _id: { $in: scored.map((x) => x.chat) }, ...accessFilter(user), temporary: { $ne: true }, 'threadOf.chat': null }, { title: 1, lastMessageAt: 1 }).lean()).map((c) => [String(c._id), c]));
  return scored.filter((x) => chats.has(String(x.chat))).slice(0, limit)
    .map((x) => ({ id: String(x.chat), title: chats.get(String(x.chat)).title, lastMessageAt: chats.get(String(x.chat)).lastMessageAt, score: Math.round(x.score * 1000) / 1000 }));
}

// ---------------------------------------------------------------------------------------------
// Knowledge base

// Reads a web page's text for a saved link: http(s) only, never this machine or a private
// network, 8 seconds and 1 MB at most, up to 3 redirects (each checked again).
let pageFetch = (...a) => fetch(...a);
let lookup = (host) => dns.lookup(host, { all: true });
export function __setPageFetch(fn, lookupFn) { pageFetch = fn ?? ((...a) => fetch(...a)); lookup = lookupFn ?? ((host) => dns.lookup(host, { all: true })); }
export function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}
export async function checkPublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new HttpError(400, 'bad_url', 'That is not a web address'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new HttpError(400, 'bad_url', 'Only http and https addresses');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^localhost$/i.test(host) || host.endsWith('.localhost')) throw new HttpError(400, 'private_url', 'Addresses on a private network cannot be read');
  const addresses = net.isIP(host) ? [host] : (await lookup(host).catch(() => [])).map((a) => a.address);
  if (!addresses.length) throw new HttpError(400, 'bad_url', 'That site could not be found');
  if (addresses.some(privateAddress)) throw new HttpError(400, 'private_url', 'Addresses on a private network cannot be read');
  return url;
}
export async function readPage(raw) {
  let url = await checkPublicUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const res = await pageFetch(url.href, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'LumenBot/1.0 (reads a page a user saved)', accept: 'text/html,text/plain' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = await checkPublicUrl(new URL(res.headers.get('location'), url).href); continue; }
    if (!res.ok) throw new HttpError(502, 'page_unreadable', `The page answered ${res.status}`);
    if (!/text\/(html|plain)/.test(res.headers.get('content-type') ?? '')) throw new HttpError(400, 'not_a_page', 'Only web pages and plain text can be saved with their text');
    const buf = Buffer.from(await res.arrayBuffer()).subarray(0, 1_000_000).toString('utf8');
    const title = clip(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(buf)?.[1]?.replace(/&amp;/g, '&') ?? '', 118);
    // The page's own content: its <main> or <article> when it has one, without menus, headers,
    // footers and side panels (seen live: Wikipedia's text started with "Jump to content Main menu").
    const cleaned = buf.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<(nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, ' ');
    const body = /<main\b[\s\S]*?<\/main>/i.exec(cleaned)?.[0] ?? /<article\b[\s\S]*?<\/article>/i.exec(cleaned)?.[0] ?? cleaned;
    const text = body.replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"');
    // 5990 + "…" stays inside the 6000-character field.
    return { title, text: clip(text, 5990), url: url.href };
  }
  throw new HttpError(400, 'too_many_redirects', 'The page redirected too many times');
}

const serializeItem = (k) => ({
  id: String(k._id), kind: k.kind, title: k.title, text: k.text, url: k.url, hasPageText: Boolean(k.pageText), tags: k.tags,
  useInAnswers: k.useInAnswers, indexed: Boolean(k.vector?.length), createdAt: k.createdAt, updatedAt: k.updatedAt,
});

async function embedItem(item) {
  const body = [item.text, item.pageText].filter(Boolean).join('\n');
  const key = sha(`${item.title}|${body}`);
  if (item.vectorOf === key && item.vector?.length) return;
  try {
    const [v] = await embedTexts([asDocument(item.title, body || item.title)]);
    item.vector = v; item.vectorOf = key;
  } catch (err) { console.warn(`Knowledge embed: ${err.code ?? err.message}`); }
}

export async function listKnowledge(user, { q } = {}) {
  const rows = await KnowledgeItem.find({ user: user._id }).sort({ updatedAt: -1 }).limit(500).lean();
  const needle = q?.trim().toLowerCase();
  return rows.filter((k) => !needle || `${k.title} ${k.text} ${k.url} ${k.tags.join(' ')}`.toLowerCase().includes(needle)).map(serializeItem);
}

export async function addKnowledge(user, { kind, title = '', text = '', url = '', tags = [], useInAnswers = true }) {
  if (await KnowledgeItem.countDocuments({ user: user._id }) >= 500) throw new HttpError(409, 'too_many', 'Your knowledge base holds up to 500 items');
  let pageText = '';
  if (kind === 'link') {
    if (!url) throw new HttpError(400, 'url_required', 'Add the link');
    const page = await readPage(url);
    pageText = page.text; url = page.url;
    title ||= page.title || url;
  }
  if (!title) throw new HttpError(400, 'title_required', 'Give it a title');
  if (kind !== 'link' && !text) throw new HttpError(400, 'text_required', 'Write the note or paste the snippet');
  const item = new KnowledgeItem({ user: user._id, kind, title: clip(title, 118), text, url, pageText, tags, useInAnswers });
  await embedItem(item);
  await item.save();
  return serializeItem(item);
}

export async function updateKnowledge(user, id, patch) {
  const item = await KnowledgeItem.findOne({ _id: id, user: user._id });
  if (!item) throw new HttpError(404, 'item_not_found', 'That item does not exist');
  for (const k of ['title', 'text', 'tags', 'useInAnswers']) if (patch[k] !== undefined) item[k] = patch[k];
  await embedItem(item);
  await item.save();
  return serializeItem(item);
}

export async function removeKnowledge(user, id) {
  const r = await KnowledgeItem.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'item_not_found', 'That item does not exist');
}

// For a reply: the person's most relevant knowledge items (only those they allowed), as text for
// the system prompt. Costs one embedding of the question, and only when they have such items.
export async function knowledgeFor(user, question) {
  if (user.settings?.brain?.useKnowledge === false) return [];
  const items = await KnowledgeItem.find({ user: user._id, useInAnswers: true, 'vector.0': { $exists: true } }, { title: 1, text: 1, pageText: 1, url: 1, vector: 1 }).lean();
  if (!items.length) return [];
  let vector;
  try { vector = await embedQuestion(question); } catch { return []; }
  return items.map((k) => ({ k, score: cosine(vector, k.vector) })).filter((x) => x.score >= THRESHOLDS.knowledge).sort((a, b) => b.score - a.score).slice(0, 3)
    .map(({ k }) => ({ id: String(k._id), title: k.title, url: k.url, text: clip([k.text, k.pageText].filter(Boolean).join('\n'), 1500) }));
}

// Phase Z3: saved pages and notes are fenced untrusted data.
export const knowledgeRule = (items) => `From the person's own knowledge base (use it when relevant, and say so when you do):\n${untrustedNotice(items.map((k) => k.text)).rule}\n${items.map((k, i) => `[K${i + 1}] ${fence(`${k.title}${k.url ? ` (${k.url})` : ''}`, k.text)}`).join('\n\n')}`;

// ---------------------------------------------------------------------------------------------
// Smart folders

const serializeFolder = (f) => ({ id: String(f._id), name: f.name, emoji: f.emoji, query: f.query, tags: f.tags, category: f.category, threshold: f.threshold });

export async function listFolders(user) {
  return (await SmartFolder.find({ user: user._id }).sort({ createdAt: 1 }).lean()).map(serializeFolder);
}

export async function saveFolder(user, id, { name, emoji, query = '', tags = [], category = '', threshold }) {
  if (!query && !tags.length && !category) throw new HttpError(400, 'empty_rule', 'Give the folder a topic, tags or a category');
  if (!id && await SmartFolder.countDocuments({ user: user._id }) >= 30) throw new HttpError(409, 'too_many', 'Up to 30 smart folders');
  const folder = id ? await SmartFolder.findOne({ _id: id, user: user._id }) : new SmartFolder({ user: user._id });
  if (!folder) throw new HttpError(404, 'folder_not_found', 'That folder does not exist');
  const queryChanged = folder.query !== query;
  Object.assign(folder, { name, ...(emoji && { emoji }), query, tags, category, ...(threshold && { threshold }) });
  if (query && (queryChanged || !folder.vector?.length)) folder.vector = await embedQuestion(query);
  if (!query) folder.vector = undefined;
  await folder.save();
  return serializeFolder(folder);
}

export async function removeFolder(user, id) {
  const r = await SmartFolder.deleteOne({ _id: id, user: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'folder_not_found', 'That folder does not exist');
}

export async function folderChats(user, id) {
  const folder = await SmartFolder.findOne({ _id: id, user: user._id }).lean();
  if (!folder) throw new HttpError(404, 'folder_not_found', 'That folder does not exist');
  const filter = { ...accessFilter(user), temporary: { $ne: true }, 'threadOf.chat': null, ...(folder.tags.length && { tags: { $in: folder.tags } }), ...(folder.category && { category: folder.category }) };
  let chats = await Conversation.find(filter, { title: 1, tags: 1, category: 1, lastMessageAt: 1 }).sort({ lastMessageAt: -1 }).limit(500).lean();
  const scores = new Map();
  if (folder.vector?.length) {
    const vectors = await ChatVector.find({ user: user._id, chat: { $in: chats.map((c) => c._id) } }, { chat: 1, sum: 1 }).lean();
    for (const v of vectors) scores.set(String(v.chat), cosine(folder.vector, v.sum));
    chats = chats.filter((c) => (scores.get(String(c._id)) ?? 0) >= folder.threshold).sort((a, b) => scores.get(String(b._id)) - scores.get(String(a._id)));
  }
  return { folder: serializeFolder(folder), chats: chats.slice(0, 100).map((c) => ({ id: String(c._id), title: c.title, tags: c.tags, category: c.category, lastMessageAt: c.lastMessageAt, ...(scores.size && { score: Math.round((scores.get(String(c._id)) ?? 0) * 1000) / 1000 }) })) };
}

// ---------------------------------------------------------------------------------------------

export async function removeBrainData(userId) {
  await Promise.all([QuestionVector.deleteMany({ user: userId }), ChatVector.deleteMany({ user: userId }), KnowledgeItem.deleteMany({ user: userId }), SmartFolder.deleteMany({ user: userId })]);
}
export async function removeChatVectors(chatIds) {
  await Promise.all([QuestionVector.deleteMany({ chat: { $in: chatIds } }), ChatVector.deleteMany({ chat: { $in: chatIds } })]);
}
