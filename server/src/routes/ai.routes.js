import { Router } from 'express';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import * as ctrl from '../controllers/ai.controller.js';
import { askSchema } from '../schemas/ai.schemas.js';
import { requireAuthConfigured } from './auth.routes.js';
import { z } from 'zod';
import { track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { improvePrompt } from '../services/extras.service.js';
import { personaDuel } from '../services/modes.service.js';

// /api/ai: status, today's usage, and one-off questions.
export function aiRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/status', ctrl.status);
  router.get('/options', ctrl.options);
  router.get('/usage', ctrl.usage);
  router.post('/ask', createAiLimiter(), validate({ body: askSchema }), ctrl.ask);
  // ✨ Improve: a clearer version of what the person is about to send (not counted in the daily limit).
  router.post('/improve', requireFeature('prompt_coach'), createAiLimiter(), validate({ body: z.object({ text: z.string().trim().min(3, 'Type a bit more first').max(4000) }) }),
    track('prompt_coach'), async (req, res) => res.json(await improvePrompt(req.user, req.valid.body.text)));
  // Phase G: the same question to two personas ('' = Lumen itself, 'builtin:<key>', or my persona's id).
  const ref = z.string().trim().max(40).regex(/^(|builtin:[a-z]+|[a-f\d]{24})$/, 'Pick a persona');
  router.post('/duel', requireFeature('persona_duel'), createAiLimiter(), track('persona_duel'),
    validate({ body: z.object({ question: z.string().trim().min(2).max(4000), a: ref, b: ref }) }),
    async (req, res) => res.json(await personaDuel(req.user, req.valid.body)));
  return router;
}
