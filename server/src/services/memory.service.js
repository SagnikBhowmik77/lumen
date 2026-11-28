// Long-term memory: short facts about the person that Lumen uses in every chat ("I'm vegetarian",
// "I study CS at KIIT"). The person sees, edits and deletes every one, and can switch memory off.
// Facts are added by hand, or noticed in chats by the fast model in the background.
import { HttpError } from '../errors.js';
import { Memory, MemoryEvent, User } from '../models/index.js';

// Memories still in force (no end date, or one still ahead).
export const live = (now = new Date()) => ({ $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });

export { flushBackground as flushMemories } from './background.js';

export const MEMORY_LIMIT = 50;

const listeners = new Set();

export function onMemories(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function serializeMemory(m) {
  return {
    id: String(m._id), text: m.text, source: m.source,
    conversation: m.conversation ? String(m.conversation) : null,
    expiresAt: m.expiresAt ?? null,
    createdAt: m.createdAt, updatedAt: m.updatedAt,
  };
}

const full = () => new HttpError(409, 'memory_full', `Lumen can remember up to ${MEMORY_LIMIT} things. Delete some to add more.`);

export async function listMemories(user) {
  // Facts saved together share a timestamp; _id keeps their order stable.
  const memories = await Memory.find({ user: user._id, ...live() }).sort({ createdAt: -1, _id: -1 }).lean();
  return { memories: memories.map(serializeMemory), enabled: user.settings?.memoryEnabled !== false, limit: MEMORY_LIMIT };
}

// Removes the memories a new one replaces (after a conflict check), noting them for the timeline.
async function takeReplaced(user, ids = []) {
  if (!ids.length) return [];
  const old = await Memory.find({ _id: { $in: ids }, user: user._id }).lean();
  await Memory.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  return old;
}

export async function addMemory(user, { text, expiresAt = null, replaces = [] }) {
  if (expiresAt && new Date(expiresAt) <= new Date()) throw new HttpError(400, 'expiry_in_past', 'Pick an end date in the future');
  const old = await takeReplaced(user, replaces);
  if ((await Memory.countDocuments({ user: user._id })) >= MEMORY_LIMIT) throw full();
  const m = await Memory.create({ user: user._id, text, source: 'manual', expiresAt: expiresAt ?? null });
  await MemoryEvent.insertMany(old.length
    ? old.map((o) => ({ user: user._id, memory: m._id, kind: 'replaced', text, oldText: o.text, source: 'manual' }))
    : [{ user: user._id, memory: m._id, kind: 'added', text, source: 'manual' }]);
  return serializeMemory(m);
}

export async function updateMemory(user, id, { text, expiresAt }) {
  const before = await Memory.findOne({ _id: id, user: user._id }).lean();
  if (!before) throw new HttpError(404, 'memory_not_found', 'That memory does not exist');
  const $set = { text };
  if (expiresAt !== undefined) $set.expiresAt = expiresAt;
  const memory = await Memory.findOneAndUpdate({ _id: id, user: user._id }, { $set }, { returnDocument: 'after', runValidators: true });
  if (before.text !== memory.text) await MemoryEvent.create({ user: user._id, memory: memory._id, kind: 'edited', text: memory.text, oldText: before.text, source: 'manual' });
  return serializeMemory(memory);
}

// Forgetting: the memory goes, and its words are wiped from the timeline too.
export async function deleteMemory(user, id) {
  const res = await Memory.deleteOne({ _id: id, user: user._id });
  if (!res.deletedCount) throw new HttpError(404, 'memory_not_found', 'That memory does not exist');
  await MemoryEvent.updateMany({ user: user._id, memory: id }, { $set: { text: '', oldText: '' } });
  await MemoryEvent.create({ user: user._id, memory: id, kind: 'deleted', source: 'manual' });
}

export async function clearMemories(user) {
  await MemoryEvent.deleteMany({ user: user._id });
  return { deleted: (await Memory.deleteMany({ user: user._id })).deletedCount };
}

// ---------------------------------------------------------------------------------------------
// Noticing facts in chats.

// Only messages where people talk about themselves are worth a model call (saves free quota).
const ABOUT_ME = /\b(i|i'm|im|i've|i'd|i'll|my|me|mine|myself|remember|main|mera|meri|mujhe|mai|yaad|ami|amar|amake)\b|আমি|আমার|আমাকে|মনে রেখো|मैं|मेरा|मेरी|मुझे|याद/i;
// Never stored, whatever the model says: 6+ digits (OTPs, cards, accounts, phone numbers), even
// written with spaces or dashes ("4111 1111 1111"), and anything that names a secret or an ID.
const SECRET = /(?:\d[\s-]?){5,}\d|\b(password|passcode|pass word|otp|cvv|pin code|pin number|upi pin|api key|secret key|card number|card no|credit card|debit card|account number|account no|bank account|ifsc|aadhaar|aadhar|pan number|pan card|ssn)\b/i;

export const mentionsSelf = (text) => ABOUT_ME.test(text) && text.trim().length >= 10;

const normalise = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();

// Model output -> up to 3 new facts (JSON array expected), without secrets or repeats.
export function parseFacts(text, known = []) {
  const json = String(text).match(/\[[\s\S]*\]/);
  if (!json) return [];
  let list;
  try { list = JSON.parse(json[0]); } catch { return []; }
  if (!Array.isArray(list)) return [];
  const seen = known.map(normalise);
  const facts = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const fact = item.replace(/\s+/g, ' ').trim();
    const key = normalise(fact);
    if (fact.length < 3 || fact.length > 200 || SECRET.test(fact) || !key) continue;
    if (seen.some((s) => s === key || s.includes(key) || key.includes(s))) continue;
    seen.push(key);
    facts.push(fact);
    if (facts.length === 3) break;
  }
  return facts;
}

// The after-reply model's "memories": strings, or {text, replaces: n, until: "YYYY-MM-DD"} where n
// numbers a known fact it updates. Cleaned like parseFacts; at most 3.
export function parseFactItems(list, known = [], now = new Date()) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const raw of list) {
    const item = typeof raw === 'string' ? { text: raw } : raw && typeof raw.text === 'string' ? raw : null;
    if (!item) continue;
    const replaced = Number.isInteger(item.replaces) ? known[item.replaces - 1] : null;
    const others = known.filter((k) => k !== replaced).map((k) => k.text);
    const [text] = parseFacts(JSON.stringify([item.text]), [...others, ...out.map((o) => o.text)]);
    if (!text) continue;
    let expiresAt = null;
    if (typeof item.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.until)) {
      const d = new Date(`${item.until}T23:59:59+05:30`);
      if (d > now) expiresAt = d;
    }
    out.push({ text, replaces: replaced ? [replaced._id] : [], expiresAt });
    if (out.length === 3) break;
  }
  return out;
}

// Saves facts noticed in a chat (from the one after-reply request, afterReply.service.js), already
// cleaned by parseFacts. Skipped if the person switched memory off meanwhile; never past the limit.
export async function applyFacts(user, facts, { chatId, messageId, knownCount = 0 } = {}) {
  if (!facts.length) return;
  const fresh = await User.findById(user._id, { 'settings.memoryEnabled': 1 }).lean();
  if (!fresh || fresh.settings?.memoryEnabled === false) return;
  // Facts are plain strings, or {text, replaces, expiresAt} (phase I).
  const items = facts.map((x) => (typeof x === 'string' ? { text: x, replaces: [], expiresAt: null } : x));
  const old = await takeReplaced(user, items.flatMap((x) => x.replaces ?? []));
  const chosen = items.slice(0, Math.max(0, MEMORY_LIMIT - knownCount + old.length));
  if (!chosen.length) return;
  const saved = await Memory.insertMany(chosen.map((x) => ({
    user: user._id, text: x.text, source: 'chat', conversation: chatId ?? null, message: messageId ?? null, expiresAt: x.expiresAt ?? null,
  })));
  await MemoryEvent.insertMany(saved.map((m, i) => {
    const was = old.find((o) => (chosen[i].replaces ?? []).some((r) => String(r) === String(o._id)));
    return { user: user._id, memory: m._id, kind: was ? 'replaced' : 'added', text: m.text, oldText: was?.text ?? '', source: 'chat', conversation: chatId ?? null };
  }));
  for (const listener of listeners) listener({ userId: String(user._id), memories: saved.map(serializeMemory) });
}
