// Phase H: learning tools.
//   From a chat or a document: notes with to-dos, flashcards, a quiz (made by the AI, saved).
//   Spaced repetition for flashcards and vocabulary: a card answered "good" comes back after
//   1, then 3, then 7 days, then counts as learned; "again" brings it back today. A reminder
//   notification is booked for when the next cards are due.
//   Vocabulary builder (the AI fills in meaning, example and a translation), "show me where I
//   went wrong" on a photo of a worked solution, and Pomodoro focus sessions with daily totals.
import { config } from '../config.js';
import { dayIn } from '../dates.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { Deck, DocumentChunk, Message, Quiz, SolutionCheck, StudyNote, StudySession, Upload, VocabWord } from '../models/index.js';
import { loadChat } from './chat.service.js';
import { getDocument } from './document.service.js';
import { imageMedia } from './upload.service.js';
import { firstJson } from './trust.service.js';
import { LANGUAGE_NAMES } from './prompt.service.js';
import { scheduleJob } from './jobs.service.js';
// Registers the 'study-due' reminder job (jobKinds loads this file lazily, so no import cycle).
import './jobKinds.js';

export const INTERVAL_DAYS = [1, 3, 7];
const DAY_MS = 86_400_000;
const SOURCE_CHARS = 30_000;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

// ---------------------------------------------------------------------------------------------
// Source text: a chat's conversation or a document's text.

export async function sourceText(user, { chatId, documentId, text, name }) {
  if (chatId) {
    const chat = await loadChat(user, chatId);
    const msgs = await Message.find({ conversation: chat._id, status: 'complete', content: { $ne: '' } }, { role: 1, content: 1 })
      .sort({ createdAt: 1 }).lean();
    if (!msgs.length) throw new HttpError(400, 'nothing_to_use', 'This chat has no messages yet');
    let text = msgs.map((m) => `${m.role === 'user' ? 'Q' : 'A'}: ${m.content}`).join('\n\n');
    if (text.length > SOURCE_CHARS) text = text.slice(-SOURCE_CHARS);
    return { text, source: { kind: 'chat', chat: chat._id, name: chat.title } };
  }
  if (documentId) {
    const doc = await getDocument(user, documentId);
    if (doc.status !== 'ready') throw new HttpError(409, 'document_not_ready', 'This file is still being read; try again in a moment');
    const chunks = await DocumentChunk.find({ document: doc.id }, { text: 1, page: 1 }).sort({ index: 1 }).lean();
    let text = '';
    for (const c of chunks) { if (text.length > SOURCE_CHARS) break; text += `[p. ${c.page}] ${c.text}\n`; }
    if (!text.trim()) throw new HttpError(400, 'nothing_to_use', 'No text was found in this file');
    return { text: text.slice(0, SOURCE_CHARS), source: { kind: 'document', document: doc.id, name: doc.name } };
  }
  // Phase R: plain text from a workflow (a web page, pasted text, an earlier step).
  if (text?.trim()) return { text: String(text).slice(0, SOURCE_CHARS), source: { kind: 'manual', name: String(name ?? 'Workflow').slice(0, 120) } };
  throw new HttpError(400, 'no_source', 'Pick a chat or a file');
}

async function askJson(user, system, prompt, maxOutputTokens = 4000) {
  const result = await getProvider().streamChat({ user, maxOutputTokens, system, turns: [{ role: 'user', text: prompt }] });
  const raw = firstJson(result.text);
  if (!raw) throw new HttpError(502, 'ai_unreadable', 'The AI gave an answer Lumen could not read. Try again.');
  return raw;
}

const LANG_RULE = 'Write in the same language as the material (Bengali, Hindi or English).';

// ---------------------------------------------------------------------------------------------
// Notes and to-dos

export const serializeNote = (n) => ({
  id: String(n._id), title: n.title, content: n.content, todos: (n.todos ?? []).map((t) => ({ text: t.text, done: t.done })),
  source: { kind: n.source?.kind ?? 'manual', name: n.source?.name ?? '', chatId: n.source?.chat ? String(n.source.chat) : null },
  createdAt: n.createdAt, updatedAt: n.updatedAt,
});

export async function makeNotes(user, from) {
  const { text, source } = await sourceText(user, from);
  const raw = await askJson(user, 'You turn study material into clear revision notes. You reply with one JSON object only.',
    'Make revision notes from the material below. Reply with {"title": "short title", "notes": "Markdown: small headings, '
    + 'bullet points, key terms in **bold**, formulas kept", "todos": ["concrete next actions or tasks mentioned, e.g. '
    + `'Revise chapter 3 by Friday'; [] if none"]}. Keep only what matters for revision. ${LANG_RULE}\n\nMATERIAL:\n${text}`);
  const note = await StudyNote.create({
    owner: user._id, source, title: clip(raw.title, 120) || `Notes: ${source.name}`.slice(0, 120), content: clip(raw.notes, 20_000),
    todos: (Array.isArray(raw.todos) ? raw.todos : []).map((t) => clip(t, 300)).filter(Boolean).slice(0, 30).map((t) => ({ text: t })),
  });
  return serializeNote(note);
}

export async function listNotes(user) {
  return (await StudyNote.find({ owner: user._id }).sort({ updatedAt: -1 }).limit(100).lean()).map(serializeNote);
}

export async function setTodo(user, id, index, done) {
  const note = await StudyNote.findOne({ _id: id, owner: user._id });
  if (!note) throw new HttpError(404, 'note_not_found', 'Those notes do not exist');
  if (!note.todos[index]) throw new HttpError(404, 'todo_not_found', 'That to-do does not exist');
  note.todos[index].done = done;
  await note.save();
  return serializeNote(note);
}

export async function deleteNote(user, id) {
  const r = await StudyNote.deleteOne({ _id: id, owner: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'note_not_found', 'Those notes do not exist');
}

// ---------------------------------------------------------------------------------------------
// Spaced repetition

export function nextReview(item, result, now = new Date()) {
  if (result === 'again') return { box: 0, due: now, lapse: item.box > 0 };
  const box = Math.min(4, (item.box ?? 0) + 1);
  return { box, due: box <= 3 ? new Date(now.getTime() + INTERVAL_DAYS[box - 1] * DAY_MS) : null, lapse: false };
}

// Books (or moves) one reminder for when this person's next cards or words are due.
export async function scheduleReviewReminder(user, now = new Date()) {
  const userId = user._id ?? user;
  const [deck] = await Deck.aggregate([
    { $match: { owner: userId } }, { $unwind: '$cards' }, { $match: { 'cards.due': { $gt: now } } },
    { $group: { _id: null, next: { $min: '$cards.due' } } },
  ]);
  const word = await VocabWord.findOne({ owner: userId, due: { $gt: now } }, { due: 1 }).sort({ due: 1 }).lean();
  const next = [deck?.next, word?.due].filter(Boolean).sort((a, b) => a - b)[0];
  if (!next) return null;
  await scheduleJob('study-due', next, { userId: String(userId) }, { user: userId, uniqueKey: `study-due:${userId}` });
  return next;
}

export async function dueCounts(user, now = new Date()) {
  const [cards] = await Deck.aggregate([
    { $match: { owner: user._id } }, { $unwind: '$cards' }, { $match: { 'cards.due': { $ne: null, $lte: now } } }, { $count: 'n' },
  ]);
  const words = await VocabWord.countDocuments({ owner: user._id, due: { $ne: null, $lte: now } });
  return { cards: cards?.n ?? 0, words };
}

// ---------------------------------------------------------------------------------------------
// Flashcard decks

export function serializeDeck(d, now = new Date(), { withCards = false } = {}) {
  const cards = d.cards ?? [];
  return {
    id: String(d._id), title: d.title,
    source: { kind: d.source?.kind ?? 'manual', name: d.source?.name ?? '' },
    total: cards.length,
    due: cards.filter((c) => c.due && c.due <= now).length,
    learned: cards.filter((c) => c.box === 4).length,
    ...(withCards && { cards: cards.map((c) => ({ id: String(c._id), front: c.front, back: c.back, box: c.box, due: c.due })) }),
    createdAt: d.createdAt,
  };
}

export async function makeDeck(user, from, count = 12) {
  const { text, source } = await sourceText(user, from);
  const raw = await askJson(user, 'You make clear, exam-useful flashcards. You reply with one JSON object only.',
    `Make ${count} flashcards from the material below. Reply with {"title": "short deck title", "cards": [{"front": "a question `
    + 'or term (short)", "back": "the answer (1-3 sentences)"}]}. One idea per card; no yes/no questions; cover the most important '
    + `points. ${LANG_RULE}\n\nMATERIAL:\n${text}`);
  const cards = (Array.isArray(raw.cards) ? raw.cards : [])
    .map((c) => ({ front: clip(c?.front, 500), back: clip(c?.back, 1500) })).filter((c) => c.front && c.back).slice(0, count);
  if (!cards.length) throw new HttpError(502, 'ai_unreadable', 'The AI did not make any cards. Try again.');
  const deck = await Deck.create({ owner: user._id, source, title: clip(raw.title, 120) || `Cards: ${source.name}`.slice(0, 120), cards });
  return serializeDeck(deck, new Date(), { withCards: true });
}

export async function listDecks(user) {
  const now = new Date();
  return (await Deck.find({ owner: user._id }).sort({ updatedAt: -1 }).limit(100).lean()).map((d) => serializeDeck(d, now));
}

export async function getDeck(user, id) {
  const d = await Deck.findOne({ _id: id, owner: user._id }).lean();
  if (!d) throw new HttpError(404, 'deck_not_found', 'That deck does not exist');
  return serializeDeck(d, new Date(), { withCards: true });
}

export async function deleteDeck(user, id) {
  const r = await Deck.deleteOne({ _id: id, owner: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'deck_not_found', 'That deck does not exist');
}

export async function reviewCard(user, deckId, cardId, result, now = new Date()) {
  const deck = await Deck.findOne({ _id: deckId, owner: user._id });
  const card = deck?.cards.id(cardId);
  if (!card) throw new HttpError(404, 'card_not_found', 'That card does not exist');
  const next = nextReview(card, result, now);
  Object.assign(card, { box: next.box, due: next.due, reviews: card.reviews + 1, lastReviewedAt: now });
  if (next.lapse) card.lapses += 1;
  await deck.save();
  await scheduleReviewReminder(user, now);
  return { card: { id: String(card._id), box: card.box, due: card.due }, deck: serializeDeck(deck, now) };
}

// Everything due now: cards from every deck, and vocabulary words.
export async function dueForReview(user, now = new Date(), limit = 50) {
  const decks = await Deck.find({ owner: user._id, 'cards.due': { $lte: now } }, { title: 1, cards: 1 }).lean();
  const cards = decks.flatMap((d) => d.cards.filter((c) => c.due && c.due <= now)
    .map((c) => ({ deckId: String(d._id), deck: d.title, id: String(c._id), front: c.front, back: c.back, box: c.box, due: c.due })))
    .sort((a, b) => a.due - b.due).slice(0, limit);
  const words = (await VocabWord.find({ owner: user._id, due: { $ne: null, $lte: now } }).sort({ due: 1 }).limit(limit).lean()).map(serializeWord);
  return { cards, words };
}

// ---------------------------------------------------------------------------------------------
// Quizzes

const publicQuiz = (q, { reveal = false } = {}) => ({
  id: String(q._id), title: q.title, difficulty: q.difficulty, source: { kind: q.source?.kind, name: q.source?.name ?? '' },
  questions: q.questions.map((x) => ({ q: x.q, options: [...x.options], ...(reveal && { answer: x.answer, explain: x.explain }) })),
  attempts: (q.attempts ?? []).map((a) => ({ score: a.score, at: a.at })),
  best: (q.attempts ?? []).reduce((m, a) => Math.max(m, a.score), -1),
  createdAt: q.createdAt,
});

export async function makeQuiz(user, from, { count = 5, difficulty = 'medium' } = {}) {
  const { text, source } = await sourceText(user, from);
  const raw = await askJson(user, 'You write fair multiple-choice quizzes. You reply with one JSON object only.',
    `Write a ${difficulty} quiz of ${count} multiple-choice questions on the material below. Reply with {"title": "short title", `
    + '"questions": [{"q": "question", "options": ["A", "B", "C", "D"], "answer": 0-3 (index of the correct option), '
    + '"explain": "one or two sentences on why"}]}. Exactly 4 options each, one clearly correct, plausible wrong options, '
    + `answers spread across positions. Only use facts from the material. ${LANG_RULE}\n\nMATERIAL:\n${text}`);
  const questions = (Array.isArray(raw.questions) ? raw.questions : []).map((x) => ({
    q: clip(x?.q, 600), options: (Array.isArray(x?.options) ? x.options : []).map((o) => clip(o, 300)),
    answer: Number(x?.answer), explain: clip(x?.explain, 800),
  })).filter((x) => x.q && x.options.length === 4 && x.options.every(Boolean) && Number.isInteger(x.answer) && x.answer >= 0 && x.answer <= 3).slice(0, count);
  if (!questions.length) throw new HttpError(502, 'ai_unreadable', 'The AI did not write usable questions. Try again.');
  const quiz = await Quiz.create({ owner: user._id, source, difficulty, title: clip(raw.title, 120) || `Quiz: ${source.name}`.slice(0, 120), questions });
  return publicQuiz(quiz);
}

export async function listQuizzes(user) {
  return (await Quiz.find({ owner: user._id }).sort({ createdAt: -1 }).limit(100).lean()).map((q) => publicQuiz(q));
}

export async function getQuiz(user, id) {
  const q = await Quiz.findOne({ _id: id, owner: user._id }).lean();
  if (!q) throw new HttpError(404, 'quiz_not_found', 'That quiz does not exist');
  return publicQuiz(q, { reveal: q.attempts.length > 0 });
}

export async function answerQuiz(user, id, answers) {
  const quiz = await Quiz.findOne({ _id: id, owner: user._id });
  if (!quiz) throw new HttpError(404, 'quiz_not_found', 'That quiz does not exist');
  if (answers.length !== quiz.questions.length) throw new HttpError(400, 'answer_all', `Answer all ${quiz.questions.length} questions`);
  const results = quiz.questions.map((x, i) => ({ correct: answers[i] === x.answer, answer: x.answer, chosen: answers[i], explain: x.explain }));
  const score = results.filter((r) => r.correct).length;
  quiz.attempts.push({ answers, score, at: new Date() });
  await quiz.save();
  return { score, total: quiz.questions.length, results };
}

export async function deleteQuiz(user, id) {
  const r = await Quiz.deleteOne({ _id: id, owner: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'quiz_not_found', 'That quiz does not exist');
}

// ---------------------------------------------------------------------------------------------
// Vocabulary builder

export const serializeWord = (w) => ({
  id: String(w._id), word: w.word, partOfSpeech: w.partOfSpeech, meaning: w.meaning, example: w.example,
  translation: w.translation, context: w.context, box: w.box, due: w.due, createdAt: w.createdAt,
});

export async function addWord(user, { word, context = '' }) {
  const clean = clip(word, 80);
  if (await VocabWord.exists({ owner: user._id, word: clean }).collation({ locale: 'en', strength: 2 })) {
    throw new HttpError(409, 'word_exists', `"${clean}" is already in your vocabulary`);
  }
  const lang = user.settings?.language;
  const own = lang && !['auto', 'en'].includes(lang) && LANGUAGE_NAMES[lang] ? LANGUAGE_NAMES[lang] : 'Bengali';
  const raw = await askJson(user, 'You are a kind dictionary for Indian learners. You reply with one JSON object only.',
    `Explain the word or phrase "${clean}"${context ? ` as used in: "${clip(context, 300)}"` : ''}. Reply with {"word": "the dictionary form", `
    + '"partOfSpeech": "noun/verb/...", "meaning": "a simple meaning in English (one sentence)", "example": "one natural example sentence", '
    + `"translation": "the meaning in ${own}"}. If it is not a real word, reply {"word": null}.`, 800);
  if (!raw.word) throw new HttpError(400, 'not_a_word', `"${clean}" does not look like a word Lumen can explain`);
  try {
    const w = await VocabWord.create({
      owner: user._id, word: clip(raw.word, 80) || clean, partOfSpeech: clip(raw.partOfSpeech, 40), meaning: clip(raw.meaning, 400),
      example: clip(raw.example, 400), translation: clip(raw.translation, 200), context: clip(context, 300),
    });
    await scheduleReviewReminder(user);
    return serializeWord(w);
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'word_exists', `"${raw.word}" is already in your vocabulary`);
    throw err;
  }
}

export async function listWords(user) {
  return (await VocabWord.find({ owner: user._id }).sort({ createdAt: -1 }).limit(500).lean()).map(serializeWord);
}

export async function reviewWord(user, id, result, now = new Date()) {
  const w = await VocabWord.findOne({ _id: id, owner: user._id });
  if (!w) throw new HttpError(404, 'word_not_found', 'That word is not in your vocabulary');
  const next = nextReview(w, result, now);
  Object.assign(w, { box: next.box, due: next.due, reviews: w.reviews + 1 });
  await w.save();
  await scheduleReviewReminder(user, now);
  return serializeWord(w);
}

export async function deleteWord(user, id) {
  const r = await VocabWord.deleteOne({ _id: id, owner: user._id });
  if (!r.deletedCount) throw new HttpError(404, 'word_not_found', 'That word is not in your vocabulary');
}

// ---------------------------------------------------------------------------------------------
// "Show me where I went wrong": a photo of a worked solution, checked step by step. The photo is
// deleted once it has been checked; only the result is kept.

export const serializeCheck = (c) => ({
  id: String(c._id), problem: c.problem, steps: c.steps.map((s) => ({ text: s.text, ok: s.ok, note: s.note })),
  firstMistake: c.firstMistake, correctAnswer: c.correctAnswer, summary: c.summary, tip: c.tip, createdAt: c.createdAt,
});

export async function checkSolution(user, { imageId, question = '' }) {
  const up = await Upload.findOne({ _id: imageId, owner: user._id, conversation: null }, { _id: 1 }).lean();
  if (!up) throw new HttpError(404, 'image_not_found', 'That photo is missing; add it again');
  const media = await imageMedia([{ upload: up._id }]);
  const result = await getProvider().streamChat({
    user,
    maxOutputTokens: 3000,
    system: 'You are a patient teacher who checks students\' handwritten or typed working. You reply with one JSON object only.',
    turns: [{
      role: 'user',
      media,
      text: `${question ? `The problem: ${clip(question, 800)}\n` : ''}Read the student's working in the photo line by line and check each step. `
        + 'Reply with {"problem": "the problem as you read it", "steps": [{"text": "the step as written", "ok": true|false, '
        + '"note": "if wrong: what went wrong and the fix; if right: empty"}], "firstMistake": index of the first wrong step or -1, '
        + '"correctAnswer": "the right final answer", "summary": "one or two kind sentences", "tip": "one tip to avoid this mistake"}. '
        + 'If the photo has no readable working, reply {"steps": []}.',
    }],
  });
  const raw = firstJson(result.text);
  const steps = (Array.isArray(raw?.steps) ? raw.steps : []).map((s) => ({ text: clip(s?.text, 600), ok: s?.ok !== false, note: clip(s?.note, 600) })).filter((s) => s.text).slice(0, 40);
  if (!steps.length) throw new HttpError(422, 'no_working_found', 'Lumen could not read any working in that photo. Try a clearer, closer photo.');
  const first = steps.findIndex((s) => !s.ok);
  const check = await SolutionCheck.create({
    owner: user._id, problem: clip(raw.problem, 1000), steps, firstMistake: first, correctAnswer: clip(raw.correctAnswer, 600),
    summary: clip(raw.summary, 800), tip: clip(raw.tip, 400),
  });
  await Upload.deleteOne({ _id: up._id });
  return serializeCheck(check);
}

export async function listChecks(user) {
  return (await SolutionCheck.find({ owner: user._id }).sort({ createdAt: -1 }).limit(50).lean()).map(serializeCheck);
}

// ---------------------------------------------------------------------------------------------
// Pomodoro focus sessions

export async function logSession(user, { minutes, label = '' }, now = new Date()) {
  const s = await StudySession.create({ owner: user._id, minutes, label: clip(label, 80), day: dayIn(now, config.timeZone) });
  return { id: String(s._id), minutes: s.minutes, label: s.label, day: s.day };
}

export async function focusStats(user, now = new Date()) {
  const days = [];
  for (let i = 6; i >= 0; i--) days.push(dayIn(new Date(now.getTime() - i * DAY_MS), config.timeZone));
  const rows = await StudySession.aggregate([
    { $match: { owner: user._id, day: { $gte: dayIn(new Date(now.getTime() - 60 * DAY_MS), config.timeZone) } } },
    { $group: { _id: '$day', minutes: { $sum: '$minutes' }, sessions: { $sum: 1 } } },
  ]);
  const by = new Map(rows.map((r) => [r._id, r]));
  // Streak: days in a row (ending today, or yesterday if nothing yet today) with a session.
  let streak = 0;
  for (let i = by.has(days[6]) ? 0 : 1; ; i++) {
    if (!by.has(dayIn(new Date(now.getTime() - i * DAY_MS), config.timeZone))) break;
    streak++;
  }
  return {
    today: { minutes: by.get(days[6])?.minutes ?? 0, sessions: by.get(days[6])?.sessions ?? 0 },
    week: days.map((d) => ({ day: d, minutes: by.get(d)?.minutes ?? 0 })),
    streak,
  };
}

// Everything for the Learn page header.
export async function learnSummary(user) {
  const [due, focus] = await Promise.all([dueCounts(user), focusStats(user)]);
  return { due, focus };
}

// Account deletion.
export async function removeLearningData(userId) {
  await Promise.all([StudyNote, Deck, Quiz, VocabWord, SolutionCheck, StudySession].map((M) => M.deleteMany({ owner: userId })));
}
