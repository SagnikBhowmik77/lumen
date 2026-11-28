// Phase V: games in group rooms, and the daily challenge.
//   Quiz battle: the AI writes the questions; answers stay on the server until each question closes
//     (everyone answered, or the timer ran out). Right answers score 100 plus up to 50 for speed.
//   Riddles: the AI writes riddles; guesses are checked here (small typos forgiven), 3 tries each.
//   Word chain: each word must start with the last letter of the one before, must not repeat, and
//     must be in the free English dictionary (dictionaryapi.dev); Lumen can take a turn.
//   Antakshari: each song line must start with the last consonant of the previous line (Roman,
//     Devanagari or Bengali script, fixed when the game starts); Lumen can sing a line.
//   20 Questions: Lumen picks a secret; players ask yes/no questions (each one asks the AI).
//   Dungeon Master: everyone says what they do; the AI narrates what happens next.
//   Guess who said it: real messages from this room only (never anonymous ones, never other
//     chats); guess who wrote each one. No AI.
//   Daily challenge: one multiple-choice puzzle a day for everyone (en / bn / hi), kept only if a
//     second, independent solve agrees with its answer; today's and this week's leaderboards.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { getProvider } from '../ai/provider.js';
import { DailyAnswer, DailyChallenge, Game, Message, User } from '../models/index.js';
import { loadChat } from './chat.service.js';
import { firstJson } from './trust.service.js';
import { reserveMessage, recordReply, releaseMessage } from './usage.service.js';
import { postAssistantMessage } from './roomTools.service.js';

const DAY_MS = 86_400_000;
const LANG = { en: 'English', bn: 'Bengali (বাংলা)', hi: 'Hindi (हिन्दी)' };
export const GAMES = {
  quiz: { label: '⚡ Quiz battle', ai: true },
  riddles: { label: '🧩 Riddles', ai: true },
  wordchain: { label: '🔗 Word chain', ai: false },
  antakshari: { label: '🎵 Antakshari', ai: false },
  twenty: { label: '❓ 20 Questions', ai: true },
  dungeon: { label: '🐉 Dungeon Master', ai: true },
  whosaid: { label: '🕵️ Guess who said it', ai: false },
};
const clip = (t, n) => { const s = String(t ?? '').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
export const todayIST = (at = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone }).format(at);
const shiftDay = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// Test seams: the dictionary's fetch, and the clock (for timers).
let fetcher = (...a) => fetch(...a);
export function __setGamesFetch(fn) { fetcher = fn ?? ((...a) => fetch(...a)); }
let clock = () => Date.now();
export function __setGamesClock(fn) { clock = fn ?? (() => Date.now()); }

// One AI request. Counted as one of the person's daily messages unless charge is false (the daily
// challenge is made once for everyone, so nobody pays for it).
async function ask(user, { system, text, fast = true, maxOutputTokens = 3000, charge = true }) {
  if (!charge) return (await getProvider().streamChat({ user, fast, maxOutputTokens, system, turns: [{ role: 'user', text }] })).text;
  const { day } = await reserveMessage(user);
  try {
    const r = await getProvider().streamChat({ user, fast, maxOutputTokens, system, turns: [{ role: 'user', text }] });
    await recordReply(user, day, r.usage ?? {});
    return r.text;
  } catch (err) {
    await releaseMessage(user, day, { failed: true });
    throw err;
  }
}

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------------------------------------------------------------------------------------------
// Rooms, players, scores

async function roomOf(user, chatId) {
  const chat = await loadChat(user, chatId);
  if (!chat.room?.enabled) throw new HttpError(400, 'not_a_room', 'Games are played in group rooms. Invite someone first.');
  return chat;
}

async function peopleOf(chat) {
  const ids = [...new Set([chat.owner?._id ?? chat.owner, ...(chat.room?.members ?? []).map((m) => m.user?._id ?? m.user)].map(String))];
  const users = await User.find({ _id: { $in: ids } }, { name: 1 }).lean();
  const names = new Map(users.map((u) => [String(u._id), u.name]));
  return ids.filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id) }));
}

function award(g, userId, name, points) {
  if (!points) return;
  const s = g.scores.find((x) => String(x.user) === String(userId));
  if (s) s.points += points;
  else g.scores.push({ user: userId, name, points });
}
function addLog(g, entry) {
  g.log.push({ at: new Date(clock()), user: null, ok: true, note: '', ...entry });
  if (g.log.length > 150) g.log = g.log.slice(-150);
}
function finish(g) {
  g.status = 'ended';
  g.endedAt = new Date(clock());
  g.state.deadline = null;
  g._ended = true;
}
const gameNotFound = () => new HttpError(404, 'game_not_found', 'That game does not exist');
const gameOver = () => new HttpError(409, 'game_over', 'This game has finished');

// What everyone in the room sees (secrets only once revealed).
export function view(g) {
  const s = g.state ?? {};
  const active = g.status === 'active';
  const base = {
    id: String(g._id), chatId: String(g.chat), kind: g.kind, label: GAMES[g.kind].label, status: g.status, language: g.language, topic: g.topic,
    host: String(g.host), createdAt: g.createdAt, endedAt: g.endedAt, version: g.version,
    scores: [...g.scores].sort((a, b) => b.points - a.points).map((x) => ({ id: String(x.user), name: x.name, points: x.points })),
    log: g.log.slice(-40).map((l) => ({ at: l.at, name: l.name, text: l.text, ok: l.ok, note: l.note })),
  };
  switch (g.kind) {
    case 'quiz': {
      const q = active ? s.questions[s.current] : null;
      return { ...base, total: s.questions.length, current: s.current, seconds: s.seconds, deadline: s.deadline, question: q ? { q: q.q, options: q.options } : null, answered: Object.keys(s.answers ?? {}), last: s.last ?? null };
    }
    case 'riddles': {
      const r = active ? s.items[s.current] : null;
      return { ...base, total: s.items.length, current: s.current, riddle: r?.riddle ?? null, hint: r && s.hintShown ? r.hint : null, last: s.last ?? null };
    }
    case 'wordchain': return { ...base, words: s.words.slice(-40), letter: s.letter, count: s.words.length };
    case 'antakshari': return { ...base, lines: s.lines.slice(-40), letter: s.letter, script: s.script, count: s.lines.length };
    case 'twenty': return { ...base, category: s.category, asked: s.asked, count: s.asked.length, max: 20, secret: active ? null : s.secret, solvedBy: s.solvedBy ?? null };
    case 'dungeon': return { ...base, title: s.title, scenes: s.scenes.slice(-12), pending: s.pending.map((p) => ({ id: p.user, name: p.name, text: p.text })) };
    case 'whosaid': {
      const r = active ? s.rounds[s.current] : null;
      return { ...base, total: s.rounds.length, current: s.current, seconds: s.seconds, deadline: s.deadline, text: r?.text ?? null, options: s.options, answered: Object.keys(s.guesses ?? {}), last: s.last ?? null };
    }
    default: return base;
  }
}

// ---------------------------------------------------------------------------------------------
// Saving moves: many people play at once, so every change is checked against the version it was
// made from and retried on a clash. `fn` changes the plain game object (no waiting inside).

const timers = new Map();
export function __clearGameTimers() { for (const t of timers.values()) clearTimeout(t); timers.clear(); }

function schedule(g) {
  const id = String(g._id);
  clearTimeout(timers.get(id));
  timers.delete(id);
  if (g.status !== 'active' || !g.state?.deadline) return;
  const t = setTimeout(() => { timers.delete(id); tick(id).catch(() => {}); }, Math.max(0, g.state.deadline - clock()) + 300);
  t.unref?.();
  timers.set(id, t);
}

async function announce(g) {
  const top = view(g).scores.slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const board = top.length ? top.map((x, i) => `${medals[i]} ${x.name} ${x.points}`).join(' · ') : 'no points scored';
  const extra = g.kind === 'twenty' ? `\n\nThe secret was **${g.state.secret}**${g.state.solvedBy ? ` (guessed by ${g.state.solvedBy})` : ''}.` : '';
  await postAssistantMessage(g.chat, `🏁 **${GAMES[g.kind].label}${g.topic ? `: ${g.topic}` : ''}** — ${board}${extra}`, 'game');
}

async function changed(g) {
  schedule(g);
  const { publishGame } = await import('../realtime.js');
  publishGame(String(g.chat), view(g));
  if (g._ended) await announce(g).catch(() => {});
}

async function mutate(gameId, fn) {
  for (let i = 0; i < 6; i++) {
    const g = await Game.findById(gameId).lean();
    if (!g) throw gameNotFound();
    const result = fn(g);
    if (result === false) return { g, result: null };
    const res = await Game.updateOne({ _id: g._id, version: g.version }, {
      $set: { state: g.state, scores: g.scores, log: g.log, status: g.status, endedAt: g.endedAt }, $inc: { version: 1 },
    });
    if (res.modifiedCount) {
      g.version += 1;
      await changed(g);
      return { g, result };
    }
  }
  throw new HttpError(409, 'busy', 'Lots of moves at once. Try again.');
}

// A timer ran out (or someone looked after it did): close the round.
export async function tick(gameId) {
  return mutate(gameId, (g) => {
    if (g.status !== 'active' || !g.state.deadline || g.state.deadline > clock()) return false;
    if (g.kind === 'quiz') closeQuiz(g); else if (g.kind === 'whosaid') closeWho(g);
    return true;
  });
}

async function gameIn(user, chatId, gameId) {
  const chat = await roomOf(user, chatId);
  const g = await Game.findOne({ _id: gameId, chat: chat._id }, { _id: 1, status: 1, state: 1 }).lean();
  if (!g) throw gameNotFound();
  if (g.state?.deadline && g.state.deadline <= clock() && g.status === 'active') await tick(g._id);
  return { chat, status: g.status };
}

// ---------------------------------------------------------------------------------------------
// Starting a game

const parsedList = (raw, key) => (Array.isArray(raw?.[key]) ? raw[key] : []);

async function makeQuiz(user, { topic, language, rounds }) {
  const raw = firstJson(await ask(user, {
    maxOutputTokens: 6000,
    system: 'You write fair, accurate multiple-choice quiz questions. Reply with one JSON object only.',
    text: `Write ${rounds} multiple-choice quiz questions about ${topic || 'general knowledge (India and the world)'} for a group of friends, in ${LANG[language]}. Mix easy and medium. Each has exactly one correct option and three wrong but believable ones; no "all of the above"; only well-established facts (nothing recent you are unsure of).
{"questions": [{"q": "the question", "options": ["", "", "", ""], "answer": index 0-3 of the correct option, "explain": "one short line why"}]}`,
  }));
  const questions = parsedList(raw, 'questions').map((q) => {
    const options = (Array.isArray(q?.options) ? q.options : []).map((o) => clip(o, 120));
    const answer = Number(q?.answer);
    if (!clip(q?.q, 300) || options.length !== 4 || options.some((o) => !o) || new Set(options).size !== 4 || !Number.isInteger(answer) || answer < 0 || answer > 3) return null;
    const order = shuffle([0, 1, 2, 3]); // the AI likes putting the answer first
    return { q: clip(q.q, 300), options: order.map((i) => options[i]), answer: order.indexOf(answer), explain: clip(q.explain, 240) };
  }).filter(Boolean).slice(0, rounds);
  if (questions.length < 3) throw new HttpError(502, 'ai_unreadable', 'The AI did not write usable questions. Try again or pick another topic.');
  return questions;
}

async function makeRiddles(user, { topic, language, rounds }) {
  const raw = firstJson(await ask(user, {
    maxOutputTokens: 4000,
    system: 'You write clever, fair riddles with one clear answer. Reply with one JSON object only.',
    text: `Write ${rounds} riddles${topic ? ` about ${topic}` : ''} for a group of friends, in ${LANG[language]}. Each must have one clear short answer (one or two words), and be fair to work out.
{"riddles": [{"riddle": "the riddle", "answer": "the answer", "accept": ["other ways to write the same answer"], "hint": "a small hint that does not give it away"}]}`,
  }));
  const items = parsedList(raw, 'riddles').map((r) => ({
    riddle: clip(r?.riddle, 400), answer: clip(r?.answer, 60), accept: (Array.isArray(r?.accept) ? r.accept : []).map((a) => clip(a, 60)).filter(Boolean).slice(0, 6), hint: clip(r?.hint, 200),
  })).filter((r) => r.riddle && r.answer).slice(0, rounds);
  if (items.length < 2) throw new HttpError(502, 'ai_unreadable', 'The AI did not write usable riddles. Try again.');
  return items;
}

const TWENTY_CATEGORIES = ['an animal', 'an everyday object', 'a food or dish from India', 'a famous place in India', 'a sport or game', 'a fruit or vegetable'];
async function makeSecret(user, { topic }) {
  const category = topic || TWENTY_CATEGORIES[crypto.randomInt(TWENTY_CATEGORIES.length)];
  const raw = firstJson(await ask(user, {
    maxOutputTokens: 600,
    system: 'You are the host of a game of 20 Questions. Reply with one JSON object only.',
    text: `Think of one well-known thing in this category: ${clip(category, 80)}. Pick something people in India would know, not too obscure, not too obvious. Random seed: ${crypto.randomInt(1e6)}.
{"secret": "the thing, in English, a few words"}`,
  }));
  const secret = clip(raw?.secret, 60);
  if (!secret) throw new HttpError(502, 'ai_unreadable', 'Lumen could not pick a secret. Try again.');
  return { secret, category: clip(category, 80) };
}

const DUNGEON_SYSTEM = 'You are the Dungeon Master of a light-hearted group adventure, safe for all ages. Reply with one JSON object only.';
async function makeOpening(user, { topic, language }) {
  const raw = firstJson(await ask(user, {
    maxOutputTokens: 2000,
    system: DUNGEON_SYSTEM,
    text: `Start a group adventure in ${LANG[language]}. Setting: ${topic || 'a stormy monsoon night in an old haveli outside Kolkata'}. Write the opening scene in 80-130 words, ending on a moment where the players must act, then 3 short choices.
{"title": "a short title", "scene": "the opening", "choices": ["", "", ""]}`,
  }));
  if (!clip(raw?.scene, 1500)) throw new HttpError(502, 'ai_unreadable', 'The Dungeon Master lost the script. Try again.');
  return { title: clip(raw.title, 100) || 'An adventure', scene: { text: clip(raw.scene, 1500), choices: (Array.isArray(raw.choices) ? raw.choices : []).map((c) => clip(c, 120)).filter(Boolean).slice(0, 3), actions: [] } };
}

async function pickMessages(chat, people, rounds) {
  const ids = people.map((p) => p.id);
  const msgs = await Message.find({ conversation: chat._id, role: 'user', author: { $in: ids }, anonymous: { $ne: true } }, { content: 1, author: 1 })
    .sort({ createdAt: -1 }).limit(500).lean();
  const usable = msgs.filter((m) => {
    const t = String(m.content ?? '').trim();
    return t.length >= 15 && t.length <= 280 && !t.includes('```') && !t.startsWith('/');
  });
  if (new Set(usable.map((m) => String(m.author))).size < 2 || usable.length < 3) {
    throw new HttpError(422, 'not_enough_messages', 'Guess who said it needs a few real messages from at least two people in this room. Chat a bit first!');
  }
  const names = new Map(people.map((p) => [p.id, p.name]));
  return shuffle(usable).slice(0, rounds).map((m) => ({ text: m.content.trim(), author: String(m.author), authorName: names.get(String(m.author)) }));
}

const SCRIPT = { en: 'latin', hi: 'devanagari', bn: 'bengali' };
const WORD_STARTS = ['monsoon', 'lantern', 'river', 'tiger', 'garden', 'kite', 'mango', 'planet', 'violin', 'harbour'];

export async function startGame(user, chatId, { kind, topic = '', language = 'en', rounds, seconds }) {
  const chat = await roomOf(user, chatId);
  if (await Game.exists({ chat: chat._id, status: 'active' })) throw new HttpError(409, 'game_running', 'A game is already on in this room. Finish it first.');
  const people = await peopleOf(chat);
  topic = clip(topic, 120);
  let state;
  switch (kind) {
    case 'quiz': {
      const n = rounds ?? 8;
      const secs = seconds ?? 20;
      state = { questions: await makeQuiz(user, { topic, language, rounds: n }), current: 0, seconds: secs, answers: {}, last: null, startedAt: clock(), deadline: null };
      break;
    }
    case 'riddles': state = { items: await makeRiddles(user, { topic, language, rounds: rounds ?? 5 }), current: 0, hintShown: false, tries: {}, last: null }; break;
    case 'wordchain': {
      const first = WORD_STARTS[crypto.randomInt(WORD_STARTS.length)];
      state = { words: [{ word: first, by: 'lumen', name: 'Lumen' }], letter: first.at(-1), lastBy: 'lumen' };
      break;
    }
    case 'antakshari': state = { lines: [], letter: null, lastBy: null, script: SCRIPT[language] }; break;
    case 'twenty': state = { ...(await makeSecret(user, { topic })), asked: [], solvedBy: null }; break;
    case 'dungeon': { const o = await makeOpening(user, { topic, language }); state = { title: o.title, scenes: [o.scene], pending: [] }; break; }
    case 'whosaid': state = { rounds: await pickMessages(chat, people, rounds ?? 5), current: 0, seconds: seconds ?? 30, guesses: {}, last: null, options: people.map((p) => ({ id: p.id, name: p.name })), startedAt: clock(), deadline: null }; break;
    default: throw new HttpError(400, 'unknown_game', 'Pick one of the games');
  }
  if (state.deadline === null) { state.startedAt = clock(); state.deadline = clock() + state.seconds * 1000; }
  let g;
  try {
    g = await Game.create({ chat: chat._id, kind, host: user._id, language, topic, state, log: [{ at: new Date(clock()), name: user.name, text: `started ${GAMES[kind].label}`, ok: true, note: '' }] });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'game_running', 'A game is already on in this room. Finish it first.');
    throw err;
  }
  const plain = g.toObject();
  await changed(plain);
  await postAssistantMessage(chat._id, `🎮 ${user.name} started **${GAMES[kind].label}**${topic ? ` (${topic})` : ''}. Open 🎮 Games below the chat to play!`, 'game').catch(() => {});
  return view(plain);
}

// ---------------------------------------------------------------------------------------------
// Quiz battle

function closeQuiz(g) {
  const s = g.state;
  const q = s.questions[s.current];
  const results = Object.entries(s.answers).map(([id, a]) => {
    const correct = a.choice === q.answer;
    const points = correct ? 100 + Math.round(50 * Math.max(0, 1 - a.ms / (s.seconds * 1000))) : 0;
    award(g, id, a.name, points);
    return { id, name: a.name, choice: a.choice, correct, points };
  }).sort((a, b) => b.points - a.points);
  s.last = { index: s.current, q: q.q, options: q.options, answer: q.answer, explain: q.explain, results };
  addLog(g, { text: `Q${s.current + 1}: ${results.filter((r) => r.correct).map((r) => r.name).join(', ') || 'nobody'} got it` });
  s.current += 1;
  s.answers = {};
  if (s.current >= s.questions.length) finish(g);
  else { s.startedAt = clock(); s.deadline = clock() + s.seconds * 1000; }
}

async function quizAnswer(user, people, gameId, choice) {
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const s = g.state;
    const uid = String(user._id);
    if (s.deadline <= clock()) { closeQuiz(g); return { ok: false, note: "Time's up for that question." }; }
    if (s.answers[uid]) throw new HttpError(409, 'already_answered', 'You already answered this one');
    s.answers[uid] = { choice, ms: clock() - s.startedAt, name: user.name };
    if (people.every((p) => s.answers[p.id])) closeQuiz(g);
    return { ok: true, note: 'Answer locked in.' };
  });
}

// ---------------------------------------------------------------------------------------------
// Riddles

const norm = (t) => String(t ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').replace(/^(a|an|the) /, '').trim();
// Edit distance where swapping two neighbouring letters ("candel") also counts as one slip.
function lev(a, b) {
  const x = [...a]; const y = [...b];
  const d = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 0; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[x.length][y.length];
}
export function riddleMatches(guess, item) {
  const g = norm(guess);
  if (!g) return false;
  return [item.answer, ...(item.accept ?? [])].map(norm).filter(Boolean).some((a) => (
    g === a || ([...a].length >= 5 && lev(g, a) <= 1) || ([...a].length >= 3 && ` ${g} `.includes(` ${a} `))
  ));
}

function nextRiddle(g, by) {
  const s = g.state;
  const r = s.items[s.current];
  s.last = { riddle: r.riddle, answer: r.answer, by };
  s.current += 1;
  s.hintShown = false;
  s.tries = {};
  if (s.current >= s.items.length) finish(g);
}

async function riddleGuess(user, gameId, text) {
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const s = g.state;
    const uid = String(user._id);
    if ((s.tries[uid] ?? 0) >= 3) throw new HttpError(429, 'no_tries_left', 'You have used your 3 guesses on this riddle');
    s.tries[uid] = (s.tries[uid] ?? 0) + 1;
    if (riddleMatches(text, s.items[s.current])) {
      award(g, uid, user.name, s.hintShown ? 50 : 100);
      addLog(g, { user: user._id, name: user.name, text: clip(text, 60), note: 'solved it!' });
      nextRiddle(g, user.name);
      return { ok: true, note: 'Correct!' };
    }
    addLog(g, { user: user._id, name: user.name, text: clip(text, 60), ok: false, note: 'not it' });
    return { ok: false, note: `Not quite. ${3 - s.tries[uid]} guess(es) left on this one.` };
  });
}

// ---------------------------------------------------------------------------------------------
// Word chain (dictionaryapi.dev: free, no key)

async function inDictionary(word) {
  try {
    const r = await fetcher(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, { signal: AbortSignal.timeout(6000) });
    if (r.status === 200) return true;
    if (r.status === 404) return false;
    return null;
  } catch { return null; }
}

function chainRule(s, word, by, people) {
  if (!word.startsWith(s.letter)) return `It has to start with “${s.letter.toUpperCase()}”.`;
  if (s.words.some((w) => w.word === word)) return `“${word}” was already used.`;
  if (by !== 'lumen' && people.length > 1 && s.lastBy === by) return 'Let someone else go next.';
  return null;
}

async function chainWord(user, people, gameId, text, { lumen = false } = {}) {
  const word = String(text).trim().toLowerCase();
  if (!/^[a-z]{2,30}$/.test(word)) throw new HttpError(400, 'one_word', 'One English word, letters only');
  const by = lumen ? 'lumen' : String(user._id);
  const snap = await Game.findById(gameId).lean();
  if (!snap || snap.status !== 'active') throw gameOver();
  const early = chainRule(snap.state, word, by, people);
  if (early) return { g: snap, result: { ok: false, note: early } };
  const known = await inDictionary(word);
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const s = g.state;
    const name = lumen ? 'Lumen' : user.name;
    const broken = chainRule(s, word, by, people);
    if (broken) return { ok: false, note: broken };
    if (known === false) {
      addLog(g, { user: lumen ? null : user._id, name, text: word, ok: false, note: 'not in the dictionary' });
      return { ok: false, note: `“${word}” is not in the dictionary.` };
    }
    s.words.push({ word, by, name, checked: known === true });
    s.letter = word.at(-1);
    s.lastBy = by;
    if (!lumen) award(g, by, name, 1 + (word.length >= 7 ? 1 : 0));
    addLog(g, { user: lumen ? null : user._id, name, text: word, note: known === null ? 'dictionary not reachable: not checked' : '' });
    if (s.words.length >= 150) finish(g);
    return { ok: true, note: known === null ? 'Accepted (the dictionary could not be reached to check it).' : 'Nice!' };
  });
}

// ---------------------------------------------------------------------------------------------
// Antakshari: the last consonant of a line is the first letter of the next one.

const DEV_CONS = /[क-ह]/u;
const DEV_LETTER = /[अ-औक-ह]/u;
const BEN_CONS = /[ক-হৎ]/u;
const BEN_LETTER = /[অ-ঔক-হ]/u;
export function endLetter(text, script) {
  const t = String(text).normalize('NFC').trim();
  if (script === 'latin') {
    const words = t.toLowerCase().match(/[a-z]+/g);
    if (!words) return null;
    const w = words.at(-1);
    return (w.replace(/[aeiou]+$/, '') || w).at(-1);
  }
  const re = script === 'devanagari' ? DEV_CONS : BEN_CONS;
  for (const ch of [...t].reverse()) if (re.test(ch)) return ch;
  return null;
}
export function startLetter(text, script) {
  const t = String(text).normalize('NFC').trim();
  const first = t.match(/\p{L}/u)?.[0];
  if (!first) return null;
  if (script === 'latin') return /[a-z]/i.test(first) ? first.toLowerCase() : null;
  return (script === 'devanagari' ? DEV_LETTER : BEN_LETTER).test(first) ? first : null;
}
const SCRIPT_NAME = { latin: 'Roman letters (e.g. “Tujhe dekha to”)', devanagari: 'Devanagari (हिन्दी)', bengali: 'Bengali script (বাংলা)' };

function antakshariRule(s, line, by, people) {
  const start = startLetter(line, s.script);
  if (!start) return `Write the line in ${SCRIPT_NAME[s.script]}.`;
  if (!endLetter(line, s.script)) return 'That line has no letter to pass on.';
  if (s.letter && start !== s.letter) return `It has to start with “${s.letter}”.`;
  if (s.lines.some((l) => norm(l.text) === norm(line))) return 'That line was already sung.';
  if (by !== 'lumen' && people.length > 1 && s.lastBy === by) return 'Let someone else sing next.';
  return null;
}

async function antakshariLine(user, people, gameId, text, { lumen = false } = {}) {
  const line = clip(text, 150);
  if (line.length < 3) throw new HttpError(400, 'too_short', 'Sing a whole line');
  const by = lumen ? 'lumen' : String(user._id);
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const s = g.state;
    const broken = antakshariRule(s, line, by, people);
    if (broken) return { ok: false, note: broken };
    const name = lumen ? 'Lumen' : user.name;
    s.lines.push({ text: line, by, name });
    s.letter = endLetter(line, s.script);
    s.lastBy = by;
    if (!lumen) award(g, by, name, 1);
    addLog(g, { user: lumen ? null : user._id, name, text: line, note: `next: ${s.letter}` });
    if (s.lines.length >= 150) finish(g);
    return { ok: true, note: `Next line starts with “${s.letter}”.` };
  });
}

// Lumen takes a turn (word chain or Antakshari): one AI request, checked by the same rules.
async function lumenTurn(user, people, gameId) {
  const g = await Game.findById(gameId).lean();
  if (!g || g.status !== 'active') throw gameOver();
  const s = g.state;
  if (g.kind === 'wordchain') {
    const text = await ask(user, {
      maxOutputTokens: 200, system: 'You play word chain. Reply with one word only.',
      text: `Give one common English dictionary word (lowercase, not a name) that starts with "${s.letter}" and is not one of: ${s.words.slice(-100).map((w) => w.word).join(', ')}.`,
    });
    const word = String(text).toLowerCase().match(/[a-z]{2,30}/)?.[0];
    if (!word) throw new HttpError(422, 'lumen_stuck', 'Lumen could not think of a word. Your turn!');
    const out = await chainWord(user, people, gameId, word, { lumen: true });
    if (!out.result?.ok) throw new HttpError(422, 'lumen_stuck', `Lumen tried “${word}” but it did not count (${out.result?.note}). Your turn!`);
    return out;
  }
  if (g.kind === 'antakshari') {
    const want = s.letter ? `that starts with "${s.letter}"` : 'of your choice';
    const text = await ask(user, {
      maxOutputTokens: 300, system: 'You play Antakshari. Reply with the song line only.',
      text: `Give the first line of a real, well-known Indian song (film, folk or Rabindrasangeet) ${want}, written in ${SCRIPT_NAME[s.script]}. Not one of: ${s.lines.slice(-30).map((l) => l.text).join(' | ') || 'none yet'}. Only the line, nothing else.`,
    });
    const line = String(text).split('\n').map((x) => x.replace(/^["'“”*\s-]+|["'“”*\s]+$/g, '')).find(Boolean) ?? '';
    const out = await antakshariLine(user, people, gameId, line, { lumen: true });
    if (!out.result?.ok) throw new HttpError(422, 'lumen_stuck', `Lumen's line did not fit (${out.result?.note}). Your turn!`);
    return out;
  }
  throw new HttpError(400, 'not_this_game', 'Lumen takes turns only in word chain and Antakshari');
}

// ---------------------------------------------------------------------------------------------
// 20 Questions

const ANSWER_WORDS = {
  en: { yes: 'Yes', no: 'No', sometimes: 'Sometimes', unknown: 'Not sure' },
  bn: { yes: 'হ্যাঁ', no: 'না', sometimes: 'কখনো কখনো', unknown: 'নিশ্চিত নই' },
  hi: { yes: 'हाँ', no: 'नहीं', sometimes: 'कभी-कभी', unknown: 'पक्का नहीं' },
};

async function twentyAsk(user, gameId, text) {
  const question = clip(text, 200);
  if (question.length < 3) throw new HttpError(400, 'too_short', 'Ask a yes / no question');
  const snap = await Game.findById(gameId).lean();
  if (!snap || snap.status !== 'active') throw gameOver();
  const s = snap.state;
  const raw = firstJson(await ask(user, {
    maxOutputTokens: 400,
    system: 'You host 20 Questions. You know the secret and answer honestly and consistently. Reply with one JSON object only.',
    text: `The secret is: "${s.secret}" (category: ${s.category}).
Earlier questions and your answers:
${s.asked.map((a) => `- ${a.q} → ${a.key}`).join('\n') || '(none)'}
New question: "${question}"
Reply {"answer": "yes" | "no" | "sometimes" | "unknown", "guessed": true only if the question names the secret itself or an exact synonym, else false}.`,
  }));
  const key = ['yes', 'no', 'sometimes', 'unknown'].includes(raw?.answer) ? raw.answer : 'unknown';
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const st = g.state;
    st.asked.push({ q: question, key, a: ANSWER_WORDS[g.language][key], by: user.name });
    addLog(g, { user: user._id, name: user.name, text: question, note: ANSWER_WORDS[g.language][key] });
    if (raw?.guessed === true) {
      st.solvedBy = user.name;
      award(g, user._id, user.name, (21 - st.asked.length) * 10);
      finish(g);
      return { ok: true, note: `🎉 Yes! It was ${st.secret}.` };
    }
    if (st.asked.length >= 20) { finish(g); return { ok: true, note: `That was the 20th question. It was ${st.secret}.` }; }
    return { ok: true, note: ANSWER_WORDS[g.language][key] };
  });
}

// ---------------------------------------------------------------------------------------------
// Dungeon Master

async function dungeonAction(user, gameId, text) {
  const action = clip(text, 200);
  if (action.length < 2) throw new HttpError(400, 'too_short', 'Say what you do');
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const s = g.state;
    s.pending = s.pending.filter((p) => p.user !== String(user._id)).concat({ user: String(user._id), name: user.name, text: action });
    return { ok: true, note: 'Noted. Press “What happens next?” when everyone is ready.' };
  });
}

async function dungeonContinue(user, gameId) {
  const snap = await Game.findById(gameId).lean();
  if (!snap || snap.status !== 'active') throw gameOver();
  const s = snap.state;
  const used = s.pending;
  const last = s.scenes.at(-1);
  const closing = s.scenes.length >= 23;
  const raw = firstJson(await ask(user, {
    maxOutputTokens: 2000,
    system: DUNGEON_SYSTEM,
    text: `Continue the adventure "${s.title}" in ${LANG[snap.language]}.
Story so far (latest last):
${s.scenes.slice(-4).map((sc) => sc.text).join('\n---\n')}
${used.length ? `The players now do:\n${used.map((p) => `- ${p.name}: ${p.text}`).join('\n')}` : `Nobody acted, so pick the most interesting of these choices: ${last.choices.join(' / ')}`}
Write what happens next in 80-150 words, showing the result of each player's action by name. Keep it safe for all ages and fun.${closing ? ' Bring the story to a satisfying end now: "ending": true and no choices.' : ' End with 3 short choices.'}
{"scene": "what happens", "choices": ["", "", ""], "ending": false}`,
  }));
  const scene = clip(raw?.scene, 1500);
  if (!scene) throw new HttpError(502, 'ai_unreadable', 'The Dungeon Master lost the thread. Try again.');
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const st = g.state;
    const usedKeys = new Set(used.map((p) => `${p.user}:${p.text}`));
    st.pending = st.pending.filter((p) => !usedKeys.has(`${p.user}:${p.text}`));
    st.scenes.push({ text: scene, choices: raw.ending || closing ? [] : (Array.isArray(raw.choices) ? raw.choices : []).map((c) => clip(c, 120)).filter(Boolean).slice(0, 3), actions: used.map((p) => ({ name: p.name, text: p.text })) });
    for (const p of used) award(g, p.user, p.name, 5);
    addLog(g, { user: user._id, name: user.name, text: 'moved the story on' });
    if (raw.ending || closing || st.scenes.length >= 25) finish(g);
    return { ok: true, note: '' };
  });
}

// ---------------------------------------------------------------------------------------------
// Guess who said it

function closeWho(g) {
  const s = g.state;
  const r = s.rounds[s.current];
  const results = Object.entries(s.guesses).map(([id, x]) => {
    const correct = x.authorId === r.author;
    if (correct) award(g, id, x.name, 100);
    return { id, name: x.name, guess: s.options.find((o) => o.id === x.authorId)?.name ?? '?', correct };
  });
  s.last = { text: r.text, author: r.authorName, results };
  addLog(g, { text: `It was ${r.authorName}. ${results.filter((x) => x.correct).map((x) => x.name).join(', ') || 'Nobody'} got it.` });
  s.current += 1;
  s.guesses = {};
  if (s.current >= s.rounds.length) finish(g);
  else { s.startedAt = clock(); s.deadline = clock() + s.seconds * 1000; }
}

async function whoGuess(user, people, gameId, authorId) {
  return mutate(gameId, (g) => {
    if (g.status !== 'active') throw gameOver();
    const s = g.state;
    const uid = String(user._id);
    if (s.deadline <= clock()) { closeWho(g); return { ok: false, note: "Time's up for that one." }; }
    const r = s.rounds[s.current];
    if (r.author === uid) throw new HttpError(400, 'own_message', 'That one is yours: sit this round out!');
    if (s.guesses[uid]) throw new HttpError(409, 'already_answered', 'You already guessed this one');
    if (!s.options.some((o) => o.id === authorId)) throw new HttpError(400, 'not_a_player', 'Pick someone from the room');
    s.guesses[uid] = { authorId, name: user.name };
    if (people.filter((p) => p.id !== r.author).every((p) => s.guesses[p.id])) closeWho(g);
    return { ok: true, note: 'Guess locked in.' };
  });
}

// ---------------------------------------------------------------------------------------------
// The routes' entry points

export async function currentGame(user, chatId) {
  const chat = await roomOf(user, chatId);
  let g = await Game.findOne({ chat: chat._id, status: 'active' }).lean();
  if (g?.state?.deadline && g.state.deadline <= clock()) g = (await tick(g._id)).g;
  return g ? view(g) : null;
}

export async function move(user, chatId, gameId, body) {
  const { chat, status } = await gameIn(user, chatId, gameId);
  if (status !== 'active') throw gameOver();
  const people = await peopleOf(chat);
  const kind = (await Game.findById(gameId, { kind: 1 }).lean()).kind;
  const need = (field, msg) => { if (body[field] === undefined || body[field] === null || body[field] === '') throw new HttpError(400, 'missing_move', msg); return body[field]; };
  let out;
  switch (kind) {
    case 'quiz': out = await quizAnswer(user, people, gameId, need('choice', 'Pick an option')); break;
    case 'riddles': out = await riddleGuess(user, gameId, need('text', 'Type your answer')); break;
    case 'wordchain': out = await chainWord(user, people, gameId, need('text', 'Type a word')); break;
    case 'antakshari': out = await antakshariLine(user, people, gameId, need('text', 'Sing a line')); break;
    case 'twenty': out = await twentyAsk(user, gameId, need('text', 'Ask a yes / no question')); break;
    case 'dungeon': out = await dungeonAction(user, gameId, need('text', 'Say what you do')); break;
    case 'whosaid': out = await whoGuess(user, people, gameId, need('authorId', 'Pick who said it')); break;
    default: throw new HttpError(400, 'unknown_game', 'Unknown game');
  }
  return { game: view(out.g), result: out.result };
}

// hint (riddles), skip (host: reveal and move on), lumen (Lumen's turn), continue (Dungeon Master).
export async function action(user, chatId, gameId, what) {
  const { chat, status } = await gameIn(user, chatId, gameId);
  if (status !== 'active') throw gameOver();
  const people = await peopleOf(chat);
  const g0 = await Game.findById(gameId, { kind: 1, host: 1 }).lean();
  const isHost = String(g0.host) === String(user._id) || String(chat.owner?._id ?? chat.owner) === String(user._id);
  let out;
  if (what === 'lumen') out = await lumenTurn(user, people, gameId);
  else if (what === 'continue') {
    if (g0.kind !== 'dungeon') throw new HttpError(400, 'not_this_game', 'Only the Dungeon Master story continues');
    out = await dungeonContinue(user, gameId);
  } else if (what === 'hint') {
    if (g0.kind !== 'riddles') throw new HttpError(400, 'not_this_game', 'Hints are for riddles');
    out = await mutate(gameId, (g) => {
      if (g.status !== 'active') throw gameOver();
      if (g.state.hintShown) return false;
      g.state.hintShown = true;
      addLog(g, { user: user._id, name: user.name, text: 'asked for a hint', note: 'right answers now score 50' });
      return { ok: true, note: '' };
    });
  } else if (what === 'skip') {
    if (!isHost) throw new HttpError(403, 'host_only', 'Only the person who started the game (or the room host) can skip');
    if (!['quiz', 'riddles', 'whosaid'].includes(g0.kind)) throw new HttpError(400, 'not_this_game', 'Nothing to skip in this game');
    out = await mutate(gameId, (g) => {
      if (g.status !== 'active') throw gameOver();
      if (g.kind === 'quiz') closeQuiz(g);
      else if (g.kind === 'whosaid') closeWho(g);
      else { addLog(g, { user: user._id, name: user.name, text: 'skipped', note: `it was ${g.state.items[g.state.current].answer}` }); nextRiddle(g, null); }
      return { ok: true, note: '' };
    });
  } else throw new HttpError(400, 'unknown_action', 'Unknown action');
  return { game: view(out.g), result: out.result };
}

export async function endGame(user, chatId, gameId) {
  const { chat } = await gameIn(user, chatId, gameId);
  const g0 = await Game.findById(gameId, { host: 1 }).lean();
  const allowed = String(g0.host) === String(user._id) || String(chat.owner?._id ?? chat.owner) === String(user._id);
  if (!allowed) throw new HttpError(403, 'host_only', 'Only the person who started the game (or the room host) can end it');
  const out = await mutate(gameId, (g) => {
    if (g.status !== 'active') return false;
    addLog(g, { user: user._id, name: user.name, text: 'ended the game' });
    finish(g);
    return true;
  });
  return view(out.g);
}

// Points across every finished game in this room, and the last few games.
export async function roomLeaderboard(user, chatId) {
  const chat = await roomOf(user, chatId);
  const rows = await Game.aggregate([
    { $match: { chat: chat._id, status: 'ended' } },
    { $unwind: '$scores' },
    { $group: { _id: '$scores.user', name: { $last: '$scores.name' }, points: { $sum: '$scores.points' }, games: { $sum: 1 } } },
    { $sort: { points: -1 } }, { $limit: 20 },
  ]);
  const recent = await Game.find({ chat: chat._id, status: 'ended' }, { kind: 1, topic: 1, scores: 1, endedAt: 1 }).sort({ endedAt: -1 }).limit(8).lean();
  return {
    leaders: rows.map((r) => ({ id: String(r._id), name: r.name, points: r.points, games: r.games })),
    recent: recent.map((g) => {
      const best = [...g.scores].sort((a, b) => b.points - a.points)[0];
      return { id: String(g._id), kind: g.kind, label: GAMES[g.kind].label, topic: g.topic, endedAt: g.endedAt, winner: best?.points ? { name: best.name, points: best.points } : null };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Daily challenge

// Each kind must work the same in English, Bengali and Hindi (so no word puzzles or wordplay).
const DAILY_KINDS = ['riddle', 'logic puzzle', 'India general knowledge question', 'mental maths puzzle', 'everyday science question', 'number sequence puzzle'];
const making = new Map();
// The checker thinks aloud first; its answer is the last {"answer": n} it wrote.
export function checkedAnswer(text) {
  const all = [...String(text).matchAll(/"answer"\s*:\s*"?(\d)"?/g)];
  return all.length ? Number(all.at(-1)[1]) : null;
}

function validDaily(raw) {
  const answer = Number(raw?.answer);
  if (!Number.isInteger(answer) || answer < 0 || answer > 3) return null;
  const text = {};
  for (const l of ['en', 'bn', 'hi']) {
    const t = raw?.[l];
    const options = (Array.isArray(t?.options) ? t.options : []).map((o) => clip(o, 160));
    if (!clip(t?.question, 600) || options.length !== 4 || options.some((o) => !o)) return null;
    text[l] = { question: clip(t.question, 600), options, explanation: clip(t.explanation, 500) };
  }
  if (new Set(text.en.options).size !== 4) return null;
  return { answer, text };
}

async function makeDaily(user, date) {
  const kind = DAILY_KINDS[Math.floor(Date.parse(`${date}T00:00:00Z`) / DAY_MS) % DAILY_KINDS.length];
  for (let attempt = 0; attempt < 2; attempt++) {
    const d = validDaily(firstJson(await ask(user, {
      charge: false, fast: false, maxOutputTokens: 4000,
      system: 'You set one fair daily puzzle for an audience in India. Reply with one JSON object only.',
      text: `Today's challenge (${date}) is a ${kind}. Write ONE multiple-choice question with exactly one correct answer that can be worked out (or is a well-established fact), not too easy, solvable in under two minutes. It must work the same in all three languages (no wordplay, rhymes or spelling tricks). Give it in English, Bengali and Hindi with the options in the same order in all three.
{"answer": index 0-3 of the correct option, "en": {"question": "", "options": ["", "", "", ""], "explanation": "why, in 1-2 lines"}, "bn": {"question": "", "options": [], "explanation": ""}, "hi": {"question": "", "options": [], "explanation": ""}}`,
    })));
    if (!d) { console.warn(`[daily] ${date}: attempt ${attempt + 1} was not a usable puzzle`); continue; }
    // A second, independent solve: the puzzle is used only if it agrees.
    const check = checkedAnswer(await ask(user, {
      charge: false, fast: true, maxOutputTokens: 3000,
      system: 'You solve multiple-choice puzzles carefully.',
      text: `Solve this. Work it out briefly, then end with {"answer": index 0-3 of the correct option} on the last line.\n${d.text.en.question}\n${d.text.en.options.map((o, i) => `${i}. ${o}`).join('\n')}`,
    }));
    if (check !== d.answer) { console.warn(`[daily] ${date}: attempt ${attempt + 1} refused, the second solve said ${check} not ${d.answer}`); continue; }
    const order = shuffle([0, 1, 2, 3]);
    for (const l of ['en', 'bn', 'hi']) d.text[l].options = order.map((i) => d.text[l].options[i]);
    try {
      return (await DailyChallenge.create({ date, kind, answer: order.indexOf(d.answer), text: d.text })).toObject();
    } catch (err) {
      if (err.code === 11000) return DailyChallenge.findOne({ date }).lean();
      throw err;
    }
  }
  throw new HttpError(503, 'daily_unavailable', "Today's challenge is not ready yet. Try again in a minute.");
}

async function ensureDaily(user, date) {
  const have = await DailyChallenge.findOne({ date }).lean();
  if (have) return have;
  if (!making.has(date)) making.set(date, makeDaily(user, date).finally(() => making.delete(date)));
  return making.get(date);
}

async function streakOf(userId, today) {
  const days = new Set((await DailyAnswer.find({ user: userId, correct: true }, { date: 1 }).sort({ date: -1 }).limit(400).lean()).map((d) => d.date));
  let day = days.has(today) ? today : shiftDay(today, -1);
  let n = 0;
  while (days.has(day)) { n += 1; day = shiftDay(day, -1); }
  return n;
}

function dailyView(c, a, language) {
  const t = c.text[language] ?? c.text.en;
  return {
    date: c.date, kind: c.kind, question: t.question, options: t.options,
    answered: a?.choice != null ? { choice: a.choice, correct: a.correct, ms: a.ms, answer: c.answer, explanation: t.explanation } : null,
  };
}

export async function getDaily(user, language = 'en') {
  const date = todayIST(new Date(clock()));
  const c = await ensureDaily(user, date);
  const a = await DailyAnswer.findOneAndUpdate({ date, user: user._id }, { $setOnInsert: { openedAt: new Date(clock()) } }, { upsert: true, returnDocument: 'after' }).lean();
  return { ...dailyView(c, a, language), streak: await streakOf(user._id, date) };
}

export async function answerDaily(user, { choice, language = 'en' }) {
  const date = todayIST(new Date(clock()));
  const c = await DailyChallenge.findOne({ date }).lean();
  const a = await DailyAnswer.findOne({ date, user: user._id }).lean();
  if (!c || !a) throw new HttpError(400, 'open_first', "Open today's challenge first");
  if (a.choice != null) throw new HttpError(409, 'already_answered', 'You have already answered today. Come back tomorrow!');
  const at = clock();
  const done = await DailyAnswer.findOneAndUpdate({ _id: a._id, choice: null }, {
    $set: { choice, correct: choice === c.answer, answeredAt: new Date(at), ms: Math.max(0, at - a.openedAt.getTime()) },
  }, { returnDocument: 'after' }).lean();
  if (!done) throw new HttpError(409, 'already_answered', 'You have already answered today. Come back tomorrow!');
  return { ...dailyView(c, done, language), streak: await streakOf(user._id, date) };
}

const shortName = (name) => { const p = String(name ?? 'Someone').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p.at(-1)[0]}.` : p[0]; };

export async function dailyLeaderboard(user) {
  const today = todayIST(new Date(clock()));
  const todayRows = await DailyAnswer.find({ date: today, correct: true }, { user: 1, ms: 1 }).sort({ ms: 1 }).limit(20).lean();
  const week = await DailyAnswer.aggregate([
    { $match: { date: { $gte: shiftDay(today, -6), $lte: today }, correct: true } },
    { $group: { _id: '$user', solved: { $sum: 1 }, ms: { $sum: '$ms' } } },
    { $sort: { solved: -1, ms: 1 } }, { $limit: 20 },
  ]);
  const ids = [...new Set([...todayRows.map((r) => String(r.user)), ...week.map((r) => String(r._id))])];
  const names = new Map((await User.find({ _id: { $in: ids } }, { name: 1 }).lean()).map((u) => [String(u._id), shortName(u.name)]));
  const me = String(user._id);
  const solvedToday = await DailyAnswer.countDocuments({ date: today, correct: true });
  const answeredToday = await DailyAnswer.countDocuments({ date: today, choice: { $ne: null } });
  return {
    date: today, solvedToday, answeredToday,
    today: todayRows.filter((r) => names.has(String(r.user))).map((r, i) => ({ rank: i + 1, name: names.get(String(r.user)), ms: r.ms, me: String(r.user) === me })),
    week: week.filter((r) => names.has(String(r._id))).map((r, i) => ({ rank: i + 1, name: names.get(String(r._id)), solved: r.solved, me: String(r._id) === me })),
  };
}

// Account deletion: their daily answers go, and their name leaves other rooms' game scores.
export async function removeGameData(userId) {
  await DailyAnswer.deleteMany({ user: userId });
  await Game.updateMany({ $or: [{ 'scores.user': userId }, { 'log.user': userId }] }, { $pull: { scores: { user: userId }, log: { user: userId } } });
}
