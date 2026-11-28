// /api/quota: phase K free-quota features.
//   GET    /credits            earned messages: balance, how to earn more, referral code, history
//   POST   /queue {chatId, content}   send this when the limit / free AI quota resets
//   GET    /queue?chatId=      my queued questions
//   DELETE /queue/:id          take one out of the queue
// Low-quota mode and sharing answers are settings: PATCH /api/me/settings { lowQuota, shareAnswers }.
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as credits from '../services/credits.service.js';
import { requireAuthConfigured } from './auth.routes.js';

export function quotaRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/credits', requireFeature('earn_messages'), async (req, res) => res.json(await credits.creditsView(req.user)));
  router.post('/queue', requireFeature('send_at_reset'), validate({ body: z.object({ chatId: objectId, content: z.string().trim().min(1).max(8000) }) }), track('send_at_reset'),
    async (req, res) => res.status(201).json({ queued: await credits.queueQuestion(req.user, req.valid.body) }));
  router.get('/queue', requireFeature('send_at_reset'), validate({ query: z.object({ chatId: objectId.optional() }) }),
    async (req, res) => res.json({ queue: await credits.listQueue(req.user, req.valid.query) }));
  router.delete('/queue/:id', requireFeature('send_at_reset'), validate({ params: z.object({ id: objectId }) }),
    async (req, res) => res.json({ queued: await credits.cancelQueued(req.user, req.valid.params.id) }));
  return router;
}
