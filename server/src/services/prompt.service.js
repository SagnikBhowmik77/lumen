// Builds what is sent to the AI: the system instructions (who the bot is, who it talks to,
// persona, language, memories) and a window of the conversation that fits the budget.
import { config } from '../config.js';
import { fence, untrustedNotice } from './injection.service.js';
import { longDate } from '../dates.js';

export const LANGUAGE_NAMES = {
  en: 'English',
  bn: 'Bengali (Bangla script)',
  hi: 'Hindi (Devanagari script)',
  hinglish: 'Hinglish (Hindi written in Latin letters, mixed with English, as people text)',
  banglish: 'Banglish (Bengali written in Latin letters, mixed with English, as people text)',
  ta: 'Tamil',
  te: 'Telugu',
  mr: 'Marathi',
  gu: 'Gujarati',
  ur: 'Urdu',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  ar: 'Arabic',
  ja: 'Japanese',
};

const TONE_RULES = {
  neutral: '',
  friendly: 'Be warm and friendly, like a helpful friend.',
  formal: 'Use a formal, professional tone.',
  concise: 'Be brief: short answers, no filler.',
  playful: 'Be light-hearted and playful, with a little humour where it fits.',
  encouraging: 'Be encouraging and patient, like a good teacher.',
};

// language: the person's setting ('auto' or a code). detected: what their latest message is written
// in (src/ai/language.js), used to make 'auto' explicit for the model.
export function languageRule(language, detected = null) {
  if (!language || language === 'auto') {
    const general = 'Reply in the same language and script the user writes in: Bengali in Bangla script, '
      + 'Hindi in Devanagari, Hinglish or Banglish in Latin letters, and so on. If unsure, use English.';
    if (!detected || !LANGUAGE_NAMES[detected]) return general;
    // Said for English too: seen live, a small model answered an English question that mentioned
    // Pune in Hinglish when left to guess.
    return `${general}\nThe user's latest message is in ${LANGUAGE_NAMES[detected]}: reply in that language and script.`;
  }
  return `Always reply in ${LANGUAGE_NAMES[language] ?? language}, even when the user writes in another language.`;
}

// persona: { name, emoji, description, tone, instructions } or null.
// memories: [{ text }], newest first.
export function buildSystemPrompt({
  botName = 'Lumen', userName, persona = null, memories = [], language = 'auto', detectedLanguage = null, now = new Date(),
  excerpts = [], group = null,
}) {
  const lines = [
    `You are ${botName}, a helpful AI assistant in the Lumen chat app.`,
    // A group room: several people, each message labelled with its writer.
    group
      ? `This is a group chat with ${group.people.length} people: ${group.people.join(', ')}. Each user message starts `
        + `with the name of the person who wrote it. The latest message is from ${userName}; answer them, and use `
        + 'names when it helps. Do not write a name label at the start of your own replies.'
      : (userName ? `You are talking with ${userName}.` : null),
    `Today is ${longDate(now, config.timeZone)} (time zone ${config.timeZone}).`,
  ];
  // Phase Z2: rules the team set in the admin dashboard, for every chat.
  if (config.ai.houseRules) lines.push('', 'Rules from the team that runs this app (always follow them):', config.ai.houseRules);
  if (persona) {
    lines.push('', `The user chose the persona "${persona.name}"${persona.description ? `: ${persona.description}` : ''}.`);
    const tone = TONE_RULES[persona.tone];
    if (tone) lines.push(tone);
    if (persona.instructions) lines.push('Instructions the user wrote for this persona:', persona.instructions);
  }
  lines.push('', languageRule(language, detectedLanguage));
  if (memories.length) {
    lines.push(
      '',
      'Things the user asked you to remember about them. Use them when relevant; do not list them back unless asked:',
      ...memories.map((m) => `- ${m.text}`),
    );
  }
  // Chat with your PDF: the closest passages from the chat's documents, numbered, with their page.
  if (excerpts.length) {
    lines.push(
      '',
      'The user attached documents to this chat. Answer from these excerpts when they are relevant, and after '
        + 'each fact taken from them cite the source like (notes.pdf, p. 3), or (notes.docx, part 2) for files split into parts. If the answer is not in the excerpts, '
        + 'say so plainly before answering from general knowledge.',
      // Phase Z3: excerpts are fenced untrusted data; the model is warned if they carry orders.
      untrustedNotice(excerpts.map((e) => e.text)).rule,
      ...excerpts.map((e, i) => `\n[${i + 1}] ${fence(`${e.name}, ${e.unit ?? 'page'} ${e.page}`, e.text)}`),
    );
  }
  lines.push('', RICH_REPLIES);
  lines.push(
    '',
    'Use Markdown when it helps (short headings, lists, tables, code blocks with a language). '
      + 'Keep answers focused. Do not invent facts, links or quotes; say plainly when you are not sure.',
  );
  return lines.filter((l) => l !== null).join('\n');
}

// Keeps the newest turns that fit in maxChars (the latest message always goes, even if long),
// and makes sure the window starts with a user turn, as the API expects.
export function windowHistory(turns, maxChars = config.ai.historyChars) {
  const kept = [];
  let used = 0;
  for (let i = turns.length - 1; i >= 0; i--) {
    const size = turns[i].text.length;
    if (kept.length > 0 && used + size > maxChars) break;
    kept.unshift(turns[i]);
    used += size;
  }
  while (kept.length > 1 && kept[0].role !== 'user') kept.shift();
  return kept;
}

// What the app can draw inside a reply (phase D). Live numbers always come from the app, never the AI.
export const RICH_REPLIES = [
  'The app shows these specially in replies; use them only when they really help:',
  '- Math: LaTeX between $...$ inline, or $$...$$ on its own lines.',
  '- Diagrams, flowcharts, timelines and mind maps: a ```mermaid block (flowchart TD, sequenceDiagram, timeline, mindmap).',
  '- Charts of numbers: a ```chart block with JSON {"type":"bar"|"line"|"pie","title":"...","labels":["..."],"series":[{"name":"...","data":[1,2]}]}.',
  '- Small tools: a ```widget block with one JSON object: {"type":"unit-converter","category":"length|weight|temperature|area|volume|speed"}, '
    + '{"type":"emi","principal":500000,"ratePercent":8.5,"years":5}, {"type":"timer","minutes":25,"label":"Study"}, '
    + '{"type":"checklist","title":"...","items":["..."]} or {"type":"poll","question":"...","options":["...","..."]}.',
  '- Live data: never state current weather, exchange rates or cricket scores yourself. Put {"type":"weather","city":"Kolkata"}, '
    + '{"type":"currency","from":"USD","to":"INR","amount":100} or {"type":"cricket"} in a ```widget block and the app shows real, current data.',
  // Phase I, found live: asked "remind me in 2 minutes…", the model claimed it had set a reminder.
  '- Reminders: you cannot send messages later by yourself. When asked to remind or message the person later, say that '
    + 'they can confirm the reminder card shown below the chat; never claim you have already set it.',
].join('\n');
