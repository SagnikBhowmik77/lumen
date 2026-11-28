// /api/brain: phase Q, the second brain (signed in).
//   GET  /status                         how many of my questions are searchable, items, folders
//   POST /index                          make my older questions searchable (60 at a time)
//   GET  /search?q=&days=                my past questions by meaning, with the answers they got
//   POST /answer {q, days?}              one answer written from those (cites the chats)
//   POST /similar {text}                 "You asked this before" (a very close earlier question)
//   GET  /related/:chatId                chats on the same topic
//   Knowledge base: GET /knowledge?q= · POST /knowledge {kind, title, text, url, tags, useInAnswers}
//     PATCH /knowledge/:id · DELETE /knowledge/:id
//   Smart folders: GET /folders · POST /folders · PATCH /folders/:id · DELETE /folders/:id
//     GET /folders/:id/chats
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as brain from '../services/brain.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const tagList = z.array(z.string().trim().toLowerCase().min(1).max(30)).max(10);
const tags = tagList.default([]);
const days = z.coerce.number().int().min(1).max(3650).optional();
const folderBody = z.object({
  name: z.string().trim().min(1).max(60), emoji: z.string().max(8).optional(), query: z.string().trim().max(200).default(''),
  tags, category: z.string().max(40).default(''), threshold: z.number().min(0.3).max(0.95).optional(),
});

export function brainRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  // Each of these may spend one embedding request (search, similar, folders) or one AI reply (answer).
  const aiLimit = createAiLimiter();
  const search = requireFeature('brain_search');

  router.get('/status', async (req, res) => res.json(await brain.brainStatus(req.user)));
  router.post('/index', search, aiLimit, async (req, res) => res.json({ indexed: await brain.indexQuestions(req.user._id) }));
  router.get('/search', search, aiLimit, validate({ query: z.object({ q: z.string().trim().min(2).max(500), days }) }), track('brain_search'),
    async (req, res) => res.json({ results: await brain.searchPast(req.user, req.valid.query) }));
  router.post('/answer', search, aiLimit, validate({ body: z.object({ q: z.string().trim().min(2).max(500), days }) }), track('brain_answer'),
    async (req, res) => res.json(await brain.answerFromPast(req.user, req.valid.body)));
  router.post('/similar', requireFeature('asked_before'), aiLimit, validate({ body: z.object({ text: z.string().trim().min(8).max(4000) }) }),
    async (req, res) => res.json(await brain.similarBefore(req.user, req.valid.body)));
  router.get('/related/:id', requireFeature('related_chats'), id, async (req, res) => res.json({ chats: await brain.relatedChats(req.user, req.valid.params.id) }));

  const kb = requireFeature('knowledge_base');
  router.get('/knowledge', kb, validate({ query: z.object({ q: z.string().trim().max(100).optional() }) }), async (req, res) => res.json({ items: await brain.listKnowledge(req.user, req.valid.query) }));
  router.post('/knowledge', kb, aiLimit, validate({ body: z.object({
    kind: z.enum(['note', 'snippet', 'link']), title: z.string().trim().max(120).default(''), text: z.string().trim().max(8000).default(''),
    url: z.string().trim().max(500).default(''), tags, useInAnswers: z.boolean().default(true),
  }) }), track('knowledge_add'), async (req, res) => res.status(201).json({ item: await brain.addKnowledge(req.user, req.valid.body) }));
  router.patch('/knowledge/:id', kb, id, validate({ body: z.object({ title: z.string().trim().min(1).max(120), text: z.string().trim().max(8000), tags: tagList, useInAnswers: z.boolean() }).partial() }), // no default: zod keeps it inside .partial() (it wiped tags on every toggle)
    async (req, res) => res.json({ item: await brain.updateKnowledge(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/knowledge/:id', kb, id, async (req, res) => { await brain.removeKnowledge(req.user, req.valid.params.id); res.status(204).end(); });

  const folders = requireFeature('smart_folders');
  router.get('/folders', folders, async (req, res) => res.json({ folders: await brain.listFolders(req.user) }));
  router.post('/folders', folders, aiLimit, validate({ body: folderBody }), track('smart_folder'), async (req, res) => res.status(201).json({ folder: await brain.saveFolder(req.user, null, req.valid.body) }));
  router.patch('/folders/:id', folders, aiLimit, id, validate({ body: folderBody }), async (req, res) => res.json({ folder: await brain.saveFolder(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/folders/:id', folders, id, async (req, res) => { await brain.removeFolder(req.user, req.valid.params.id); res.status(204).end(); });
  router.get('/folders/:id/chats', folders, id, async (req, res) => res.json(await brain.folderChats(req.user, req.valid.params.id)));
  return router;
}
