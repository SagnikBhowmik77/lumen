// Phase Z2/Z3: moderation of people's messages in group rooms (AI replies have their own filter).
// - Blocked words (Admin → Site → Moderation): masked with ••• or the message is refused.
// - Spam: more than N messages a minute, or the same message again and again, is refused.
// Each refusal raises an admin alert (one per person per hour). Hosts and admins can remove messages.
import { HttpError } from '../errors.js';
import { AbuseAlert, Conversation, Message } from '../models/index.js';
import { moderation } from './runtime.service.js';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inRoom = (chat) => Boolean(chat?.room?.enabled && (chat.room.members?.length ?? 0) > 0);

// One pattern for the whole list; whole words only (letters, digits and Indic vowel signs count as
// part of a word), any case.
let cache = { key: '', re: null };
function blockedPattern(words) {
  const key = words.join('\n');
  if (cache.key !== key) {
    cache = { key, re: words.length ? new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${words.map(escape).join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'giu') : null };
  }
  return cache.re;
}

export function findBlocked(text, words = moderation().blockedWords) {
  const re = blockedPattern(words);
  if (!re) return [];
  return [...new Set([...String(text).matchAll(re)].map((m) => m[0].toLowerCase()))];
}

export function maskBlocked(text, words = moderation().blockedWords) {
  const re = blockedPattern(words);
  return re ? String(text).replace(re, (m) => '•'.repeat(Math.max(3, [...m].length))) : text;
}

async function alert(kind, user, chat, detail) {
  const hour = new Date().toISOString().slice(0, 13);
  try {
    await AbuseAlert.updateOne({ key: `${kind}:${user._id}:${hour}` },
      { $setOnInsert: { kind, user: user._id, chat: chat._id, detail: detail.slice(0, 300) }, $inc: { count: 1 } }, { upsert: true });
  } catch (err) { if (err.code !== 11000) throw err; }
}

// Checks a message someone is about to post in a room. Returns the text to save (maybe masked).
export async function moderateRoomMessage(user, chat, content, now = new Date()) {
  if (!inRoom(chat)) return content;
  const rules = moderation();
  const recent = await Message.find({ conversation: chat._id, author: user._id, role: 'user', createdAt: { $gte: new Date(now - 60_000) } }, { content: 1 })
    .sort({ createdAt: -1 }).limit(Math.max(rules.spamPerMinute, rules.repeatLimit)).lean();
  if (recent.length >= rules.spamPerMinute) {
    await alert('room_spam', user, chat, `${recent.length + 1} messages in a minute`);
    throw new HttpError(429, 'room_spam', 'Slow down a little: too many messages in this room in a minute.');
  }
  const same = recent.slice(0, rules.repeatLimit - 1);
  if (same.length === rules.repeatLimit - 1 && same.every((m) => m.content.trim() === content.trim())) {
    await alert('room_spam', user, chat, 'The same message again and again');
    throw new HttpError(429, 'room_repeat', 'You have sent that already. Try saying something new.');
  }
  const found = findBlocked(content, rules.blockedWords);
  if (!found.length) return content;
  await alert('blocked_words', user, chat, `Used: ${found.join(', ')}`);
  if (rules.action === 'block') throw new HttpError(400, 'blocked_words', 'This message has words that are not allowed in group rooms. Please rephrase it.');
  return maskBlocked(content, rules.blockedWords);
}

// The room's host (or an admin) removes someone's message: the text is wiped, a note stays.
export async function removeRoomMessage(user, chatId, messageId) {
  const chat = await Conversation.findById(chatId).lean();
  if (!chat || chat.deletedAt) throw new HttpError(404, 'chat_not_found', 'Chat not found');
  const isHost = String(chat.owner) === String(user._id);
  if (!isHost && user.role !== 'admin') throw new HttpError(403, 'owner_only', 'Only the room host can remove messages');
  if (!inRoom(chat)) throw new HttpError(400, 'not_a_room', 'This chat is not a room');
  const m = await Message.findOne({ _id: messageId, conversation: chat._id });
  if (!m) throw new HttpError(404, 'message_not_found', 'Message not found');
  m.content = '';
  m.attachments = [];
  m.images = [];
  m.removedBy = user._id;
  m.removedAt = new Date();
  await m.save();
  return m;
}
