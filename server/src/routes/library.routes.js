// Phase B routes for what people keep:
//   /api/bookmarks   GET list · POST { chatId, messageId, note? } · DELETE /:id · DELETE /by-message/:messageId
//   /api/prompts     GET { builtIns, mine } · POST · PATCH /:id · DELETE /:id   (slash commands)
//   /api/shares      GET /:token (public, no sign-in) · DELETE /:token (owner)
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { objectId } from '../schemas/auth.schemas.js';
import { requireFeature } from '../services/site.service.js';
import * as lib from '../services/library.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const idParams = z.object({ id: objectId });

export function bookmarkRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', async (req, res) => res.json(await lib.listBookmarks(req.user)));
  router.post('/', validate({ body: z.object({ chatId: objectId, messageId: objectId, note: z.string().trim().max(200).optional() }) }), track('bookmark'),
    async (req, res) => res.status(201).json({ bookmark: await lib.addBookmark(req.user, req.valid.body) }));
  router.delete('/by-message/:messageId', validate({ params: z.object({ messageId: objectId }) }), async (req, res) => {
    await lib.removeBookmark(req.user, { messageId: req.valid.params.messageId });
    res.status(204).end();
  });
  router.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await lib.removeBookmark(req.user, { id: req.valid.params.id });
    res.status(204).end();
  });
  return router;
}

const command = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,23}$/, '2–24 letters, numbers or dashes, e.g. exam-notes');
const promptBody = z.object({
  command,
  title: z.string().trim().min(1, 'Give it a name').max(60),
  text: z.string().trim().min(1, 'Write the prompt').max(4000),
});

export function promptRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', async (req, res) => res.json(await lib.listPrompts(req.user)));
  router.post('/', validate({ body: promptBody }), async (req, res) => res.status(201).json({ prompt: await lib.createPrompt(req.user, req.valid.body) }));
  router.patch('/:id', validate({ params: idParams, body: promptBody.partial().refine((b) => Object.keys(b).length > 0, 'Send at least one change') }),
    async (req, res) => res.json({ prompt: await lib.updatePrompt(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/:id', validate({ params: idParams }), async (req, res) => {
    await lib.deletePrompt(req.user, req.valid.params.id);
    res.status(204).end();
  });
  return router;
}

const tokenParams = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{20,40}$/, 'Not a valid share link') });

export function shareRouter() {
  const router = Router();
  router.use(requireDb);
  // Public: anyone with the link can read the snapshot.
  router.get('/:token', validate({ params: tokenParams }), async (req, res) => {
    res.set('cache-control', 'no-store');
    res.set('x-robots-tag', 'noindex');
    res.json({ share: await lib.publicShare(req.valid.params.token) });
  });
  router.delete('/:token', requireAuthConfigured, requireAuth, validate({ params: tokenParams }), async (req, res) => {
    await lib.deleteShare(req.user, req.valid.params.token);
    res.status(204).end();
  });
  return router;
}
