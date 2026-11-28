// One-off questions to the AI (POST /api/ai/ask): the brief's Day 3 endpoint, used to test the
// AI with Postman before chats exist. Chats (step 4/5) reuse the same pieces with history.
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { AiError } from '../ai/errors.js';
import { Memory, Persona } from '../models/index.js';
import { buildSystemPrompt } from './prompt.service.js';
import { reserveMessage, recordReply, releaseMessage, usageFor } from './usage.service.js';
import { cacheKey, getCached, normalizeQuestion, putCached } from './cache.service.js';
import { MEMORY_LIMIT } from './memory.service.js';
import { quotaStatus } from './quota.service.js';
import { detectLanguage } from '../ai/language.js';
import { LANGUAGE_NAMES } from './prompt.service.js';
import { CATEGORIES, LANGUAGES, TONES } from '../models/index.js';
import { BOARDS, MARKS, modeOptionsList } from './modes.service.js';

// Choices the app shows in its settings and persona forms.
export function aiOptions() {
  return {
    languages: LANGUAGES.map((code) => ({ code, name: code === 'auto' ? 'Same as I write' : LANGUAGE_NAMES[code]?.replace(/ \(.*\)$/, '') ?? code })),
    tones: TONES,
    categories: CATEGORIES,
    modes: modeOptionsList(),
    boards: BOARDS,
    marks: MARKS,
  };
}

export async function aiStatus(user) {
  const provider = getProvider();
  const status = {
    provider: provider.name,
    configured: provider.configured(),
    models: provider.models(),
    dailyMessageLimit: config.dailyMessageLimit,
  };
  // Admins also see today's free-tier quota per model (requests sent, which are used up, reset time).
  if (user?.role === 'admin') status.quota = await quotaStatus();
  return status;
}

// The persona asked for, else the person's default persona (if it still exists), else none.
export async function resolvePersona(user, personaId) {
  if (personaId) {
    const persona = await Persona.findOne({ _id: personaId, owner: user._id }).lean();
    if (!persona) throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
    return persona;
  }
  if (user.settings?.defaultPersona) {
    return Persona.findOne({ _id: user.settings.defaultPersona, owner: user._id }).lean();
  }
  return null;
}

export async function memoriesFor(user) {
  if (!user.settings?.memoryEnabled) return [];
  // Phase I: memories past their end date are no longer used.
  const now = new Date();
  return Memory.find({ user: user._id, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] }).sort({ createdAt: -1 }).limit(MEMORY_LIMIT).lean();
}

export async function ask(user, { question, personaId }, { signal } = {}) {
  const provider = getProvider();
  if (!provider.configured()) throw new AiError('ai_not_configured');
  const persona = await resolvePersona(user, personaId);
  const memories = await memoriesFor(user);
  const now = new Date();
  (await import('./special.service.js')).assertCanChat(user, now);
  const started = Date.now();
  const { day } = await reserveMessage(user, now);

  const settings = user.settings ?? {};
  // Answers that used memories are personal and change as memories change: not cached.
  const key = memories.length === 0 && cacheKey([
    'ask', String(user._id), dayIn(now, config.timeZone), provider.name, provider.models().chat,
    persona ? [String(persona._id), persona.updatedAt] : null, settings.language, settings.botName, settings.contentFilter ?? 'standard', settings.special?.mode ?? 'off', String(settings.special?.exam?.at ?? ''),
    normalizeQuestion(question),
  ]);

  if (key) {
    const hit = await getCached(key);
    if (hit) {
      await releaseMessage(user, day, { cacheHit: true });
      return {
        answer: hit.content, provider: hit.provider, model: hit.model, fromCache: true, truncated: false,
        tokens: { input: 0, output: 0 }, latencyMs: Date.now() - started, usage: await usageFor(user),
      };
    }
  }

  const { filterRule } = await import('./security.service.js');
  const filter = filterRule(user);
  const { specialRule } = await import('./special.service.js');
  const system = [buildSystemPrompt({
    botName: settings.botName, userName: user.name, persona, memories, language: settings.language,
    detectedLanguage: detectLanguage(question), now,
  }), filter?.rule, specialRule(user, now)?.rule].filter(Boolean).join('\n\n');
  let result;
  try {
    result = await provider.streamChat({ user, system, turns: [{ role: 'user', text: question }], signal });
  } catch (err) {
    await releaseMessage(user, day, { failed: !(err instanceof AiError && err.code === 'ai_stopped') });
    if (err instanceof AiError && err.detail) console.warn(`AI ${err.code}: ${err.detail}`);
    throw err;
  }
  await recordReply(user, day, result.usage);
  if (key && !result.truncated) await putCached(key, { content: result.text, provider: result.provider, model: result.model });
  return {
    answer: result.text, provider: result.provider, model: result.model, fromCache: false, truncated: result.truncated,
    tokens: result.usage, latencyMs: result.latencyMs, usage: await usageFor(user),
  };
}
