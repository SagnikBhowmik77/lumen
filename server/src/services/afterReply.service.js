// After a reply, Lumen may want three small extras: a title for a new chat, follow-up chips, and
// facts the person just told it about themselves. On the free tier every request counts (seen
// live: 20 a day per model), so all three come from ONE request to the fast model, asking only for
// what is actually needed; when nothing is needed, no request is made.
import { getProvider } from '../ai/provider.js';
import { Memory } from '../models/index.js';
import { track } from './background.js';
import { applyTitle } from './title.service.js';
import { applySuggestions, parseSuggestions } from './suggestions.service.js';
import { applyFacts, live, MEMORY_LIMIT, mentionsSelf, parseFactItems } from './memory.service.js';

export { flushBackground as flushAfterReply } from './background.js';

// What one finished reply needs. questionId is set only for a new question (not a regeneration),
// since only new words from the person can hold new facts.
// In a group room nothing is remembered: people talk to each other there, not privately to Lumen.
export function extrasWanted(user, { isFirst, titleSource, questionId, question, inRoom = false }) {
  return {
    title: Boolean(isFirst && titleSource === 'auto'),
    suggestions: user.settings?.followUps !== false,
    memories: !inRoom && user.settings?.memoryEnabled !== false && Boolean(questionId) && mentionsSelf(question),
  };
}

export function scheduleAfterReply(user, ctx) {
  const want = extrasWanted(user, ctx);
  if (!want.title && !want.suggestions && !want.memories) return null;
  return track(run(user, ctx, want), 'After-reply extras');
}

// The first {...} in the model's answer, or {} if there is none.
export function parseExtras(text) {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return {};
  try {
    const data = JSON.parse(match[0]);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

async function run(user, { chatId, questionId, replyId, question, answer }, want) {
  const known = want.memories ? await Memory.find({ user: user._id, ...live() }, { text: 1 }).sort({ createdAt: -1 }).lean() : [];
  if (known.length >= MEMORY_LIMIT) want.memories = false;
  const keys = Object.keys(want).filter((k) => want[k]);
  if (!keys.length) return;

  const rules = [];
  if (want.title) {
    rules.push('"title": a title of at most 6 words for this conversation, in the same language and script as the '
      + 'user\'s message; no quotes, no full stop.');
  }
  if (want.suggestions) {
    rules.push('"suggestions": an array of exactly 3 short follow-up questions the user might ask next (each under '
      + '12 words), in the same language and script as the user\'s message.');
  }
  if (want.memories) {
    rules.push('"memories": an array of lasting facts about the user, taken ONLY from the User\'s message (never from '
      + 'the Assistant): their name, preferences, background (studies, job, city), ongoing goals, or things they ask '
      + 'to be remembered. Not questions, passing moods, other people, or secrets (passwords, OTPs, card, bank or ID '
      + 'numbers). Each a short first-person sentence in the user\'s language, e.g. "I am vegetarian". Skip facts '
      + 'already known. If a fact updates or contradicts a known one (moved city, changed plan), write it as '
      + '{"text": "...", "replaces": <number of the known fact>}. If it is only true until a date (an exam on Friday), add '
      + `"until": "YYYY-MM-DD" (today is ${new Date().toISOString().slice(0, 10)}). [] if none.\nAlready known:\n`
      + `${known.map((m, i) => `${i + 1}. ${m.text}`).join('\n') || '- (nothing yet)'}`);
  }

  const result = await getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 700,
    system: 'You add small extras after a chat reply. You answer with one JSON object and nothing else.',
    turns: [{
      role: 'user',
      text: `Reply with one JSON object only, with these keys: ${keys.join(', ')}.\n${rules.map((r) => `- ${r}`).join('\n')}\n\n`
        + `User: ${question.slice(0, 2000)}\n\nAssistant: ${answer.slice(0, 2500)}`,
    }],
  });
  const data = parseExtras(result.text);
  if (want.title && typeof data.title === 'string') await applyTitle(chatId, data.title);
  if (want.suggestions && Array.isArray(data.suggestions)) {
    await applySuggestions(chatId, replyId, parseSuggestions(JSON.stringify(data.suggestions)));
  }
  if (want.memories && Array.isArray(data.memories)) {
    await applyFacts(user, parseFactItems(data.memories, known), { chatId, messageId: questionId, knownCount: known.length });
  }
}
