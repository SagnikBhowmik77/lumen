// Follow-up suggestion chips: 3 short questions the person might ask next, written by the fast
// model as part of the one after-reply request (afterReply.service.js). They arrive a moment
// after the reply.
import { Message } from '../models/index.js';

export { flushBackground as flushSuggestions } from './background.js';

const listeners = new Set();

export function onSuggestions(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Model output -> up to 3 clean suggestions. Prefers a JSON array (possibly inside a code fence);
// falls back to one suggestion per line ("1. ...", "- ...").
export function parseSuggestions(text) {
  let list = [];
  const json = String(text).match(/\[[\s\S]*\]/);
  if (json) {
    try {
      const parsed = JSON.parse(json[0]);
      if (Array.isArray(parsed)) list = parsed.filter((s) => typeof s === 'string');
    } catch { /* not JSON after all */ }
  }
  if (!list.length) {
    list = String(text).split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, ''));
  }
  const clean = list
    .map((s) => s.replace(/[*_`]/g, '').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 3 && s.length <= 120 && !/^```/.test(s));
  return [...new Set(clean)].slice(0, 3);
}

// Saves chips onto a finished reply (not one that was replaced or deleted meanwhile).
export async function applySuggestions(chatId, messageId, suggestions) {
  if (!suggestions.length) return;
  const res = await Message.updateOne({ _id: messageId, status: 'complete' }, { $set: { suggestions } });
  if (res.modifiedCount) {
    for (const listener of listeners) listener({ chatId: String(chatId), messageId: String(messageId), suggestions });
  }
}
