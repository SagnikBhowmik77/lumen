// /api/learn: phase H learning tools.
//   GET  /summary                             cards/words due, today's focus minutes, streak
//   POST /notes {chatId|documentId}           notes + to-dos      GET /notes   PATCH /notes/:id/todos/:index {done}   DELETE /notes/:id
//   POST /decks {chatId|documentId, count}    flashcards          GET /decks   GET /decks/:id   DELETE /decks/:id
//   GET  /review                              everything due now
//   POST /decks/:id/cards/:cardId/review {result: again|good}     (1, 3, 7 days, then learned)
//   POST /quizzes {chatId|documentId, count, difficulty}          GET /quizzes  GET /quizzes/:id  POST /quizzes/:id/answers {answers}
//   POST /vocab {word, context}  GET /vocab  POST /vocab/:id/review {result}  DELETE /vocab/:id
//   POST /check-solution {imageId, question}  GET /checks
//   POST /focus {minutes, label}  GET /focus
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as learn from '../services/learning.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const from = z.object({ chatId: objectId.optional(), documentId: objectId.optional() })
  .refine((b) => Boolean(b.chatId) !== Boolean(b.documentId), 'Pick a chat or a file');
const id = z.object({ id: objectId });
const result = z.object({ result: z.enum(['again', 'good']) });

export function learningRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('learning'));
  const ai = createAiLimiter();

  router.get('/summary', async (req, res) => res.json(await learn.learnSummary(req.user)));

  router.get('/notes', async (req, res) => res.json({ notes: await learn.listNotes(req.user) }));
  router.post('/notes', ai, validate({ body: from }), track('make_notes'), async (req, res) => res.status(201).json({ note: await learn.makeNotes(req.user, req.valid.body) }));
  router.patch('/notes/:id/todos/:index', validate({ params: z.object({ id: objectId, index: z.coerce.number().int().min(0).max(100) }), body: z.object({ done: z.boolean() }) }),
    async (req, res) => res.json({ note: await learn.setTodo(req.user, req.valid.params.id, req.valid.params.index, req.valid.body.done) }));
  router.delete('/notes/:id', validate({ params: id }), async (req, res) => { await learn.deleteNote(req.user, req.valid.params.id); res.status(204).end(); });

  router.get('/decks', async (req, res) => res.json({ decks: await learn.listDecks(req.user) }));
  router.post('/decks', ai, validate({ body: from.and(z.object({ count: z.coerce.number().int().min(3).max(30).default(12) })) }), track('make_flashcards'),
    async (req, res) => res.status(201).json({ deck: await learn.makeDeck(req.user, req.valid.body, req.valid.body.count) }));
  router.get('/decks/:id', validate({ params: id }), async (req, res) => res.json({ deck: await learn.getDeck(req.user, req.valid.params.id) }));
  router.delete('/decks/:id', validate({ params: id }), async (req, res) => { await learn.deleteDeck(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/decks/:id/cards/:cardId/review', validate({ params: z.object({ id: objectId, cardId: objectId }), body: result }), track('flashcard_review'),
    async (req, res) => res.json(await learn.reviewCard(req.user, req.valid.params.id, req.valid.params.cardId, req.valid.body.result)));
  router.get('/review', async (req, res) => res.json(await learn.dueForReview(req.user)));

  router.get('/quizzes', async (req, res) => res.json({ quizzes: await learn.listQuizzes(req.user) }));
  router.post('/quizzes', ai, validate({ body: from.and(z.object({ count: z.coerce.number().int().min(3).max(15).default(5), difficulty: z.enum(['easy', 'medium', 'hard']).default('medium') })) }),
    track('quiz_me'), async (req, res) => res.status(201).json({ quiz: await learn.makeQuiz(req.user, req.valid.body, req.valid.body) }));
  router.get('/quizzes/:id', validate({ params: id }), async (req, res) => res.json({ quiz: await learn.getQuiz(req.user, req.valid.params.id) }));
  router.post('/quizzes/:id/answers', validate({ params: id, body: z.object({ answers: z.array(z.number().int().min(0).max(3)).min(1).max(15) }) }),
    async (req, res) => res.json(await learn.answerQuiz(req.user, req.valid.params.id, req.valid.body.answers)));
  router.delete('/quizzes/:id', validate({ params: id }), async (req, res) => { await learn.deleteQuiz(req.user, req.valid.params.id); res.status(204).end(); });

  router.get('/vocab', async (req, res) => res.json({ words: await learn.listWords(req.user) }));
  router.post('/vocab', ai, validate({ body: z.object({ word: z.string().trim().min(1).max(80), context: z.string().trim().max(300).optional() }) }), track('vocabulary_add'),
    async (req, res) => res.status(201).json({ word: await learn.addWord(req.user, req.valid.body) }));
  router.post('/vocab/:id/review', validate({ params: id, body: result }), async (req, res) => res.json({ word: await learn.reviewWord(req.user, req.valid.params.id, req.valid.body.result) }));
  router.delete('/vocab/:id', validate({ params: id }), async (req, res) => { await learn.deleteWord(req.user, req.valid.params.id); res.status(204).end(); });

  router.post('/check-solution', ai, validate({ body: z.object({ imageId: objectId, question: z.string().trim().max(800).optional() }) }), track('check_solution'),
    async (req, res) => res.status(201).json({ check: await learn.checkSolution(req.user, req.valid.body) }));
  router.get('/checks', async (req, res) => res.json({ checks: await learn.listChecks(req.user) }));

  router.post('/focus', validate({ body: z.object({ minutes: z.number().int().min(1).max(180), label: z.string().trim().max(80).optional() }) }), track('pomodoro'),
    async (req, res) => res.status(201).json({ session: await learn.logSession(req.user, req.valid.body) }));
  router.get('/focus', async (req, res) => res.json(await learn.focusStats(req.user)));
  return router;
}
