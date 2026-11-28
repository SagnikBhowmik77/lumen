// Phase V: games in group rooms (quiz battle, riddles, word chain, Antakshari, 20 Questions,
// Dungeon Master, guess who said it) and the daily challenge with its leaderboards.
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, isEmbedCall, embeddingResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { __clearGameTimers, __setGamesClock, __setGamesFetch, checkedAnswer, endLetter, riddleMatches, startLetter, todayIST } from '../src/services/games.service.js';
import { removeChats } from '../src/services/chat.service.js';
import { DailyAnswer, Game, Message, Usage, User } from '../src/models/index.js';

let t;
const sockets = [];
before(async () => { t = await startTestServer(); });
after(() => { __clearGameTimers(); return t.stop(); });
afterEach(async () => {
  await flushBackground();
  __setGeminiFetch(null, null); __setGamesFetch(null); __setGamesClock(null); __clearGameTimers();
  while (sockets.length) sockets.pop().close();
});

let seq = 0;
const signUp = async (name) => {
  const r = (await t.api('POST', '/api/auth/register', { body: { name, email: `pv${++seq}@example.com`, password: 'correct horse 1' } })).body;
  return { ...r, id: String((await User.findOne({ email: r.user.email }))._id) };
};
async function room() {
  const host = await signUp('Asha Das');
  const friend = await signUp('Ravi Sen');
  const chat = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  const invite = await t.api('POST', `/api/chats/${chat.id}/room/invite`, { token: host.token });
  await t.api('POST', `/api/rooms/join/${invite.body.token}`, { token: friend.token });
  return { host, friend, chat };
}
const lastText = (c) => c.body.input?.at(-1)?.content?.find((x) => x.type === 'text')?.text ?? '';
function ai(reply) {
  const f = fakeGemini((c) => {
    if (isEmbedCall(c)) return embeddingResponse(c);
    if (backgroundKind(c)) return extrasResponse();
    return sseResponse(replyEvents(reply(lastText(c), c.body.system_instruction ?? '')));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}
const messages = async (id) => (await Usage.findOne({ user: id }))?.messages ?? 0;
const start = (who, chat, body) => t.api('POST', `/api/chats/${chat.id}/games`, { token: who.token, body });
const move = (who, chat, g, body) => t.api('POST', `/api/chats/${chat.id}/games/${g.id}/move`, { token: who.token, body });
const act = (who, chat, g, action) => t.api('POST', `/api/chats/${chat.id}/games/${g.id}/action`, { token: who.token, body: { action } });
const open = (token) => new Promise((resolve, reject) => {
  const s = connect(t.base, { auth: { token }, transports: ['websocket'], reconnection: false, forceNew: true });
  sockets.push(s);
  s.once('connect', () => resolve(s));
  s.once('connect_error', reject);
});
const next = (s, event, pred = () => true, ms = 4000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { s.off(event, h); reject(new Error(`timed out waiting for ${event}`)); }, ms);
  function h(p) { if (!pred(p)) return; clearTimeout(timer); s.off(event, h); resolve(p); }
  s.on(event, h);
});

test('Antakshari letters in Roman, Devanagari and Bengali; riddle answers forgive small slips', () => {
  assert.equal(endLetter('Tujhe dekha to ye jaana sanam', 'latin'), 'm');
  assert.equal(endLetter('Ek pyaar ka nagma hai', 'latin'), 'h');
  assert.equal(startLetter('Mere sapno ki rani', 'latin'), 'm');
  assert.equal(endLetter('तुझे देखा तो ये जाना सनम', 'devanagari'), 'म');
  assert.equal(startLetter('मेरे सपनों की रानी', 'devanagari'), 'म');
  assert.equal(endLetter('আমার সোনার বাংলা', 'bengali'), 'ল');
  assert.equal(startLetter('লাল পাহাড়ির দেশে যা', 'bengali'), 'ল');
  assert.equal(startLetter('Mere sapno', 'devanagari'), null, 'the wrong script does not count');
  const candle = { answer: 'Candle', accept: ['wax candle'] };
  for (const g of ['candle', 'A candle', 'candel', "it's a candle!", 'Wax candle']) assert.equal(riddleMatches(g, candle), true, g);
  for (const g of ['fire', 'can', '']) assert.equal(riddleMatches(g, candle), false, g);
  assert.equal(riddleMatches('মোমবাতি', { answer: 'মোমবাতি' }), true);
  // The daily checker thinks aloud; its last answer counts.
  assert.equal(checkedAnswer('If it were {"answer": 0} the bat would cost 110… so:\n{"answer": "2"}'), 2);
  assert.equal(checkedAnswer('no idea'), null);
});

const QUIZ = { questions: [
  { q: 'Who led India to the 1983 World Cup?', options: ['Kapil Dev', 'Sunil Gavaskar', 'Ravi Shastri', 'Mohinder Amarnath'], answer: 0, explain: 'Kapil Dev was captain.' },
  { q: 'How many players in a cricket team?', options: ['9', '10', '11', '12'], answer: 2, explain: 'Eleven.' },
  { q: 'Where is Eden Gardens?', options: ['Mumbai', 'Kolkata', 'Delhi', 'Chennai'], answer: 1, explain: 'Kolkata.' },
  { q: 'Broken question', options: ['only', 'three'], answer: 0 },
] };

test('quiz battle: live to the room, answers secret until the question closes, speed points, timer, end and leaderboard', async () => {
  const { host, friend, chat } = await room();
  ai((_text, sys) => (sys.startsWith('You write fair, accurate') ? JSON.stringify(QUIZ) : 'Sure.'));
  const solo = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  assert.equal((await start(host, solo, { kind: 'quiz' })).body.error.code, 'not_a_room');

  const watcher = await open(friend.token);
  await new Promise((r) => watcher.emit('chat:join', { chatId: chat.id }, r));
  const live = next(watcher, 'room:game', (p) => p.chatId === chat.id);
  const r = await start(host, chat, { kind: 'quiz', topic: 'Cricket', rounds: 4 });
  assert.equal(r.status, 201);
  const g = r.body.game;
  assert.equal((await live).game.id, g.id, 'the room hears about the new game at once');
  assert.equal(g.total, 3, 'the broken question was dropped');
  assert.deepEqual(Object.keys(g.question).sort(), ['options', 'q']);
  assert.ok(!JSON.stringify(g).includes('Kapil Dev was captain'), 'no answer or explanation before it closes');
  assert.equal((await start(friend, chat, { kind: 'riddles' })).body.error.code, 'game_running');
  assert.equal(await messages(host.id), 1, 'writing the quiz used one of the starter\'s messages');

  const right = g.question.options.indexOf('Kapil Dev');
  assert.equal((await move(host, chat, g, { choice: right })).body.result.ok, true);
  assert.equal((await move(host, chat, g, { choice: right })).body.error.code, 'already_answered');
  const after = (await move(friend, chat, g, { choice: (right + 1) % 4 })).body.game;
  assert.equal(after.current, 1, 'everyone answered: the question closed');
  assert.equal(after.last.answer, right);
  assert.equal(after.last.results[0].name, 'Asha Das');
  assert.ok(after.last.results[0].points > 100 && after.last.results[0].points <= 150, 'a fast right answer earns a speed bonus');
  assert.equal(after.last.results[1].points, 0);

  // Nobody answers question 2: the timer closes it.
  __setGamesClock(() => Date.now() + 25_000);
  const cur = (await t.api('GET', `/api/chats/${chat.id}/games`, { token: friend.token })).body.game;
  assert.equal(cur.current, 2);
  assert.deepEqual(cur.last.results, []);

  assert.equal((await t.api('POST', `/api/chats/${chat.id}/games/${g.id}/end`, { token: friend.token })).body.error.code, 'host_only');
  const ended = (await t.api('POST', `/api/chats/${chat.id}/games/${g.id}/end`, { token: host.token })).body.game;
  assert.equal(ended.status, 'ended');
  assert.equal((await t.api('GET', `/api/chats/${chat.id}/games`, { token: host.token })).body.game, null);
  const posted = await Message.find({ conversation: chat.id, variant: 'game' }).sort({ createdAt: 1 }).lean();
  assert.match(posted[0].content, /Asha Das started \*\*⚡ Quiz battle\*\*/);
  assert.match(posted.at(-1).content, /🏁 \*\*⚡ Quiz battle: Cricket\*\* — 🥇 Asha Das 1\d\d/);
  const board = (await t.api('GET', `/api/chats/${chat.id}/games/leaderboard`, { token: friend.token })).body;
  assert.equal(board.leaders[0].name, 'Asha Das');
  assert.equal(board.recent[0].winner.name, 'Asha Das');
});

test('riddles: typos forgiven, hint halves the points, 3 tries, host skips', async () => {
  const { host, friend, chat } = await room();
  ai((_text, sys) => (sys.startsWith('You write clever, fair riddles') ? JSON.stringify({ riddles: [
    { riddle: 'I get shorter the longer I burn.', answer: 'candle', accept: [], hint: 'Made of wax' },
    { riddle: 'I answer you without a mouth.', answer: 'echo', accept: ['an echo'], hint: 'Mountains' },
  ] }) : 'Sure.'));
  const g = (await start(host, chat, { kind: 'riddles' })).body.game;
  assert.equal(g.riddle, 'I get shorter the longer I burn.');
  assert.equal(g.hint, null);
  assert.ok(!JSON.stringify(g).includes('candle'));
  assert.equal((await move(friend, chat, g, { text: 'fire' })).body.result.ok, false);
  const solved = (await move(friend, chat, g, { text: 'candel' })).body;
  assert.equal(solved.result.ok, true);
  assert.equal(solved.game.last.answer, 'candle');
  assert.equal(solved.game.scores[0].points, 100);
  const hinted = (await act(friend, chat, g, 'hint')).body.game;
  assert.equal(hinted.hint, 'Mountains');
  for (const guess of ['wind', 'river', 'tree']) await move(host, chat, g, { text: guess });
  assert.equal((await move(host, chat, g, { text: 'echo' })).body.error.code, 'no_tries_left');
  assert.equal((await act(friend, chat, g, 'skip')).body.error.code, 'host_only');
  const done = (await act(host, chat, g, 'skip')).body.game;
  assert.equal(done.status, 'ended');
  assert.equal(done.last.answer, 'echo');
});

test('word chain: last letter, no repeats, take turns, the real dictionary decides; Lumen takes a turn', async () => {
  const { host, friend, chat } = await room();
  const looked = [];
  __setGamesFetch(async (url) => {
    const word = decodeURIComponent(String(url).split('/').at(-1));
    looked.push(word);
    if (word.endsWith('zz')) throw new Error('network down');
    return new Response('[]', { status: word.includes('qq') ? 404 : 200 });
  });
  ai((text) => `${text.match(/starts with "(\w)"/)[1]}ombat`);
  const g = (await start(host, chat, { kind: 'wordchain' })).body.game;
  assert.equal(g.words[0].name, 'Lumen');
  const L = g.letter;
  const wrong = L === 'b' ? 'apple' : 'banana';
  assert.match((await move(host, chat, g, { text: wrong })).body.result.note, /has to start with/);
  assert.match((await move(host, chat, g, { text: `${L}qqx` })).body.result.note, /not in the dictionary/);
  assert.equal((await move(host, chat, g, { text: 'two words' })).body.error.code, 'one_word');
  const first = (await move(host, chat, g, { text: `${L}andmark` })).body;
  assert.equal(first.result.ok, true);
  assert.equal(first.game.letter, 'k');
  assert.match((await move(host, chat, g, { text: 'kettle' })).body.result.note, /someone else/);
  assert.match((await move(friend, chat, g, { text: `${L}andmark` })).body.result.note, /has to start with|already used/);
  const second = (await move(friend, chat, g, { text: 'kazz' })).body;
  assert.equal(second.result.ok, true, 'accepted when the dictionary cannot be reached');
  assert.match(second.result.note, /could not be reached/);
  const lumen = (await act(host, chat, g, 'lumen')).body.game;
  assert.equal(lumen.words.at(-1).word, 'zombat');
  assert.equal(lumen.words.at(-1).name, 'Lumen');
  const scores = Object.fromEntries(lumen.scores.map((s) => [s.name, s.points]));
  assert.deepEqual(scores, { 'Asha Das': 2, 'Ravi Sen': 1 }, 'a 7+ letter word scores 2; Lumen scores nothing');
  assert.ok(looked.includes(`${L}andmark`));
});

test('Antakshari in Devanagari: the last consonant passes on; wrong script, wrong letter, repeats and turns are caught', async () => {
  const { host, friend, chat } = await room();
  ai(() => 'तुम ही हो');
  const g = (await start(host, chat, { kind: 'antakshari', language: 'hi' })).body.game;
  assert.equal(g.script, 'devanagari');
  assert.match((await move(host, chat, g, { text: 'Mere sapno ki rani' })).body.result.note, /Devanagari/);
  const a = (await move(host, chat, g, { text: 'मेरे सपनों की रानी कब आएगी तू' })).body;
  assert.equal(a.game.letter, 'त');
  assert.match((await move(friend, chat, g, { text: 'दिल तो पागल है' })).body.result.note, /has to start with “त”/);
  const b = (await move(friend, chat, g, { text: 'तुझे देखा तो ये जाना सनम' })).body;
  assert.equal(b.result.ok, true);
  assert.equal(b.game.letter, 'म');
  assert.match((await move(friend, chat, g, { text: 'मैं हूँ ना' })).body.result.note, /someone else/);
  assert.match((await move(host, chat, g, { text: 'मेरे सपनों की रानी कब आएगी तू' })).body.result.note, /has to start with|already sung/);
  const lumen = await act(host, chat, g, 'lumen');
  assert.equal(lumen.body.error.code, 'lumen_stuck', 'a line that breaks the rule is refused, even from Lumen');
});

test('20 Questions in Bengali: the secret stays hidden, answers in Bengali, guessing wins points and reveals it', async () => {
  const { host, friend, chat } = await room();
  ai((text, sys) => {
    if (sys.startsWith('You are the host of a game of 20 Questions')) return JSON.stringify({ secret: 'mango' });
    if (sys.startsWith('You host 20 Questions')) return JSON.stringify(/mango|আম/i.test(text.split('New question:')[1]) ? { answer: 'yes', guessed: true } : { answer: 'no', guessed: false });
    return 'Sure.';
  });
  const g = (await start(host, chat, { kind: 'twenty', language: 'bn', topic: 'a fruit' })).body.game;
  assert.equal(g.secret, null);
  assert.ok(!JSON.stringify(g).includes('mango'));
  const q1 = (await move(friend, chat, g, { text: 'এটা কি একটা প্রাণী?' })).body;
  assert.equal(q1.result.note, 'না');
  assert.equal(q1.game.count, 1);
  assert.equal(q1.game.secret, null);
  const q2 = (await move(friend, chat, g, { text: 'Is it a mango?' })).body;
  assert.match(q2.result.note, /It was mango/);
  assert.equal(q2.game.status, 'ended');
  assert.equal(q2.game.secret, 'mango');
  assert.equal(q2.game.scores[0].points, 190);
  assert.equal(await messages(friend.id), 2, 'each question asks the AI once');
  const end = await Message.findOne({ conversation: chat.id, variant: 'game', content: /🏁/ }).lean();
  assert.match(end.content, /The secret was \*\*mango\*\* \(guessed by Ravi Sen\)/);
});

test('Dungeon Master: everyone acts, the story moves on with each action, actors score', async () => {
  const { host, friend, chat } = await room();
  const seen = [];
  ai((text, sys) => {
    if (!sys.startsWith('You are the Dungeon Master')) return 'Sure.';
    seen.push(text);
    if (/Start a group adventure/.test(text)) return JSON.stringify({ title: 'The Haveli', scene: 'Thunder. A door creaks open.', choices: ['Enter', 'Run', 'Shout'] });
    return JSON.stringify({ scene: 'Asha lights the lamp; Ravi finds a key.', choices: ['Open the chest', 'Climb', 'Wait'], ending: false });
  });
  const g = (await start(host, chat, { kind: 'dungeon' })).body.game;
  assert.equal(g.title, 'The Haveli');
  await move(host, chat, g, { text: 'I light the lamp' });
  await move(friend, chat, g, { text: 'I shout' });
  const p = (await move(friend, chat, g, { text: 'I search the floor' })).body.game;
  assert.deepEqual(p.pending.map((x) => x.text), ['I light the lamp', 'I search the floor'], 'one action each, the latest counts');
  const s2 = (await act(host, chat, g, 'continue')).body.game;
  assert.equal(s2.scenes.length, 2);
  assert.equal(s2.scenes[1].text, 'Asha lights the lamp; Ravi finds a key.');
  assert.equal(s2.pending.length, 0);
  assert.match(seen.at(-1), /- Asha Das: I light the lamp\n- Ravi Sen: I search the floor/);
  assert.deepEqual(s2.scores.map((x) => x.points), [5, 5]);
});

test('guess who said it: only this room\'s real messages, the author sits out, right guesses score', async () => {
  const { host, friend, chat } = await room();
  ai(() => 'Sure.');
  await t.api('PATCH', `/api/chats/${chat.id}/room/settings`, { token: host.token, body: { aiMode: 'paused' } });
  assert.equal((await start(host, chat, { kind: 'whosaid' })).body.error.code, 'not_enough_messages');
  const said = {
    'I will bring the samosas on Saturday': host.id, 'Can we leave at 6 am sharp please': host.id, 'My vote is for the hill station trip': host.id,
    'I have exams until the 12th, sorry': friend.id, 'Let us book the Darjeeling Mail tickets': friend.id,
  };
  for (const [text, who] of Object.entries(said)) {
    await t.api('POST', `/api/chats/${chat.id}/messages`, { token: (who === host.id ? host : friend).token, body: { content: text } });
  }
  const other = (await t.api('POST', '/api/chats', { token: host.token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${other.id}/messages`, { token: host.token, body: { content: 'A private note in another chat entirely' } });

  let g = (await start(host, chat, { kind: 'whosaid', rounds: 3 })).body.game;
  assert.deepEqual(g.options.map((o) => o.name).sort(), ['Asha Das', 'Ravi Sen']);
  const shown = [];
  while (g.status === 'active') {
    shown.push(g.text);
    assert.ok(g.text in said, 'only this room\'s messages');
    const author = said[g.text];
    const [guesser, other2] = author === host.id ? [friend, host] : [host, friend];
    assert.equal((await move(other2, chat, g, { authorId: author })).body.error.code, 'own_message');
    g = (await move(guesser, chat, g, { authorId: author })).body.game;
  }
  assert.equal(shown.length, 3);
  assert.equal(g.scores.reduce((n, s) => n + s.points, 0), 300);
  assert.ok(!shown.includes('A private note in another chat entirely'));
});

const DAILY = {
  answer: 1,
  en: { question: 'A bat and ball cost ₹110; the bat costs ₹100 more. The ball?', options: ['₹10', '₹5', '₹15', '₹1'], explanation: '5 + 105 = 110.' },
  bn: { question: 'ব্যাট আর বলের দাম ১১০ টাকা…', options: ['১০ টাকা', '৫ টাকা', '১৫ টাকা', '১ টাকা'], explanation: '৫ + ১০৫ = ১১০' },
  hi: { question: 'बल्ले और गेंद की कीमत ₹110…', options: ['₹10', '₹5', '₹15', '₹1'], explanation: '5 + 105 = 110' },
};

test('daily challenge: made once for everyone (free), double-checked, answer hidden until you answer, leaderboards and streak', async () => {
  let makes = 0;
  let agree = false;
  ai((_text, sys) => {
    if (sys.startsWith('You set one fair daily puzzle')) { makes += 1; return JSON.stringify(DAILY); }
    if (sys.startsWith('You solve multiple-choice puzzles')) return JSON.stringify({ answer: agree ? 1 : 3 });
    return 'Sure.';
  });
  const a = await signUp('Mitu Roy');
  const b = await signUp('Joy Pal');
  // The second solve disagrees: no puzzle rather than a wrong one.
  __setGamesClock(() => Date.now() + 40 * 86_400_000);
  assert.equal((await t.api('GET', '/api/play/daily', { token: a.token })).body.error.code, 'daily_unavailable');
  __setGamesClock(null);
  agree = true;
  makes = 0;

  const da = (await t.api('GET', '/api/play/daily', { token: a.token })).body;
  assert.equal(da.date, todayIST());
  assert.equal(da.answered, null);
  assert.ok(!('answer' in da));
  const db = (await t.api('GET', '/api/play/daily?language=bn', { token: b.token })).body;
  assert.match(db.question, /ব্যাট/);
  assert.equal(makes, 1, 'made once, shared by everyone');
  assert.equal(await messages(a.id), 0, 'nobody pays for it');

  const right = da.options.indexOf('₹5');
  const ra = (await t.api('POST', '/api/play/daily/answer', { token: a.token, body: { choice: right } })).body;
  assert.equal(ra.answered.correct, true);
  assert.equal(ra.answered.explanation, '5 + 105 = 110.');
  assert.equal(ra.streak, 1);
  assert.equal((await t.api('POST', '/api/play/daily/answer', { token: a.token, body: { choice: right } })).body.error.code, 'already_answered');
  const rb = (await t.api('POST', '/api/play/daily/answer', { token: b.token, body: { choice: (right + 1) % 4, language: 'bn' } })).body;
  assert.equal(rb.answered.correct, false);
  assert.equal(rb.answered.explanation, '৫ + ১০৫ = ১১০');

  const board = (await t.api('GET', '/api/play/daily/leaderboard', { token: b.token })).body;
  assert.equal(board.solvedToday, 1);
  assert.equal(board.answeredToday, 2);
  assert.deepEqual(board.today.map((r) => [r.name, r.me]), [['Mitu R.', false]]);
  assert.deepEqual(board.week.map((r) => [r.name, r.solved]), [['Mitu R.', 1]]);
});

test('deleting an account removes its daily answers and its name from game scores; deleting a chat removes its games', async () => {
  const { host, friend, chat } = await room();
  ai((_text, sys) => (sys.startsWith('You write fair, accurate') ? JSON.stringify(QUIZ) : 'Sure.'));
  const g = (await start(host, chat, { kind: 'quiz' })).body.game;
  await move(friend, chat, g, { choice: g.question.options.indexOf('Kapil Dev') });
  await move(host, chat, g, { choice: 3 });
  await DailyAnswer.create({ date: todayIST(), user: friend.id, openedAt: new Date() });
  assert.equal((await t.api('DELETE', '/api/me', { token: friend.token, body: { password: 'correct horse 1', mode: 'now' } })).status, 200);
  assert.equal(await DailyAnswer.countDocuments({ user: friend.id }), 0);
  const left = await Game.findById(g.id).lean();
  assert.ok(!left.scores.some((s) => String(s.user) === friend.id));
  assert.ok(!left.log.some((l) => String(l.user) === friend.id));
  // Deleting a chat moves it to the trash (games kept, so it can come back); purging removes them.
  assert.equal((await t.api('DELETE', `/api/chats/${chat.id}`, { token: host.token })).status < 300, true);
  assert.equal(await Game.countDocuments({ chat: chat.id }), 1);
  await removeChats([chat.id]);
  assert.equal(await Game.countDocuments({ chat: chat.id }), 0);
});
