// Phase V: games.
// /api/chats/:id/games (group rooms only; everyone in the room sees changes live as 'room:game'):
//   GET  /                     { game: the live game or null, kinds }
//   POST /                     { kind, topic?, language?, rounds?, seconds? } start one (one at a time)
//   GET  /leaderboard          points across this room's finished games, and the last few games
//   POST /:gameId/move         { choice } quiz · { text } riddles, word chain, Antakshari, 20 Questions,
//                              Dungeon Master · { authorId } guess who said it
//   POST /:gameId/action       { action: hint | skip | lumen | continue }
//   POST /:gameId/end          the starter or the room host
// /api/play (the daily challenge, for everyone):
//   GET /daily?language=en|bn|hi · POST /daily/answer { choice, language } · GET /daily/leaderboard
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import { GAME_KINDS } from '../models/index.js';
import * as games from '../services/games.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const language = z.enum(['en', 'bn', 'hi']).default('en');

export function roomGamesRouter() {
  const router = Router({ mergeParams: true });
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('games'));
  const aiLimit = createAiLimiter();
  const chat = validate({ params: z.object({ id: objectId }) });
  const game = validate({ params: z.object({ id: objectId, gameId: objectId }) });

  router.get('/', chat, async (req, res) => res.json({
    game: await games.currentGame(req.user, req.valid.params.id),
    kinds: Object.entries(games.GAMES).map(([kind, g]) => ({ kind, label: g.label, ai: g.ai })),
  }));
  router.post('/', chat, aiLimit, validate({ body: z.object({
    kind: z.enum(GAME_KINDS), topic: z.string().trim().max(120).default(''), language,
    rounds: z.number().int().min(3).max(15).optional(), seconds: z.number().int().min(10).max(90).optional(),
  }) }), track('game_start'), async (req, res) => res.status(201).json({ game: await games.startGame(req.user, req.valid.params.id, req.valid.body) }));
  router.get('/leaderboard', chat, async (req, res) => res.json(await games.roomLeaderboard(req.user, req.valid.params.id)));
  router.post('/:gameId/move', game, validate({ body: z.object({
    choice: z.number().int().min(0).max(3).optional(), text: z.string().trim().min(1).max(300).optional(), authorId: objectId.optional(),
  }) }), async (req, res) => res.json(await games.move(req.user, req.valid.params.id, req.valid.params.gameId, req.valid.body)));
  router.post('/:gameId/action', game, aiLimit, validate({ body: z.object({ action: z.enum(['hint', 'skip', 'lumen', 'continue']) }) }),
    async (req, res) => res.json(await games.action(req.user, req.valid.params.id, req.valid.params.gameId, req.valid.body.action)));
  router.post('/:gameId/end', game, async (req, res) => res.json({ game: await games.endGame(req.user, req.valid.params.id, req.valid.params.gameId) }));
  return router;
}

export function playRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('daily_challenge'));
  const aiLimit = createAiLimiter();
  router.get('/daily', aiLimit, validate({ query: z.object({ language }) }), track('daily_challenge'), async (req, res) => res.json(await games.getDaily(req.user, req.valid.query.language)));
  router.post('/daily/answer', validate({ body: z.object({ choice: z.number().int().min(0).max(3), language }) }), async (req, res) => res.json(await games.answerDaily(req.user, req.valid.body)));
  router.get('/daily/leaderboard', async (req, res) => res.json(await games.dailyLeaderboard(req.user)));
  return router;
}
