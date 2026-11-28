// Phase E: trust and Indian languages, on one reply at a time (on demand, so the free quota lasts).
//   factCheck        a second model checks the reply: ✓ checked / ⚠ disagreed on X, confidence and
//                    the exact phrases it is unsure about. Saved on the message (shown to everyone).
//   whyOf            what went into the reply: persona, memories, files, web sources, model, extras.
//   changeScript     the same words in another script: Bengali/Devanagari ⇄ Roman (cached).
//   explainToParents a short, warm, jargon-free version in simple Bengali/Hindi/English, ready to
//                    paste into WhatsApp (cached).
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Message } from '../models/index.js';
import { loadChat } from './chat.service.js';
import { cacheKey, getCached, putCached } from './cache.service.js';
import { detectLanguage } from '../ai/language.js';

async function replyIn(user, chatId, messageId) {
  const chat = await loadChat(user, chatId);
  const message = await Message.findOne({ _id: messageId, conversation: chat._id });
  if (!message || !message.content?.trim()) throw new HttpError(404, 'message_not_found', 'That message does not exist');
  if (message.role !== 'assistant') throw new HttpError(400, 'not_a_reply', 'Only replies can be checked or rewritten');
  return { chat, message };
}

async function cachedAsk(parts, ask) {
  const key = cacheKey(parts);
  const hit = await getCached(key);
  if (hit) return { text: hit.content, model: hit.model };
  const result = await ask();
  if (!result.truncated) await putCached(key, { content: result.text, provider: result.provider, model: result.model });
  return result;
}

// The first JSON object in a model's answer (it may wrap it in a code fence or a sentence).
export function firstJson(text) {
  const s = String(text ?? '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const LEVELS = ['high', 'medium', 'low'];

// Model output -> a checked fact-check record. Phrases it flags must really be in the reply.
export function cleanFactCheck(raw, replyText) {
  if (!raw || typeof raw !== 'object') return null;
  const verdict = ['agree', 'disagree', 'unsure'].includes(raw.verdict) ? raw.verdict : null;
  if (!verdict) return null;
  const issues = (Array.isArray(raw.issues) ? raw.issues : [])
    .map((x) => ({ claim: clip(x?.claim, 300), correction: clip(x?.correction, 500) }))
    .filter((x) => x.claim).slice(0, 6);
  const flags = (Array.isArray(raw.flags) ? raw.flags : [])
    .map((x) => ({ quote: clip(x?.quote, 200), reason: clip(x?.reason, 300) }))
    .filter((x) => x.quote.length >= 3 && replyText.includes(x.quote)).slice(0, 8);
  return {
    // "Disagree" with nothing named is not a disagreement anyone can act on.
    verdict: verdict === 'disagree' && !issues.length ? 'unsure' : verdict,
    confidence: LEVELS.includes(raw.confidence) ? raw.confidence : 'medium',
    summary: clip(raw.summary, 600),
    issues,
    flags,
  };
}

// A model other than the one that wrote the reply (streamChat still falls back if it is busy).
export function otherModel(replyModel) {
  const { chat, fast, fallbacks } = getProvider().models();
  return [chat, fast, ...fallbacks].find((m) => m && m !== replyModel) ?? chat;
}

export function publicFactCheck(f) {
  if (!f?.verdict) return null;
  return {
    verdict: f.verdict, confidence: f.confidence, summary: f.summary,
    issues: (f.issues ?? []).map((x) => ({ claim: x.claim, correction: x.correction })),
    flags: (f.flags ?? []).map((x) => ({ quote: x.quote, reason: x.reason })),
    model: f.model, sameModel: Boolean(f.sameModel), checkedAt: f.checkedAt,
  };
}

export async function factCheck(user, chatId, messageId) {
  const { message } = await replyIn(user, chatId, messageId);
  const done = message.factCheck;
  if (done?.verdict && done.contentLength === message.content.length) return { factCheck: publicFactCheck(done), cached: true };
  const question = message.parent ? await Message.findById(message.parent, { content: 1 }).lean() : null;
  const result = await getProvider().streamChat({
    user,
    model: otherModel(message.model),
    maxOutputTokens: 1500,
    system: 'You are a careful fact checker. You check another assistant\'s answer and reply with one JSON object only.',
    turns: [{
      role: 'user',
      text: 'Check the ANSWER to the QUESTION for factual mistakes. Judge only facts (names, dates, numbers, '
        + 'definitions, steps, code behaviour), not style. Today is '
        + `${new Date().toISOString().slice(0, 10)}; anything that depends on live data you cannot verify is "unsure".\n`
        + 'Reply with {"verdict": "agree" | "disagree" | "unsure", "confidence": "high" | "medium" | "low", '
        + '"summary": "one or two sentences", "issues": [{"claim": "what the answer says", "correction": "what is right"}], '
        + '"flags": [{"quote": "an exact short phrase copied from the answer", "reason": "why it is uncertain"}]}. '
        + '"issues" only for claims you are confident are wrong. "flags" for claims that may be wrong or out of date.\n\n'
        + `QUESTION:\n${(question?.content ?? '').slice(0, 3000)}\n\nANSWER:\n${message.content.slice(0, 12000)}`,
    }],
  });
  const check = cleanFactCheck(firstJson(result.text), message.content);
  if (!check) throw new HttpError(502, 'check_failed', 'The checking model gave an answer Lumen could not read. Try again.');
  message.factCheck = {
    ...check, model: result.model, sameModel: result.model === message.model,
    checkedAt: new Date(), contentLength: message.content.length,
  };
  await message.save();
  return { factCheck: publicFactCheck(message.factCheck), cached: false };
}

// What went into a reply. Memories are shown only to the chat's owner (whose memories they are).
export async function whyOf(user, chatId, messageId) {
  const { chat, message } = await replyIn(user, chatId, messageId);
  const b = message.basis ?? {};
  const mine = String(chat.owner) === String(user._id);
  return {
    model: message.model, provider: message.provider, fromCache: Boolean(message.fromCache),
    latencyMs: message.latencyMs, tokens: message.tokens,
    recorded: Boolean(b.recorded),
    persona: b.persona || null,
    memories: mine ? (b.memories ?? []) : [],
    memoriesHidden: !mine && (b.memories?.length ?? 0) > 0,
    files: [...new Set((message.citations ?? []).map((c) => c.name))],
    sources: (message.sources ?? []).map((x) => ({ url: x.url, title: x.title, kind: x.kind })),
    searchProvider: message.searchProvider ?? null,
    language: b.language || null,
    history: b.history ?? 0,
    media: b.media ?? 0,
    notes: b.notes ?? [],
    variant: message.variant ?? null,
    factCheck: publicFactCheck(message.factCheck),
  };
}

const BENGALI = /[ঀ-৿]/;
const DEVANAGARI = /[ऀ-ॿ]/;
export const SCRIPTS = { roman: 'Roman (English letters)', bengali: 'Bengali script', devanagari: 'Devanagari script' };
export const scriptOf = (text) => (BENGALI.test(text) ? 'bengali' : DEVANAGARI.test(text) ? 'devanagari' : 'roman');

export async function changeScript(user, chatId, messageId, to) {
  const { message } = await replyIn(user, chatId, messageId);
  if (scriptOf(message.content) === to) return { script: to, text: message.content, unchanged: true };
  // Plain English has no other script to be written in; that needs a translation instead.
  // (Found live: Gemini rightly gave English back unchanged when asked for Devanagari.)
  if (scriptOf(message.content) === 'roman' && !['banglish', 'hinglish'].includes(detectLanguage(message.content))) {
    throw new HttpError(400, 'english_text', 'This reply is in English, so there is no other script to show it in. Use 🌐 Translate instead.');
  }
  const how = to === 'roman'
    ? 'Write the text below in Roman (English) letters the way people type it in chats (e.g. "ami bhalo achi", "main theek hoon"). Do not translate: keep the same words and language.'
    : `Write the text below in ${SCRIPTS[to]}. It is ${to === 'bengali' ? 'Bengali' : 'Hindi'} written in Roman letters (or mixed): write the same words properly in ${SCRIPTS[to]}. Keep English technical words in English letters. Do not translate.`;
  const result = await cachedAsk(['script', String(message._id), String(message.updatedAt), to], () => getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 4000,
    system: 'You transliterate text between scripts exactly.',
    turns: [{ role: 'user', text: `${how} Keep the Markdown formatting, numbers and code exactly as they are. Reply with the text only.\n\n${message.content.slice(0, 12000)}` }],
  }));
  return { script: to, text: result.text.trim(), unchanged: false };
}

const PARENT_LANGUAGES = { bn: 'simple Bengali (Bangla script)', hi: 'simple Hindi (Devanagari script)', en: 'simple English' };
export const PARENTS = Object.keys(PARENT_LANGUAGES);

export async function explainToParents(user, chatId, messageId, language) {
  const { message } = await replyIn(user, chatId, messageId);
  const result = await cachedAsk(['parents', String(message._id), String(message.updatedAt), language], () => getProvider().streamChat({
    user,
    fast: true,
    maxOutputTokens: 1200,
    system: 'You explain things kindly to elderly Indian parents who are not used to technology or jargon.',
    turns: [{
      role: 'user',
      text: `Explain the text below to my parents in ${PARENT_LANGUAGES[language]}. Use short sentences, everyday words and `
        + 'one everyday example if it helps. No jargon, no English technical terms unless there is no other word (then explain it). '
        + 'At most 120 words. Format it for WhatsApp: *bold* for the key point, no Markdown headings, no tables, no code. '
        + `Reply with the message only.\n\n${message.content.slice(0, 8000)}`,
    }],
  }));
  return { language, text: result.text.trim() };
}
