// /api/bridges: phase N, chatting with Lumen from Telegram and WhatsApp.
//   Signed in: GET / (status and links) · POST /:provider/code · DELETE /links/:id
//   Webhooks (called by Telegram / Meta, not by people; each checks its own secret):
//   POST /telegram/webhook · GET + POST /whatsapp/webhook
// Both stay off (404 on the webhooks, "not set up" in Settings) until their keys are set.
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { isEnabled } from '../services/site.service.js';
import { HttpError } from '../errors.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as bridges from '../services/bridges.service.js';
import { requireAuthConfigured } from './auth.routes.js';

export function bridgesRouter() {
  const router = Router();

  // Answered at once (the apps retry slow webhooks); the reply is sent when it is ready.
  router.post('/telegram/webhook', requireDb, (req, res) => {
    bridges.telegramUpdate(req.headers, req.body).catch(() => {});
    res.json({ ok: true });
  });
  router.get('/whatsapp/webhook', (req, res) => res.type('text/plain').send(bridges.whatsappVerify(req.query)));
  router.post('/whatsapp/webhook', requireDb, (req, res) => {
    bridges.whatsappUpdate(req.headers, req.rawBody, req.body).catch(() => {});
    res.json({ ok: true });
  });

  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', async (req, res) => res.json(await bridges.bridgeStatus(req.user)));
  router.post('/:provider/code', validate({ params: z.object({ provider: z.enum(['telegram', 'whatsapp']) }) }), async (req, res) => {
    const { provider } = req.valid.params;
    if (!(await isEnabled(req.user, `${provider}_bridge`))) throw new HttpError(403, 'feature_off', 'This is not available right now');
    res.status(201).json(await bridges.linkCode(req.user, provider));
  });
  router.delete('/links/:id', validate({ params: z.object({ id: objectId }) }), async (req, res) => { await bridges.unlink(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}
