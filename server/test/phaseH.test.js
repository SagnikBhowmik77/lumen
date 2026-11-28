import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { flushBackground } from '../src/services/background.js';
import { Deck, Document, DocumentChunk, Job, Notification, Upload, User } from '../src/models/index.js';
import { nextReview } from '../src/services/learning.service.js';
import { runDueJobs } from '../src/services/jobs.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => { await flushBackground(); __setGeminiFetch(null, null); });

let seq = 0;
const signUp = async (name = 'Asha') => (await t.api('POST', '/api/auth/register', { body: { name, email: `ph${++seq}@example.com`, password: 'correct horse 1' } })).body;
const textOf = (call) => call.body.input?.at(-1)?.content?.find((c) => c.type === 'text')?.text ?? '';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const CARDS = { title: 'Photosynthesis', cards: [{ front: 'Where does photosynthesis happen?', back: 'In the chloroplasts.' }, { front: 'What gas is released?', back: 'Oxygen.' }, { front: '', back: 'dropped' }] };
const QUIZ = { title: 'Photosynthesis quiz', questions: [
  { q: 'What is released?', options: ['Oxygen', 'Nitrogen', 'Helium', 'Argon'], answer: 0, explain: 'Water is split, releasing O2.' },
  { q: 'Main pigment?', options: ['Haemoglobin', 'Chlorophyll', 'Melanin', 'Keratin'], answer: 1, explain: 'Chlorophyll absorbs light.' },
  { q: 'Broken question', options: ['only two', 'options'], answer: 0 },
] };

function fake() {
  const f = fakeGemini((call) => {
    if (backgroundKind(call)) return extrasResponse();
    const p = textOf(call);
    const json = (o) => sseResponse(replyEvents(`\`\`\`json\n${JSON.stringify(o)}\n\`\`\``));
    if (/^Make revision notes/.test(p)) return json({ title: 'Photosynthesis notes', notes: '## Photosynthesis\n- Happens in **chloroplasts**', todos: ['Revise chapter 3 by Friday', ''] });
    if (/^Make \d+ flashcards/.test(p)) return json(CARDS);
    if (/quiz of \d+ multiple-choice/.test(p)) return json(QUIZ);
    if (/^Explain the word or phrase "(xyzzq)"/.test(p)) return json({ word: null });
    if (/^Explain the word or phrase/.test(p)) return json({ word: 'ephemeral', partOfSpeech: 'adjective', meaning: 'Lasting a very short time.', example: 'Fame can be ephemeral.', translation: 'ক্ষণস্থায়ী' });
    if (/Read the student's working/.test(p)) {
      return json({ problem: 'Solve 2x + 3 = 11', steps: [{ text: '2x + 3 = 11', ok: true }, { text: '2x = 14', ok: false, note: 'Subtract 3, do not add: 2x = 8.' }, { text: 'x = 7', ok: false, note: 'Follows from the earlier slip.' }], correctAnswer: 'x = 4', summary: 'Good start; one sign slip.', tip: 'Check the sign when moving a number across.' });
    }
    return sseResponse(replyEvents('Photosynthesis makes glucose and oxygen in chloroplasts.'));
  });
  __setGeminiFetch(f.fn, async () => {});
  return f;
}

async function chatWithTalk(token) {
  const chat = (await t.api('POST', '/api/chats', { token, body: {} })).body.chat;
  await t.api('POST', `/api/chats/${chat.id}/messages`, { token, body: { content: 'Explain photosynthesis' } });
  await flushBackground();
  return chat;
}

test('spaced repetition: good moves a card to 1, 3, then 7 days, then learned; again starts over today', () => {
  const now = new Date('2026-11-24T10:00:00Z');
  const day = (d) => new Date(now.getTime() + d * 86_400_000).toISOString();
  assert.equal(nextReview({ box: 0 }, 'good', now).due.toISOString(), day(1));
  assert.equal(nextReview({ box: 1 }, 'good', now).due.toISOString(), day(3));
  assert.equal(nextReview({ box: 2 }, 'good', now).due.toISOString(), day(7));
  assert.deepEqual(nextReview({ box: 3 }, 'good', now), { box: 4, due: null, lapse: false });
  assert.deepEqual(nextReview({ box: 2 }, 'again', now), { box: 0, due: now, lapse: true });
});

test('notes and to-dos from a chat; tick a to-do; only mine', async () => {
  const { token } = await signUp();
  fake();
  const chat = await chatWithTalk(token);
  const made = await t.api('POST', '/api/learn/notes', { token, body: { chatId: chat.id } });
  assert.equal(made.status, 201);
  assert.equal(made.body.note.title, 'Photosynthesis notes');
  assert.deepEqual(made.body.note.todos, [{ text: 'Revise chapter 3 by Friday', done: false }]);
  assert.equal(made.body.note.source.kind, 'chat');
  const ticked = await t.api('PATCH', `/api/learn/notes/${made.body.note.id}/todos/0`, { token, body: { done: true } });
  assert.equal(ticked.body.note.todos[0].done, true);
  const other = await signUp('Ravi');
  assert.equal((await t.api('POST', '/api/learn/notes', { token: other.token, body: { chatId: chat.id } })).status, 404);
  assert.equal((await t.api('PATCH', `/api/learn/notes/${made.body.note.id}/todos/0`, { token: other.token, body: { done: false } })).status, 404);
  assert.equal((await t.api('POST', '/api/learn/notes', { token, body: {} })).status, 400);
  assert.equal((await t.api('GET', '/api/learn/notes', { token })).body.notes.length, 1);
});

test('flashcards from a document; review with 1/3/7-day steps; a reminder is booked and sent when due', async () => {
  const { token, user } = await signUp();
  fake();
  const owner = (await User.findOne({ email: user.email }))._id;
  const doc = await Document.create({ owner, name: 'bio.pdf', size: 100, pages: 1, status: 'ready', chunkCount: 1 });
  await DocumentChunk.create({ document: doc._id, owner, index: 0, page: 1, text: 'Photosynthesis happens in chloroplasts and releases oxygen.' });
  const made = await t.api('POST', '/api/learn/decks', { token, body: { documentId: String(doc._id), count: 5 } });
  assert.equal(made.status, 201);
  assert.equal(made.body.deck.total, 2, 'the empty card is dropped');
  assert.equal(made.body.deck.due, 2);
  let review = (await t.api('GET', '/api/learn/review', { token })).body;
  assert.equal(review.cards.length, 2);
  const [a, b] = review.cards;
  const r1 = await t.api('POST', `/api/learn/decks/${a.deckId}/cards/${a.id}/review`, { token, body: { result: 'good' } });
  assert.equal(r1.body.card.box, 1);
  assert.ok(new Date(r1.body.card.due) > new Date(Date.now() + 23 * 3600_000));
  await t.api('POST', `/api/learn/decks/${b.deckId}/cards/${b.id}/review`, { token, body: { result: 'again' } });
  review = (await t.api('GET', '/api/learn/review', { token })).body;
  assert.deepEqual(review.cards.map((c) => c.front), ['What gas is released?']);
  // One reminder job, for when the first card comes due.
  const jobs = await Job.find({ user: owner, kind: 'study-due', status: 'pending' }).lean();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].runAt.toISOString(), new Date(r1.body.card.due).toISOString());
  // Make the card due and run the job: a notification with the counts.
  await Deck.updateOne({ _id: a.deckId }, { $set: { 'cards.$[].due': new Date(Date.now() - 1000) } });
  await Job.updateOne({ _id: jobs[0]._id }, { $set: { runAt: new Date(Date.now() - 1000) } });
  await runDueJobs(new Date());
  const note = await Notification.findOne({ user: owner, kind: 'study' }).lean();
  assert.match(note.title, /📚 2 to review/);
  assert.equal(note.url, '/learn?tab=review');
  const summary = (await t.api('GET', '/api/learn/summary', { token })).body;
  assert.deepEqual(summary.due, { cards: 2, words: 0 });
  // Not-ready documents are refused.
  const busy = await Document.create({ owner, name: 'x.pdf', size: 1, status: 'processing' });
  assert.equal((await t.api('POST', '/api/learn/decks', { token, body: { documentId: String(busy._id) } })).body.error.code, 'document_not_ready');
});

test('quiz me: answers hidden until tried, then scored with explanations', async () => {
  const { token } = await signUp();
  fake();
  const chat = await chatWithTalk(token);
  const made = await t.api('POST', '/api/learn/quizzes', { token, body: { chatId: chat.id, count: 5, difficulty: 'easy' } });
  assert.equal(made.status, 201);
  const quiz = made.body.quiz;
  assert.equal(quiz.questions.length, 2, 'the broken question is dropped');
  assert.equal(quiz.questions[0].answer, undefined);
  assert.equal((await t.api('GET', `/api/learn/quizzes/${quiz.id}`, { token })).body.quiz.questions[0].answer, undefined);
  assert.equal((await t.api('POST', `/api/learn/quizzes/${quiz.id}/answers`, { token, body: { answers: [0] } })).body.error.code, 'answer_all');
  const marked = await t.api('POST', `/api/learn/quizzes/${quiz.id}/answers`, { token, body: { answers: [0, 2] } });
  assert.deepEqual([marked.body.score, marked.body.total], [1, 2]);
  assert.deepEqual(marked.body.results.map((r) => r.correct), [true, false]);
  assert.equal(marked.body.results[1].explain, 'Chlorophyll absorbs light.');
  const after = (await t.api('GET', `/api/learn/quizzes/${quiz.id}`, { token })).body.quiz;
  assert.equal(after.questions[1].answer, 1);
  assert.equal(after.best, 1);
});

test('vocabulary builder: AI fills in meaning and translation; no duplicates; reviewed like flashcards', async () => {
  const { token } = await signUp();
  const f = fake();
  await t.api('PATCH', '/api/me/settings', { token, body: { language: 'bn' } });
  const added = await t.api('POST', '/api/learn/vocab', { token, body: { word: 'Ephemeral', context: 'Fame is ephemeral.' } });
  assert.equal(added.status, 201);
  assert.deepEqual([added.body.word.word, added.body.word.translation, added.body.word.box], ['ephemeral', 'ক্ষণস্থায়ী', 0]);
  assert.match(textOf(f.calls.at(-1)), /meaning in Bengali/);
  assert.equal((await t.api('POST', '/api/learn/vocab', { token, body: { word: 'EPHEMERAL' } })).body.error.code, 'word_exists');
  assert.equal((await t.api('POST', '/api/learn/vocab', { token, body: { word: 'xyzzq' } })).body.error.code, 'not_a_word');
  assert.equal((await t.api('GET', '/api/learn/review', { token })).body.words.length, 1);
  const r = await t.api('POST', `/api/learn/vocab/${added.body.word.id}/review`, { token, body: { result: 'good' } });
  assert.equal(r.body.word.box, 1);
  assert.equal((await t.api('GET', '/api/learn/review', { token })).body.words.length, 0);
});

test('"where did I go wrong": a solution photo checked step by step; the photo is deleted afterwards', async () => {
  const { token } = await signUp();
  const f = fake();
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), 'working.png');
  const up = await (await fetch(`${t.base}/api/uploads`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form })).json();
  const res = await t.api('POST', '/api/learn/check-solution', { token, body: { imageId: up.upload.id, question: 'Solve 2x + 3 = 11' } });
  assert.equal(res.status, 201);
  assert.equal(res.body.check.firstMistake, 1);
  assert.equal(res.body.check.steps[1].note, 'Subtract 3, do not add: 2x = 8.');
  assert.equal(res.body.check.correctAnswer, 'x = 4');
  const call = f.calls.at(-1);
  assert.deepEqual(call.body.input.at(-1).content[0], { type: 'image', data: PNG.toString('base64'), mime_type: 'image/png' });
  assert.equal(await Upload.countDocuments({ _id: up.upload.id }), 0);
  assert.equal((await t.api('POST', '/api/learn/check-solution', { token, body: { imageId: up.upload.id } })).body.error.code, 'image_not_found');
  assert.equal((await t.api('GET', '/api/learn/checks', { token })).body.checks.length, 1);
});

test('Pomodoro: sessions add up per day with a streak', async () => {
  const { token } = await signUp();
  await t.api('POST', '/api/learn/focus', { token, body: { minutes: 25, label: 'Physics' } });
  await t.api('POST', '/api/learn/focus', { token, body: { minutes: 25 } });
  assert.equal((await t.api('POST', '/api/learn/focus', { token, body: { minutes: 0 } })).status, 400);
  const stats = (await t.api('GET', '/api/learn/focus', { token })).body;
  assert.deepEqual(stats.today, { minutes: 50, sessions: 2 });
  assert.equal(stats.week.length, 7);
  assert.equal(stats.week[6].minutes, 50);
  assert.equal(stats.streak, 1);
});
