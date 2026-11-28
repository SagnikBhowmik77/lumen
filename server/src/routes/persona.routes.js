import { Router } from 'express';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import * as ctrl from '../controllers/personal.controller.js';
import { builtInParams, createPersonaSchema, idParams, updatePersonaSchema } from '../schemas/personal.schemas.js';
import { requireAuthConfigured } from './auth.routes.js';
import { z } from 'zod';
import { track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import * as modes from '../services/modes.service.js';

const tokenParams = z.object({ token: z.string().regex(/^[\w-]{16}$/, 'Not a persona link') });

// /api/personas: my personas, plus the built-in ones I can add.
export function personaRouter() {
  const router = Router();
  // Phase G: anyone with the link can look at a shared persona (sign-in needed to add it).
  router.get('/shared/:token', requireDb, validate({ params: tokenParams }), async (req, res) => res.json(await modes.viewSharedPersona(req.valid.params.token)));
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.post('/shared/:token/copy', validate({ params: tokenParams }), track('persona_copy'),
    async (req, res) => res.status(201).json(await modes.copySharedPersona(req.user, req.valid.params.token)));
  router.post('/:id/share', validate({ params: idParams }), requireFeature('persona_sharing'), track('persona_share'),
    async (req, res) => res.json(await modes.sharePersona(req.user, req.valid.params.id)));
  router.delete('/:id/share', validate({ params: idParams }), async (req, res) => { await modes.unsharePersona(req.user, req.valid.params.id); res.status(204).end(); });
  router.get('/', ctrl.listPersonas);
  router.post('/', validate({ body: createPersonaSchema }), ctrl.createPersona);
  router.post('/built-in/:key', validate({ params: builtInParams }), ctrl.addBuiltIn);
  router.patch('/:id', validate({ params: idParams, body: updatePersonaSchema }), ctrl.updatePersona);
  router.delete('/:id', validate({ params: idParams }), ctrl.deletePersona);
  return router;
}
