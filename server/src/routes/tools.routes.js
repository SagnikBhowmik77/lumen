// Phase D routes for live data cards and polls in replies:
//   GET  /api/tools/weather?city=Kolkata
//   GET  /api/tools/currency?from=USD&to=INR&amount=100
//   GET  /api/tools/cricket
//   GET  /api/chats/:id/messages/:messageId/polls/:index         (mounted from chat.routes)
//   POST /api/chats/:id/messages/:messageId/polls/:index/vote    { option } (same option again = take it back)
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as tools from '../services/tools.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const code = z.string().trim().regex(/^[A-Za-z]{3}$/, 'A 3-letter currency code, e.g. INR');

export function toolsRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('live_cards'));
  router.get('/weather', validate({ query: z.object({ city: z.string().trim().min(2).max(80) }) }), track('weather_card'),
    async (req, res) => res.json(await tools.weather(req.valid.query.city)));
  router.get('/currency', validate({ query: z.object({ from: code, to: code, amount: z.coerce.number().positive().max(1e12).default(1) }) }), track('currency_card'),
    async (req, res) => res.json(await tools.currency(req.valid.query.from, req.valid.query.to, req.valid.query.amount)));
  router.get('/cricket', track('cricket_card'), async (_req, res) => res.json(await tools.cricket()));
  return router;
}

export const pollParams = z.object({ id: objectId, messageId: objectId, index: z.coerce.number().int().min(0).max(20) });
export const voteSchema = z.object({ option: z.number().int().min(0).max(9).nullable() });
