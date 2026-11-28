import { Router } from 'express';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import * as ctrl from '../controllers/personal.controller.js';
import { idParams, memorySchema } from '../schemas/personal.schemas.js';
import { requireAuthConfigured } from './auth.routes.js';
import { z } from 'zod';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { memoryConflicts, memoryTimeline } from '../services/time.service.js';

// /api/memories: what Lumen remembers about me. Switch it off with PATCH /api/me/settings {memoryEnabled}.
export function memoryRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', ctrl.listMemories);
  // Phase I: does a new memory contradict saved ones? (nothing is changed), and the timeline.
  router.post('/check', createAiLimiter(), validate({ body: z.object({ text: z.string().trim().min(1).max(500) }) }),
    async (req, res) => res.json(await memoryConflicts(req.user, req.valid.body.text)));
  router.get('/timeline', requireFeature('memory_timeline'), async (req, res) => res.json(await memoryTimeline(req.user)));
  router.post('/', validate({ body: memorySchema }), ctrl.addMemory);
  router.delete('/', ctrl.clearMemories);
  router.patch('/:id', validate({ params: idParams, body: memorySchema }), ctrl.updateMemory);
  router.delete('/:id', validate({ params: idParams }), ctrl.deleteMemory);
  return router;
}
