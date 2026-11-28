// /api/community: phase N (signed in).
//   Gallery: GET /gallery?sort=top|new&category&q · POST /gallery {title, text, category}
//     POST /gallery/:id/vote (toggle) · POST /gallery/:id/use · DELETE /gallery/:id (own)
//   GET /badges (checks for new ones) · GET /whats-new · POST /whats-new/seen
//   Ideas: GET /ideas?sort&status · POST /ideas {title, details} · POST /ideas/:id/vote (toggle)
//   Admin replies and status changes are under /api/admin/ideas/:id.
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import { IDEA_STATUSES } from '../models/index.js';
import * as community from '../services/community.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const CATEGORIES = ['study', 'work', 'writing', 'coding', 'fun', 'other'];

export function communityRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);

  const gallery = requireFeature('prompt_gallery');
  router.get('/gallery', gallery, validate({ query: z.object({ sort: z.enum(['top', 'new']).default('top'), category: z.enum(CATEGORIES).optional(), q: z.string().trim().max(100).optional() }) }),
    async (req, res) => res.json({ prompts: await community.listGallery(req.user, req.valid.query) }));
  router.post('/gallery', gallery, validate({ body: z.object({ title: z.string().trim().min(3).max(80), text: z.string().trim().min(10).max(2000), category: z.enum(CATEGORIES).default('other') }) }), track('gallery_publish'),
    async (req, res) => res.status(201).json({ prompt: await community.publishPrompt(req.user, req.valid.body) }));
  router.post('/gallery/:id/vote', gallery, id, async (req, res) => res.json({ prompt: await community.votePrompt(req.user, req.valid.params.id) }));
  router.post('/gallery/:id/use', gallery, id, track('gallery_use'), async (req, res) => res.json({ prompt: await community.usePrompt(req.user, req.valid.params.id) }));
  router.delete('/gallery/:id', gallery, id, async (req, res) => { await community.removePrompt(req.user, req.valid.params.id); res.status(204).end(); });

  router.get('/badges', requireFeature('badges'), async (req, res) => res.json(await community.badgesFor(req.user)));

  router.get('/whats-new', requireFeature('whats_new'), async (req, res) => res.json(await community.whatsNew(req.user)));
  router.post('/whats-new/seen', requireFeature('whats_new'), async (req, res) => { await community.markWhatsNewSeen(req.user); res.status(204).end(); });

  const ideas = requireFeature('feature_board');
  router.get('/ideas', ideas, validate({ query: z.object({ sort: z.enum(['top', 'new']).default('top'), status: z.enum(IDEA_STATUSES).optional() }) }),
    async (req, res) => res.json({ ideas: await community.listIdeas(req.user, req.valid.query) }));
  router.post('/ideas', ideas, validate({ body: z.object({ title: z.string().trim().min(5).max(120), details: z.string().trim().max(2000).default('') }) }), track('idea_post'),
    async (req, res) => res.status(201).json({ idea: await community.addIdea(req.user, req.valid.body) }));
  router.post('/ideas/:id/vote', ideas, id, async (req, res) => res.json({ idea: await community.voteIdea(req.user, req.valid.params.id) }));
  return router;
}
