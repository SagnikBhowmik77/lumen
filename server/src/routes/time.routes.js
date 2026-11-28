// /api/time: phase I memory and time.
//   Reminders ("message me on Friday"): GET /reminders, POST /reminders {chatId?, text, deliverAt},
//     POST /reminders/parse {text} -> {when, text}, DELETE /reminders/:id
//   Letters to my future self: GET /letters, POST /letters {text, months 1|3|6|12}, GET /letters/:id (opens), DELETE /letters/:id
//   Daily digest: GET /digest, PUT /digest {enabled, hour}, POST /digest/now
//   Mood journal (private): GET /journal, POST /journal {mood 1-5, note, tags}, DELETE /journal/:id
// Memory conflicts and the memory timeline live under /api/memories (memory.routes.js).
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as time from '../services/time.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = z.object({ id: objectId });

export function timeRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  const ai = createAiLimiter();

  const rem = requireFeature('future_messages');
  router.get('/reminders', rem, async (req, res) => res.json({ reminders: await time.listFutureMessages(req.user) }));
  router.post('/reminders/parse', rem, ai, validate({ body: z.object({ text: z.string().trim().min(3).max(500) }) }),
    async (req, res) => res.json(await time.parseReminder(req.user, req.valid.body.text)));
  router.post('/reminders', rem, validate({ body: z.object({ chatId: objectId.nullable().optional(), text: z.string().trim().min(1).max(500), deliverAt: z.string().datetime({ offset: true }) }) }),
    track('future_message'), async (req, res) => res.status(201).json({ reminder: await time.createFutureMessage(req.user, req.valid.body) }));
  router.delete('/reminders/:id', rem, validate({ params: id }), async (req, res) => res.json({ reminder: await time.cancelFutureMessage(req.user, req.valid.params.id) }));

  const let_ = requireFeature('letters');
  router.get('/letters', let_, async (req, res) => res.json({ letters: await time.listLetters(req.user) }));
  router.post('/letters', let_, validate({ body: z.object({ text: z.string().trim().min(1).max(10_000), months: z.coerce.number().int() }) }), track('future_letter'),
    async (req, res) => res.status(201).json({ letter: await time.writeLetter(req.user, req.valid.body) }));
  router.get('/letters/:id', let_, validate({ params: id }), async (req, res) => res.json({ letter: await time.openLetter(req.user, req.valid.params.id) }));
  router.delete('/letters/:id', let_, validate({ params: id }), async (req, res) => { await time.deleteLetter(req.user, req.valid.params.id); res.status(204).end(); });

  const dig = requireFeature('daily_digest');
  router.get('/digest', dig, async (req, res) => res.json(await time.listDigests(req.user)));
  router.put('/digest', dig, validate({ body: z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23).default(8) }) }), track('daily_digest'),
    async (req, res) => res.json(await time.setDigest(req.user, req.valid.body)));
  router.post('/digest/now', dig, async (req, res) => {
    const built = await time.buildDigest(req.user._id);
    res.json({ digest: { day: built.digest.day, items: built.digest.items.map(({ icon, text, url }) => ({ icon, text, url })) } });
  });

  const jr = requireFeature('mood_journal');
  router.get('/journal', jr, async (req, res) => res.json(await time.journal(req.user)));
  router.post('/journal', jr, validate({ body: z.object({ mood: z.number().int().min(1).max(5), note: z.string().max(5000).optional(), tags: z.array(z.string().trim().max(30)).max(5).optional() }) }),
    track('mood_journal'), async (req, res) => res.status(201).json({ entry: await time.addJournalEntry(req.user, req.valid.body) }));
  router.delete('/journal/:id', jr, validate({ params: id }), async (req, res) => { await time.deleteJournalEntry(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}
