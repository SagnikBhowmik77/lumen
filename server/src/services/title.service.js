// Chat titles. The first message gives an instant provisional title; after the first reply the
// fast model writes a better one (as part of the one after-reply request, afterReply.service.js).
// A title the person typed is never replaced.
import { Conversation } from '../models/index.js';

export { flushBackground as flushTitles } from './background.js';

const listeners = new Set();

// The live connection subscribes here to push new titles to the app.
export function onTitle(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// "  How do   I reverse a linked list in C?" -> "How do I reverse a linked list in C?" (max ~60 chars).
export function provisionalTitle(content) {
  const text = content.replace(/\s+/g, ' ').trim();
  if (text.length <= 60) return text || 'New chat';
  const cut = text.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${(space > 30 ? cut.slice(0, space) : cut).trim()}…`;
}

// Model output -> a clean one-line title, or '' if nothing usable came back.
export function cleanTitle(text) {
  const line = String(text).split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  return line
    .replace(/[*_#`]/g, '')
    .trim()
    .replace(/^(title|শিরোনাম)\s*:\s*/i, '')
    .replace(/^["'“”‘’«]+|["'“”‘’»]+$/g, '')
    .replace(/[\s.!?।:;,]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

// Saves an AI-written title, unless the person has named the chat themselves meanwhile.
export async function applyTitle(chatId, raw) {
  const title = cleanTitle(raw);
  if (!title) return;
  const res = await Conversation.updateOne({ _id: chatId, titleSource: 'auto' }, { $set: { title } });
  if (res.modifiedCount) for (const listener of listeners) listener({ chatId: String(chatId), title });
}
