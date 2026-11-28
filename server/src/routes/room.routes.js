import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as ctrl from '../controllers/room.controller.js';
import { requireAuthConfigured } from './auth.routes.js';

export const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,64}$/, 'Not a valid invite link') });
export const memberParams = z.object({ id: objectId, userId: objectId });

// /api/rooms: opening and accepting invite links. (Managing a room lives under /api/chats/:id/room.)
export function roomRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/invite/:token', validate({ params: tokenParams }), ctrl.preview);
  router.post('/join/:token', requireFeature('rooms'), validate({ params: tokenParams }), track('room_join'), ctrl.join);
  return router;
}
