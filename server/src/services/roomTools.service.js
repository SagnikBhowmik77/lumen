// Phase J: group rooms.
//   Host controls (roles): when the AI answers (always / only when @mentioned / only the host /
//   paused), a daily AI limit for the room, anonymous questions, an evening recap, standing
//   instructions, and templates (Study group, Trip, Project, Friends). The host also sets the
//   room's persona (PATCH /api/chats/:id personaId).
//   Tools: "Catch me up" (private summary since my last message), decision helper (options with
//   pros and cons, posted with a poll), a shared to-do list, the end-of-day recap, a bill splitter
//   (the AI reads the bill; the sums are done here, not by the AI) and story-choice voting.
import { config } from '../config.js';
import { signedUrl } from '../uploadLinks.js';
import { dayIn, nextMidnight } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Conversation, Message, RoomTodo, Upload, User } from '../models/index.js';
import { loadChat } from './chat.service.js';
import { firstJson } from './trust.service.js';
import { imageMedia } from './upload.service.js';
import { notify } from './notification.service.js';
import { scheduleJob, cancelJobs } from './jobs.service.js';
import './jobKinds.js';

const DAY_MS = 86_400_000;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const startOfToday = (now = new Date()) => new Date(nextMidnight(now, config.timeZone).getTime() - DAY_MS);
export const AI_MODES = ['always', 'mention', 'host', 'paused'];
export const isHost = (chat, user) => String(chat.owner?._id ?? chat.owner) === String(user._id);
const inRoom = (chat) => Boolean(chat.room?.enabled);

export const TEMPLATES = {
  study: {
    label: '📚 Study group', aiMode: 'mention',
    instructions: 'This is a study group. Explain clearly and exam-focused, check understanding with a quick question, and when asked, quiz the group one question at a time.',
    todos: ['Share the syllabus / chapter list', 'Agree on a revision timetable', 'Collect past papers'],
  },
  trip: {
    label: '🧳 Trip', aiMode: 'mention',
    instructions: 'This is a group planning a trip. Give costs in ₹, realistic travel times, and budget options; keep track of what the group has decided.',
    todos: ['Fix the dates', 'Book train / bus / flight tickets', 'Book a stay', 'Decide the budget per person'],
  },
  project: {
    label: '🛠 Project', aiMode: 'mention',
    instructions: 'This is a project team. Keep answers practical, note decisions, owners and deadlines, and point out risks.',
    todos: ['Agree on the scope', 'Split the tasks', 'Set the next deadline'],
  },
  friends: {
    label: '🎉 Friends', aiMode: 'mention',
    instructions: 'This is a group of friends chatting. Be casual, warm and short; join in the fun, never lecture.',
    todos: [],
  },
};

export function roomSettings(chat) {
  const s = chat.room?.settings ?? {};
  return {
    template: s.template ?? null, aiMode: s.aiMode ?? 'always', aiLimit: s.aiLimit ?? null,
    allowAnonymous: Boolean(s.allowAnonymous), recap: Boolean(s.recap), instructions: s.instructions ?? '',
    icon: s.icon ?? '', bannerUrl: s.banner ? signedUrl(s.banner) : null, rules: s.rules ?? '', welcome: s.welcome ?? '',
  };
}

// ---------------------------------------------------------------------------------------------
// Does the AI answer this message?

export const mentionsAi = (content, names = []) => {
  const alt = ['ai', 'lumen', ...names.map((n) => String(n).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''))].filter(Boolean);
  return new RegExp(`@(${[...new Set(alt)].join('|')})(?![\\p{L}\\p{N}])`, 'iu').test(String(content));
};

export async function aiDecision(chat, user, content, now = new Date()) {
  if (!inRoom(chat) || !chat.room.members?.length) return { answer: true };
  const s = roomSettings(chat);
  if (s.aiMode === 'paused') return { answer: false, why: 'ai_paused' };
  if (s.aiMode === 'host' && !isHost(chat, user)) return { answer: false, why: 'host_only' };
  if (s.aiMode === 'mention' && !mentionsAi(content, [user.settings?.botName])) return { answer: false, why: 'not_mentioned' };
  if (s.aiLimit) {
    const used = await Message.countDocuments({ conversation: chat._id, role: 'assistant', variant: null, createdAt: { $gte: startOfToday(now) } });
    if (used >= s.aiLimit) return { answer: false, why: 'room_ai_limit' };
  }
  return { answer: true };
}

// ---------------------------------------------------------------------------------------------
// Host settings and templates

export async function updateRoomSettings(user, chatId, patch) {
  const chat = await loadChat(user, chatId, { owner: true });
  if (!inRoom(chat)) throw new HttpError(400, 'not_a_room', 'Invite someone first; this chat is not a room yet');
  const $set = {};
  for (const k of ['aiMode', 'aiLimit', 'allowAnonymous', 'recap', 'instructions', 'icon', 'rules', 'welcome']) if (patch[k] !== undefined) $set[`room.settings.${k}`] = patch[k];
  // Phase Z1: the banner is an image the host uploaded; the room's old banner is removed.
  if (patch.banner !== undefined) {
    const old = chat.room?.settings?.banner;
    if (patch.banner) {
      const up = await Upload.findOne({ _id: patch.banner, owner: user._id, $or: [{ conversation: null }, { conversation: chat._id }] });
      if (!up) throw new HttpError(404, 'image_not_found', 'That image is missing; upload it again');
      up.purpose = 'banner'; up.conversation = chat._id; await up.save();
      $set['room.settings.banner'] = up._id;
    } else $set['room.settings.banner'] = null;
    if (old && String(old) !== String(patch.banner)) await Upload.deleteOne({ _id: old, purpose: 'banner' });
  }
  const updated = await Conversation.findByIdAndUpdate(chat._id, { $set }, { returnDocument: 'after', runValidators: true });
  if (patch.recap !== undefined) await scheduleRecap(updated);
  return roomSettings(updated);
}

export async function applyTemplate(user, chatId, key) {
  const t = TEMPLATES[key];
  if (!t) throw new HttpError(400, 'unknown_template', 'Pick Study group, Trip, Project or Friends');
  const chat = await loadChat(user, chatId, { owner: true });
  const updated = await Conversation.findByIdAndUpdate(chat._id, {
    $set: { 'room.settings.template': key, 'room.settings.aiMode': t.aiMode, 'room.settings.instructions': t.instructions },
  }, { returnDocument: 'after' });
  const have = new Set((await RoomTodo.find({ chat: chat._id }, { text: 1 }).lean()).map((x) => x.text));
  const add = t.todos.filter((x) => !have.has(x));
  if (add.length) await RoomTodo.insertMany(add.map((text) => ({ chat: chat._id, text, by: user._id })));
  return { settings: roomSettings(updated), todos: await listTodos(user, chatId) };
}

// ---------------------------------------------------------------------------------------------
// Messages from the AI that are not answers (decisions, recaps): appended to the conversation.

export async function postAssistantMessage(chatId, content, variant) {
  const chat = await Conversation.findById(chatId);
  const parent = chat.activeLeaf ?? (await Message.findOne({ conversation: chat._id }, { _id: 1 }).sort({ createdAt: -1 }).lean())?._id ?? null;
  const message = await Message.create({ conversation: chat._id, parent, role: 'assistant', status: 'complete', variant, content });
  await Conversation.updateOne({ _id: chat._id }, { $set: { activeLeaf: message._id, lastMessageAt: new Date() }, $inc: { messageCount: 1 } });
  const { publishMessage } = await import('../realtime.js');
  publishMessage(String(chat._id), message);
  return message;
}

async function transcript(chat, filter = {}, limit = 60) {
  const msgs = await Message.find({ conversation: chat._id, status: 'complete', content: { $ne: '' }, ...filter }, { role: 1, content: 1, author: 1, anonymous: 1, createdAt: 1 })
    .sort({ createdAt: -1 }).limit(limit).populate('author', 'name').lean();
  return msgs.reverse().map((m) => `${m.role === 'assistant' ? 'AI' : m.anonymous ? 'Anonymous' : m.author?.name ?? 'Someone'}: ${m.content.slice(0, 800)}`);
}

async function askText(user, system, prompt, maxOutputTokens = 900) {
  const r = await getProvider().streamChat({ user, fast: true, maxOutputTokens, system, turns: [{ role: 'user', text: prompt }] });
  return r.text.trim();
}

// ---------------------------------------------------------------------------------------------
// Catch me up: only for the person asking (nothing is posted).

export async function catchUp(user, chatId) {
  const chat = await loadChat(user, chatId);
  if (!inRoom(chat)) throw new HttpError(400, 'not_a_room', 'Catch me up is for group rooms');
  const mine = await Message.findOne({ conversation: chat._id, author: user._id }, { createdAt: 1 }).sort({ createdAt: -1 }).lean();
  const lines = await transcript(chat, mine ? { createdAt: { $gt: mine.createdAt } } : {}, 80);
  if (!lines.length) return { summary: null, count: 0 };
  const summary = await askText(user, 'You catch people up on a group chat they missed. Be brief and concrete.',
    `${user.name} missed these ${lines.length} messages in their group chat. Catch them up in at most 120 words, in the language the group uses: `
    + `the main points, anything decided, and anything asked of ${user.name} by name (write it as "**For you:** …"). Use short bullet points.\n\n${lines.join('\n')}`);
  return { summary, count: lines.length };
}

// ---------------------------------------------------------------------------------------------
// Decision helper: options with pros and cons, posted with a poll everyone can vote in.

export async function decide(user, chatId, question = '') {
  const chat = await loadChat(user, chatId);
  if (!inRoom(chat)) throw new HttpError(400, 'not_a_room', 'The decision helper is for group rooms');
  const lines = await transcript(chat, {}, 40);
  const raw = firstJson(await askText(user, 'You help groups decide fairly. You reply with one JSON object only.',
    `${question ? `The group needs to decide: ${clip(question, 300)}\n` : 'Find the main open decision in this group chat.\n'}`
    + 'Reply with {"question": "the decision, short", "options": [{"text": "option, under 8 words", "pros": "short", "cons": "short"}], '
    + '"note": "one neutral sentence on what matters most"} with 2 to 4 options taken from what people said (add an obvious one only if needed).\n\n'
    + lines.join('\n'), 900));
  const options = (Array.isArray(raw?.options) ? raw.options : []).map((o) => ({ text: clip(o?.text, 80), pros: clip(o?.pros, 200), cons: clip(o?.cons, 200) })).filter((o) => o.text).slice(0, 4);
  if (options.length < 2) throw new HttpError(422, 'no_decision', 'Lumen could not find two options to choose between. Say what you are deciding.');
  const q = clip(raw.question, 120) || clip(question, 120) || 'What shall we do?';
  const content = `🗳 **Let's decide: ${q}**\n\n${options.map((o) => `- **${o.text}** — 👍 ${o.pros || '—'} · 👎 ${o.cons || '—'}`).join('\n')}`
    + `${raw.note ? `\n\n_${clip(raw.note, 200)}_` : ''}\n\n\`\`\`widget\n${JSON.stringify({ type: 'poll', question: q, options: options.map((o) => o.text) })}\n\`\`\``;
  const message = await postAssistantMessage(chat._id, content, 'decision');
  return { messageId: String(message._id) };
}

// ---------------------------------------------------------------------------------------------
// Shared to-do list

const serializeTodo = (t) => ({ id: String(t._id), text: t.text, done: t.done, by: t.by?.name ?? null, doneBy: t.doneBy?.name ?? null, createdAt: t.createdAt });

export async function listTodos(user, chatId) {
  const chat = await loadChat(user, chatId);
  return (await RoomTodo.find({ chat: chat._id }).sort({ done: 1, createdAt: 1 }).populate('by doneBy', 'name').lean()).map(serializeTodo);
}

async function broadcastTodos(user, chatId) {
  const todos = await listTodos(user, chatId);
  const { publishRoomTodos } = await import('../realtime.js');
  publishRoomTodos(String(chatId), todos);
  return todos;
}

export async function addTodo(user, chatId, text) {
  const chat = await loadChat(user, chatId);
  if (await RoomTodo.countDocuments({ chat: chat._id }) >= 100) throw new HttpError(409, 'too_many', 'This list has 100 items; tick some off first');
  await RoomTodo.create({ chat: chat._id, text: clip(text, 200), by: user._id });
  return broadcastTodos(user, chatId);
}

export async function setTodo(user, chatId, id, done) {
  const chat = await loadChat(user, chatId);
  const r = await RoomTodo.updateOne({ _id: id, chat: chat._id }, { $set: { done, doneBy: done ? user._id : null } });
  if (!r.matchedCount) throw new HttpError(404, 'todo_not_found', 'That to-do does not exist');
  return broadcastTodos(user, chatId);
}

export async function deleteTodo(user, chatId, id) {
  const chat = await loadChat(user, chatId);
  const t = await RoomTodo.findOne({ _id: id, chat: chat._id }).lean();
  if (!t) throw new HttpError(404, 'todo_not_found', 'That to-do does not exist');
  if (!isHost(chat, user) && String(t.by) !== String(user._id)) throw new HttpError(403, 'not_yours', 'Only the host or the person who added it can delete it');
  await RoomTodo.deleteOne({ _id: id });
  return broadcastTodos(user, chatId);
}

// ---------------------------------------------------------------------------------------------
// End-of-day recap: at 9 pm (app time zone) when switched on, or on demand.

export const RECAP_HOUR = 21;
function nextRecapAt(now = new Date()) {
  const at = new Date(startOfToday(now).getTime() + RECAP_HOUR * 3600_000);
  return at > now ? at : new Date(at.getTime() + DAY_MS);
}

export async function scheduleRecap(chat) {
  if (chat.room?.enabled && chat.room.settings?.recap) {
    await scheduleJob('room-recap', nextRecapAt(), { chatId: String(chat._id) }, { user: chat.owner, uniqueKey: `recap:${chat._id}` });
  } else {
    await cancelJobs({ uniqueKey: `recap:${chat._id}` });
  }
}

export async function recapToday(chatId, { by = null, now = new Date(), minMessages = 3 } = {}) {
  const chat = await Conversation.findById(chatId);
  if (!chat?.room?.enabled) return null;
  const owner = by ?? await User.findById(chat.owner);
  const lines = await transcript(chat, { createdAt: { $gte: startOfToday(now) }, variant: { $ne: 'recap' } }, 120);
  if (lines.length < minMessages) return null;
  const text = await askText(owner, 'You write short, friendly end-of-day recaps of group chats.',
    `Write today's recap of this group chat in at most 120 words, in the language the group uses: what was discussed, what was decided, `
    + `who is doing what next. Bullet points.\n\n${lines.join('\n')}`);
  const message = await postAssistantMessage(chat._id, `🌙 **Today's recap** (${dayIn(now, config.timeZone)})\n\n${text}`, 'recap');
  const people = [chat.owner, ...chat.room.members.map((m) => m.user)];
  await Promise.all(people.map((p) => notify(p, { kind: 'recap', title: `🌙 Recap: ${chat.title}`, body: text.slice(0, 200), url: `/?chat=${chat._id}#m-${message._id}` })));
  return message;
}

export async function recapNow(user, chatId) {
  const chat = await loadChat(user, chatId, { owner: true });
  const m = await recapToday(chat._id, { by: user, minMessages: 1 });
  if (!m) throw new HttpError(400, 'nothing_today', 'Nothing has been said in this room today yet');
  return { messageId: String(m._id) };
}

// ---------------------------------------------------------------------------------------------
// Bill splitter: the AI only reads the bill (items and amounts); the split is plain arithmetic.

export async function readBill(user, chatId, { text = '', imageId = null }) {
  await loadChat(user, chatId);
  let media = [];
  if (imageId) {
    const up = await Upload.findOne({ _id: imageId, owner: user._id, conversation: null }, { _id: 1 }).lean();
    if (!up) throw new HttpError(404, 'image_not_found', 'That photo is missing; add it again');
    media = await imageMedia([{ upload: up._id }]);
    await Upload.deleteOne({ _id: up._id });
  }
  if (!media.length && !text.trim()) throw new HttpError(400, 'no_bill', 'Paste the bill or add a photo of it');
  const r = await getProvider().streamChat({
    user, fast: true, maxOutputTokens: 1500,
    system: 'You read restaurant and shop bills exactly. You reply with one JSON object only.',
    turns: [{
      role: 'user', media,
      text: 'Read this bill. Reply with {"items": [{"name": "...", "amount": number (the line total in rupees)}], "tax": number (all taxes '
        + 'and service charges together, 0 if none), "discount": number (0 if none), "total": number (the grand total printed on the bill)}. '
        + `Numbers only, no currency signs. If it is not a bill, reply {"items": []}.${text.trim() ? `\n\nBILL:\n${clip(text, 4000)}` : ''}`,
    }],
  });
  const raw = firstJson(r.text);
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v) * 100) / 100 : 0);
  const items = (Array.isArray(raw?.items) ? raw.items : []).map((i) => ({ name: clip(i?.name, 80), amount: num(i?.amount) })).filter((i) => i.name && i.amount > 0).slice(0, 60);
  if (!items.length) throw new HttpError(422, 'no_items', 'Lumen could not read any items. Try a clearer photo or paste the items.');
  const subtotal = Math.round(items.reduce((s, i) => s + i.amount, 0) * 100) / 100;
  const tax = num(raw.tax);
  const discount = num(raw.discount);
  return { items, subtotal, tax, discount, total: num(raw.total) || Math.round((subtotal + tax - discount) * 100) / 100 };
}

// Who owes what: each item is shared by the people ticked for it; tax and discount are shared in
// proportion to what each person had. Amounts are rounded to the rupee, and the rounding is given
// to the payer so the shares add up to the bill exactly.
export function splitBill({ items, tax = 0, discount = 0 }, people, paidBy) {
  if (!people.length) throw new HttpError(400, 'no_people', 'Pick who was there');
  const share = Object.fromEntries(people.map((p) => [p, 0]));
  for (const item of items) {
    const who = (item.people?.length ? item.people : people).filter((p) => p in share);
    if (!who.length) continue;
    for (const p of who) share[p] += item.amount / who.length;
  }
  const subtotal = Object.values(share).reduce((a, b) => a + b, 0) || 1;
  const total = subtotal + tax - discount;
  const exact = Object.fromEntries(people.map((p) => [p, (share[p] / subtotal) * total]));
  const rounded = Object.fromEntries(people.map((p) => [p, Math.round(exact[p])]));
  const diff = Math.round(total) - Object.values(rounded).reduce((a, b) => a + b, 0);
  if (paidBy in rounded) rounded[paidBy] += diff;
  return {
    total: Math.round(total),
    shares: people.map((p) => ({ person: p, amount: rounded[p], owes: p === paidBy ? 0 : rounded[p] })),
    paidBy,
  };
}

// ---------------------------------------------------------------------------------------------
// Story builder voting: the 3 choices in a ```choices block become a poll (index STORY_POLL).

export const STORY_POLL = 20;
export function choicesPoll(content) {
  const m = String(content).match(/```choices\s*\n([\s\S]*?)```/);
  if (!m) return null;
  try {
    const list = JSON.parse(m[1]);
    return Array.isArray(list) && list.length >= 2 ? { type: 'poll', question: 'What happens next?', options: list.map(String) } : null;
  } catch { return null; }
}

export async function removeRoomData(chatIds) {
  await RoomTodo.deleteMany({ chat: { $in: chatIds } });
}
