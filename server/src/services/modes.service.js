// Phase G: modes and personas.
//   Chat modes: how the AI behaves in one chat (study hints, exam answers sized by marks, writing
//   feedback with inline comments, time travel, roleplay practice, language partner, debate
//   trainer, story builder, recipe helper, WhatsApp-forward fact check). Each adds instructions
//   to the reply's system prompt; practice modes can be scored at the end.
//   Per-chat devil's advocate, per-person emoji level, and frustration detection.
//   Persona duel (two personas answer the same question side by side) and shareable personas.
import crypto from 'node:crypto';
import { z } from 'zod';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { AiError } from '../ai/errors.js';
import { Conversation, Message, Persona } from '../models/index.js';
import { buildSystemPrompt, LANGUAGE_NAMES } from './prompt.service.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { detectLanguage } from '../ai/language.js';
import { BUILT_IN_PERSONAS, PERSONA_LIMIT } from './persona.service.js';
import { loadChat } from './chat.service.js';
import { firstJson } from './trust.service.js';

const text = (min, max) => z.string().trim().min(min).max(max);
export const BOARDS = ['CBSE', 'ICSE', 'WBBSE', 'WBCHSE', 'JEE', 'NEET', 'UPSC', 'WBCS'];
export const MARKS = [1, 2, 3, 5, 10, 15];
const LENGTH_FOR_MARKS = {
  1: 'one line or a single word/term, nothing more',
  2: 'about 30-40 words: a definition plus one key point or example',
  3: 'about 60-80 words: three clear points',
  5: 'about 120-150 words: a short intro, 4-5 points with a labelled diagram description or example if it fits, and a one-line conclusion',
  10: 'about 250-300 words: introduction, well-organised points under small headings, examples/diagram description, conclusion',
  15: 'about 250 words for UPSC GS Mains (or 350-400 words otherwise): introduction, body with sub-headings and data/examples, way forward, conclusion',
};
const ROLEPLAYS = {
  job_interview: 'a job interviewer for a fresher software/IT role in India',
  viva: 'an external examiner taking a college viva',
  customer_complaint: 'an upset customer calling customer support',
  salary_talk: 'a manager the person is asking for a raise',
  visa_interview: 'a visa officer at a consulate interview',
  parent_talk: 'a worried Indian parent the person needs to convince about their career choice',
};

// Every mode: label, emoji, its options, the instruction it adds, and whether it can be scored.
export const MODES = {
  study: {
    label: 'Study mode', emoji: '📚', hint: 'Hints and guiding questions, not straight answers',
    options: z.object({}).strict(),
    instruction: () => 'STUDY MODE. The person is learning. Do NOT give the final answer or the full solution straight away. '
      + 'Give a hint or the next small step, ask one guiding question, and let them try. Check their attempt and say what is right '
      + 'and what to fix. If they are stuck after two tries, show one more step. Give the full answer only if they clearly ask for it '
      + '("show the answer"), and then explain why.',
  },
  exam: {
    label: 'Exam prep', emoji: '📝', hint: 'Answers sized for the marks, in your board\'s style',
    options: z.object({ board: z.enum(BOARDS), marks: z.coerce.number().refine((n) => MARKS.includes(n), 'Pick 1, 2, 3, 5, 10 or 15') }).strict(),
    instruction: ({ board, marks }) => `EXAM PREP MODE for ${board}. Write answers the way a ${board} examiner expects for a ${marks}-mark question: `
      + `${LENGTH_FOR_MARKS[marks]}. Use the keywords examiners look for, in **bold**. `
      + (['JEE', 'NEET'].includes(board)
        ? 'For numericals and MCQs: show the shortest correct method step by step, give the final option/answer clearly, and add one line on the common trap. '
        : '')
      + 'After the answer add one line "Examiner tip:" with how marks are given. If the question is ambiguous, answer the most likely exam version.',
  },
  writing: {
    label: 'Writing feedback', emoji: '✍️', hint: 'Comments on exact parts of what you wrote',
    options: z.object({ kind: z.enum(['essay', 'email', 'application', 'sop', 'story', 'other']) }).strict(),
    instruction: ({ kind }) => `WRITING FEEDBACK MODE. The person sends their own ${kind === 'sop' ? 'statement of purpose' : kind} for feedback. `
      + 'Start your reply with a ```feedback block containing JSON: {"score": 1-10, "summary": "two sentences", "comments": '
      + '[{"quote": "a short exact phrase copied character for character from their text", "comment": "what to change and why"}]} '
      + 'with 3-8 comments on the most important points (grammar, clarity, tone, structure). Then, below the block, give a short '
      + 'improved version of the weakest paragraph. Do not rewrite the whole text unless asked. If the message is not a piece of '
      + 'writing, just ask them to paste the text they want feedback on.',
  },
  time_travel: {
    label: 'Time travel chat', emoji: '⏳', hint: 'Talk to a historical figure, as of a year',
    options: z.object({ who: text(2, 120), year: z.coerce.number().int().min(-3000).max(2000).optional() }).strict(),
    instruction: ({ who, year }) => `TIME TRAVEL MODE (imaginative history roleplay). Speak in the first person as ${who}${year ? ` in the year ${year}` : ''}, `
      + 'using what they knew and how they spoke then, based on the historical record. You know nothing after that time: if asked '
      + 'about later events, react in character with curiosity. Keep it respectful and true to known facts; when you invent a '
      + 'detail, keep it plausible. In your first reply, add one short line in italics that this is an imaginative recreation. '
      + 'If asked to play a living private person, decline politely and suggest a historical figure.',
  },
  roleplay: {
    label: 'Roleplay practice', emoji: '🎭', hint: 'Practise a real conversation, then get a score', scored: true,
    options: z.object({ scenario: z.enum(Object.keys(ROLEPLAYS)).or(z.literal('custom')), custom: text(3, 200).optional() }).strict()
      .refine((o) => o.scenario !== 'custom' || o.custom, 'Describe the situation'),
    instruction: ({ scenario, custom }) => `ROLEPLAY PRACTICE MODE. Play ${scenario === 'custom' ? custom : ROLEPLAYS[scenario]}. `
      + 'Stay in role. Say one thing or ask one question at a time, like a real person would, and react realistically to what the '
      + 'person says (push back a little when it fits). Keep turns short. Do not give feedback during the roleplay; it is given '
      + 'when they press "End & score". If this is the first message, open the scene in role.',
  },
  language: {
    label: 'Language partner', emoji: '🗣️', hint: 'Chat in a language you are learning, with corrections',
    options: z.object({
      language: z.enum(Object.keys(LANGUAGE_NAMES).filter((c) => c !== 'auto')),
      level: z.enum(['beginner', 'intermediate', 'advanced']),
    }).strict(),
    scored: true,
    instruction: ({ language, level }) => `LANGUAGE EXCHANGE MODE. The person is learning ${LANGUAGE_NAMES[language]} at ${level} level. `
      + `Reply mostly in ${LANGUAGE_NAMES[language]} with ${level === 'beginner' ? 'very simple words and short sentences, and an English gloss in brackets for new words' : level === 'intermediate' ? 'everyday words; gloss only rare words' : 'natural, rich language'}. `
      + 'Keep the conversation going with a question. After your reply, add a short section "✏️ Corrections" listing their mistakes '
      + '(their words → correct words, with a 3-6 word reason in English), or "✏️ No mistakes, great!" if there were none.',
  },
  debate: {
    label: 'Debate trainer', emoji: '⚖️', hint: 'The AI argues the other side; scored at the end', scored: true,
    options: z.object({ topic: text(3, 200), side: z.enum(['for', 'against']) }).strict(),
    instruction: ({ topic, side }) => `DEBATE TRAINER MODE. Motion: "${topic}". The person argues ${side.toUpperCase()} the motion; you argue `
      + `${side === 'for' ? 'AGAINST' : 'FOR'} it, firmly but fairly. Each turn: rebut their strongest point directly, add one new argument `
      + 'with evidence or an example, and end with a pointed question for them. Keep each turn under 150 words. Never switch sides. '
      + 'If this is the first message, give your opening statement.',
  },
  story: {
    label: 'Story builder', emoji: '📖', hint: 'Write a story together: pick one of 3 choices each step',
    options: z.object({ genre: text(2, 60).optional() }).strict(),
    instruction: ({ genre }) => `STORY BUILDER MODE${genre ? ` (${genre})` : ''}. Write the story one short step at a time (120-200 words), vivid and `
      + 'easy to follow. End every step with a ```choices block holding a JSON array of exactly 3 short, different options for what '
      + 'happens next (each under 12 words). The person picks one (or writes their own) and you continue from it. Keep characters '
      + 'and details consistent. When they say "the end", write a satisfying ending without choices.',
  },
  recipe: {
    label: 'Recipe helper', emoji: '🍳', hint: 'Send a photo of your fridge; recipes scale to servings',
    options: z.object({ servings: z.coerce.number().int().min(1).max(20), diet: z.enum(['any', 'veg', 'vegan', 'eggetarian', 'jain']) }).strict(),
    instruction: ({ servings, diet }) => `RECIPE MODE. Suggest dishes the person can cook from what they have (look closely at any photo of their fridge `
      + `or kitchen and list what you can see). Diet: ${diet === 'any' ? 'no restriction' : diet}${diet === 'jain' ? ' (no onion, garlic, potato or other root vegetables)' : ''}. `
      + 'Prefer Indian home cooking unless asked otherwise. For the recipe they choose (or if they ask for one), give a ```widget block '
      + `{"type":"recipe","title":"...","servings":${servings},"minutes":30,"ingredients":[{"item":"rice","qty":200,"unit":"g"}],"steps":["..."]} `
      + 'with numeric qty (use 0 for "to taste") so the app can scale it. Mention substitutes for anything they do not have.',
  },
  forward_check: {
    label: 'WhatsApp forward check', emoji: '🔍', hint: 'Paste a forward or screenshot; get a verdict and a polite reply',
    options: z.object({}).strict(),
    web: true,
    instruction: () => 'FORWARD CHECK MODE. The person pastes a WhatsApp/social media forward (text or a screenshot). Check its claims against '
      + 'the search results given and well-established facts. Reply in this shape: first line "Verdict: ✅ True" / "❌ False" / '
      + '"⚠️ Misleading" / "❓ Cannot verify"; then "Why:" in 2-4 short bullet points citing the sources; then '
      + '"Reply you can send:" with a short, polite message for the family group in the same language as the forward. '
      + 'Never call anyone foolish. If health advice is involved, say to ask a doctor.',
  },
};
export const MODE_IDS = Object.keys(MODES);

// Checks and cleans a mode from the app (null = normal chat).
export function cleanMode(mode) {
  if (!mode || mode.id === 'none') return null;
  const def = MODES[mode.id];
  if (!def) throw new HttpError(400, 'unknown_mode', 'That mode does not exist');
  const parsed = def.options.safeParse(mode.options ?? {});
  if (!parsed.success) {
    throw new HttpError(400, 'bad_mode_options', parsed.error.issues[0]?.message ?? 'Check the mode settings',
      parsed.error.issues.map((i) => ({ field: `mode.options.${i.path.join('.')}`, message: i.message })));
  }
  return { id: mode.id, options: parsed.data };
}

export const modeLabel = (mode) => (mode?.id && MODES[mode.id] ? `${MODES[mode.id].emoji} ${MODES[mode.id].label}` : null);
export const modeWantsWeb = (mode) => Boolean(mode?.id && MODES[mode.id]?.web);
export function modeOptionsList() {
  return MODE_IDS.map((id) => ({ id, label: MODES[id].label, emoji: MODES[id].emoji, hint: MODES[id].hint, scored: Boolean(MODES[id].scored) }));
}

const EMOJI = {
  none: 'Do not use any emoji.',
  some: null,
  lots: 'Use plenty of fitting emoji to make replies lively (but keep code and facts clean).',
};

// Signs that someone is fed up: repeated "it's not working", shouting, "!!!", or the Bengali and
// Hindi ways of saying so. Only used to answer more calmly; never shown or stored as a judgement.
const FED_UP = [
  /\bnot (?:working|helpful|what i asked)\b/i, /\b(?:does|did)n'?t work\b/i, /\bstill (?:wrong|not)\b/i, /\bwrong again\b/i,
  /\buseless\b/i, /\bstupid\b/i, /\bfrustrat/i, /\bannoying\b/i, /\bwaste of (?:my )?time\b/i, /\byou (?:don'?t|do not) understand\b/i,
  /\bkaj korche na\b/i, /\bkichhu(?:i)? hochhe na\b/i, /বিরক্ত/, /কাজ করছে না/, /\bbekaar\b/i, /\bkaam nahi\b/i, /बेकार/, /काम नहीं/,
];
export function seemsFrustrated(message) {
  const s = String(message ?? '');
  if (FED_UP.some((r) => r.test(s))) return true;
  if (/[!?]{3,}/.test(s)) return true;
  const words = s.match(/[A-Za-z]{3,}/g) ?? [];
  return words.length >= 3 && words.filter((w) => w === w.toUpperCase()).length / words.length >= 0.6;
}

// The extra instructions (and "why" notes) a chat's mode and settings add to a reply.
export function modeExtras(chat, settings, question) {
  const extra = [];
  const notes = [];
  if (chat.mode?.id && MODES[chat.mode.id]) {
    extra.push(MODES[chat.mode.id].instruction(chat.mode.options ?? {}));
    notes.push(`Mode: ${modeLabel(chat.mode)}`);
  }
  if (chat.devilsAdvocate) {
    extra.push('DEVIL\'S ADVOCATE IS ON. After answering, challenge the person\'s view or plan respectfully: give the strongest '
      + 'counter-arguments, risks and assumptions they may have missed, under a heading "😈 The other side". Do not just agree.');
    notes.push('Devil\'s advocate is on');
  }
  const emoji = EMOJI[settings?.emojiLevel ?? 'some'];
  if (emoji) { extra.push(emoji); notes.push(`Emoji level: ${settings.emojiLevel}`); }
  // Phase T: low-data mode asks for short answers (fewer bytes, faster on slow connections).
  if (settings?.lowData === 'on') {
    extra.push('LOW-DATA MODE: keep the answer short (under about 120 words) unless the person asks for detail; no tables, diagrams or charts unless asked.');
    notes.push('Low-data mode is on, so it kept the answer short');
  }
  if (seemsFrustrated(question)) {
    extra.push('The person seems frustrated. Briefly acknowledge it without being dramatic, keep this answer short and calm, '
      + 'go step by step, and check whether the earlier answer missed what they wanted. Do not repeat the same answer.');
    notes.push('You seemed frustrated, so it kept this answer short and calm');
  }
  return { extra, notes };
}

// ---------------------------------------------------------------------------------------------
// End & score (roleplay, language partner, debate).

export async function scoreChat(user, chatId) {
  const chat = await loadChat(user, chatId);
  const def = MODES[chat.mode?.id];
  if (!def?.scored) throw new HttpError(400, 'not_scored', 'Only roleplay, language partner and debate chats are scored');
  const messages = await Message.find({ conversation: chat._id, status: 'complete' }, { role: 1, content: 1 }).sort({ createdAt: 1 }).lean();
  const turns = messages.filter((m) => m.role === 'user').length;
  if (turns < 2) throw new HttpError(400, 'too_short', 'Have at least two turns first, then score it');
  const transcript = messages.slice(-40).map((m) => `${m.role === 'user' ? 'PERSON' : 'AI'}: ${m.content.slice(0, 1500)}`).join('\n\n');
  const result = await getProvider().streamChat({
    user,
    maxOutputTokens: 1200,
    system: 'You are a fair, encouraging coach. You reply with one JSON object only.',
    turns: [{
      role: 'user',
      text: `This was a practice session: ${def.label}. Context: ${def.instruction(chat.mode.options ?? {}).slice(0, 600)}\n\n`
        + 'Score how well the PERSON did (not the AI) and reply with {"score": 0-10, "summary": "two sentences", '
        + '"strengths": ["up to 3 short points"], "improve": ["up to 3 short, specific tips"]}. Quote their words where it helps.\n\n'
        + `TRANSCRIPT:\n${transcript}`,
    }],
  });
  const raw = firstJson(result.text);
  const score = Number(raw?.score);
  if (!raw || !Number.isFinite(score)) throw new HttpError(502, 'score_failed', 'The coach gave an answer Lumen could not read. Try again.');
  const list = (v) => (Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 3);
  const modeResult = {
    score: Math.max(0, Math.min(10, Math.round(score * 10) / 10)), summary: String(raw.summary ?? '').slice(0, 600),
    strengths: list(raw.strengths), improve: list(raw.improve), at: new Date(), turns,
  };
  await Conversation.updateOne({ _id: chat._id }, { $set: { modeResult } });
  return { modeResult };
}

// ---------------------------------------------------------------------------------------------
// Persona duel: the same question to two personas, answers side by side. Each answer is one
// message of the daily limit (it is two real AI requests).

async function duelPersona(user, ref) {
  if (!ref) return null;
  if (ref.startsWith('builtin:')) {
    const b = BUILT_IN_PERSONAS.find((p) => p.key === ref.slice(8));
    if (!b) throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
    return b;
  }
  const p = await Persona.findOne({ _id: ref, owner: user._id }).lean();
  if (!p) throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
  return p;
}

async function oneSide(user, persona, question, now) {
  const { day } = await reserveMessage(user, now);
  const settings = user.settings ?? {};
  const who = persona ? { name: persona.name, emoji: persona.emoji } : { name: settings.botName || 'Lumen', emoji: '💡' };
  try {
    const result = await getProvider().streamChat({
      user,
      system: buildSystemPrompt({ botName: settings.botName, userName: user.name, persona, language: settings.language, detectedLanguage: detectLanguage(question), now }),
      turns: [{ role: 'user', text: question }],
    });
    await recordReply(user, day, result.usage);
    return { persona: who, text: result.text, model: result.model, error: null };
  } catch (err) {
    await releaseMessage(user, day, { failed: true });
    const e = err instanceof AiError || err instanceof HttpError ? err : new AiError('ai_failed', { detail: err.message });
    return { persona: who, text: '', model: null, error: { code: e.code, message: e.message } };
  }
}

export async function personaDuel(user, { question, a, b }) {
  if ((a ?? '') === (b ?? '')) throw new HttpError(400, 'same_persona', 'Pick two different personas');
  const [pa, pb] = await Promise.all([duelPersona(user, a), duelPersona(user, b)]);
  const now = new Date();
  // One after the other: the free tier allows only a few requests at the same moment.
  const first = await oneSide(user, pa, question, now);
  const second = await oneSide(user, pb, question, now);
  if (first.error && second.error) throw new HttpError(503, first.error.code, first.error.message);
  return { question, answers: [first, second] };
}

// ---------------------------------------------------------------------------------------------
// Shareable personas: a link anyone can open to see a persona and add a copy to their own list.

const PUBLIC_FIELDS = (p) => ({ name: p.name, emoji: p.emoji, description: p.description, tone: p.tone, category: p.category, instructions: p.instructions });

export async function sharePersona(user, id) {
  const p = await Persona.findOne({ _id: id, owner: user._id });
  if (!p) throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
  if (!p.shareToken) { p.shareToken = crypto.randomBytes(12).toString('base64url'); await p.save(); }
  return { token: p.shareToken };
}

export async function unsharePersona(user, id) {
  const r = await Persona.updateOne({ _id: id, owner: user._id }, { $set: { shareToken: null } });
  if (!r.matchedCount) throw new HttpError(404, 'unknown_persona', 'That persona does not exist');
}

async function sharedPersona(token) {
  const p = await Persona.findOne({ shareToken: token }).populate('owner', 'name').lean();
  if (!p) throw new HttpError(404, 'share_not_found', 'This persona link does not work any more');
  return p;
}

export async function viewSharedPersona(token) {
  const p = await sharedPersona(token);
  return { persona: { ...PUBLIC_FIELDS(p), by: p.owner?.name?.split(' ')[0] ?? 'Someone' } };
}

export async function copySharedPersona(user, token) {
  const p = await sharedPersona(token);
  if (String(p.owner?._id) === String(user._id)) throw new HttpError(400, 'own_persona', 'This persona is already yours');
  if ((await Persona.countDocuments({ owner: user._id })) >= PERSONA_LIMIT) throw new HttpError(400, 'persona_limit', `You can have up to ${PERSONA_LIMIT} personas`);
  let name = p.name;
  for (let i = 2; await Persona.exists({ owner: user._id, name }).collation({ locale: 'en', strength: 2 }); i++) name = `${p.name.slice(0, 36)} ${i}`;
  const copy = await Persona.create({ owner: user._id, ...PUBLIC_FIELDS(p), name });
  return { persona: { id: String(copy._id), name: copy.name, emoji: copy.emoji } };
}
