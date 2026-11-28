// /api/special: phase W, special modes for the whole account (one at a time).
//   GET  /                    { mode: off | kids | elderly | exam, since, kidsBy, pinSet, lockedUntil, exam, managed }
//   POST /kids                { pin } kids mode on (the PIN is needed to leave)
//   POST /kids/exit           { pin } or { password }
//   POST /elderly             simple mode on
//   POST /exam                { name, subject?, startsAt, minutes?, leaveAt?, topics?, language? } exam-day mode on
//   PATCH /exam/checklist/:index { done } · POST /exam/sheet (a one-page revision sheet, one message)
//   POST /stop                simple or exam-day mode off
//   GET /stories · POST /stories { about, name?, language?, minutes: 3 | 5 | 8 } · DELETE /stories/:id
// Mode changes answer { user, special } so the app can switch its look at once.
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as special from '../services/special.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const language = z.enum(['en', 'bn', 'hi']).default('en');
const iso = z.string().datetime({ offset: true });

export function specialRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  const aiLimit = createAiLimiter();
  const changed = async (res, user, status = 200) => res.status(status).json({ user, special: await special.status(user) });

  router.get('/', async (req, res) => res.json(await special.status(req.user)));
  router.post('/kids', requireFeature('kids_mode'), validate({ body: z.object({ pin: z.string().regex(/^\d{4,6}$/, 'Use 4 to 6 digits') }) }), track('kids_mode'),
    async (req, res) => changed(res, await special.startKids(req.user, req.valid.body)));
  router.post('/kids/exit', validate({ body: z.object({ pin: z.string().max(6).optional(), password: z.string().max(200).optional() }).refine((b) => b.pin || b.password, 'Enter the PIN or the account password') }),
    async (req, res) => changed(res, await special.exitKids(req.user, req.valid.body)));
  router.post('/elderly', requireFeature('simple_mode'), track('simple_mode'), async (req, res) => changed(res, await special.startElderly(req.user)));
  router.post('/exam', requireFeature('exam_day'), validate({ body: z.object({
    name: z.string().trim().min(2).max(100), subject: z.string().trim().max(100).default(''), startsAt: iso,
    minutes: z.number().int().min(30).max(360).default(180), leaveAt: iso.nullable().default(null),
    topics: z.array(z.string().trim().max(120)).max(20).default([]), language,
  }) }), track('exam_day'), async (req, res) => {
    const r = await special.planExam(req.user, req.valid.body);
    res.status(201).json({ user: r.user, special: await special.status(r.user) });
  });
  router.patch('/exam/checklist/:index', validate({ params: z.object({ index: z.coerce.number().int().min(0).max(30) }), body: z.object({ done: z.boolean() }) }),
    async (req, res) => res.json({ exam: await special.tickChecklist(req.user, req.valid.params.index, req.valid.body.done) }));
  router.post('/exam/sheet', requireFeature('exam_day'), aiLimit, async (req, res) => res.json({ exam: await special.revisionSheet(req.user) }));
  router.post('/stop', async (req, res) => changed(res, await special.stop(req.user)));

  const stories = requireFeature('bedtime_stories');
  router.get('/stories', stories, async (req, res) => res.json({ stories: await special.listStories(req.user) }));
  router.post('/stories', stories, aiLimit, validate({ body: z.object({
    about: z.string().trim().min(3).max(200), name: z.string().trim().max(40).default(''), language, minutes: z.union([z.literal(3), z.literal(5), z.literal(8)]).default(5),
  }) }), track('bedtime_story'), async (req, res) => res.status(201).json({ story: await special.bedtimeStory(req.user, req.valid.body) }));
  router.delete('/stories/:id', stories, validate({ params: z.object({ id: objectId }) }), async (req, res) => { await special.deleteStory(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}
