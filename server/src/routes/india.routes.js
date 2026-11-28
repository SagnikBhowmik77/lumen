// /api/india: phase T, built for India (signed in).
//   Schemes: GET /schemes/options · POST /schemes/find {answers} · POST /schemes/explain {ids, language, answers}
//   Form helper: POST /forms {uploadId, language} · GET /forms
//   Farmer: POST /farmer/crop {uploadId, language, crop} · GET /farmer/crops · GET /farmer/status
//     GET /farmer/weather?place= · GET /farmer/mandi?state=&district=&commodity=
//   Photo guides (forms and crops): DELETE /guides/:id
//   Letters: POST /letters · GET /letters · PATCH /letters/:id · DELETE /letters/:id
//   Calendar: GET /holidays?from=&to= · GET /reminders · POST /reminders · DELETE /reminders/:id
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import { LETTER_KINDS } from '../models/index.js';
import { STATES } from '../data/schemes.js';
import * as india from '../services/india.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const language = z.enum(['en', 'bn', 'hi']).default('en');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const answers = z.object({
  state: z.enum(STATES),
  area: z.enum(['rural', 'urban']),
  age: z.number().int().min(0).max(120),
  gender: z.enum(['female', 'male', 'other']),
  occupation: z.enum(['farmer', 'student', 'business', 'vendor', 'artisan', 'worker', 'salaried', 'unemployed', 'homemaker', 'retired']),
  income: z.enum(['lt1', '1to3', '3to6', '6to9', 'gt9']),
  category: z.enum(['general', 'obc', 'sc', 'st']).default('general'),
  disability: z.boolean().default(false),
  widow: z.boolean().default(false),
  daughterUnder10: z.boolean().default(false),
  pregnant: z.boolean().default(false),
  ownsHouse: z.boolean().default(false),
  taxPayer: z.boolean().default(false),
  bankAccount: z.boolean().default(true),
});

export function indiaRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  const aiLimit = createAiLimiter();

  const schemes = requireFeature('scheme_finder');
  router.get('/schemes/options', schemes, (req, res) => res.json(india.schemeOptions()));
  router.post('/schemes/find', schemes, validate({ body: z.object({ answers }) }), track('scheme_finder'), async (req, res) => res.json(await india.findSchemes(req.valid.body.answers)));
  router.post('/schemes/explain', schemes, aiLimit, validate({ body: z.object({ ids: z.array(z.string().max(40)).min(1).max(12), language, answers }) }),
    async (req, res) => res.json(await india.explainSchemes(req.user, req.valid.body)));

  const forms = requireFeature('form_helper');
  router.post('/forms', forms, aiLimit, validate({ body: z.object({ uploadId: objectId, language }) }), track('form_helper'),
    async (req, res) => res.status(201).json({ guide: await india.explainForm(req.user, req.valid.body) }));
  router.get('/forms', forms, async (req, res) => res.json({ guides: await india.listGuides(req.user, 'form') }));
  router.delete('/guides/:id', id, async (req, res) => { await india.deleteGuide(req.user, req.valid.params.id); res.status(204).end(); });

  const farmer = requireFeature('farmer_mode');
  router.get('/farmer/status', farmer, (req, res) => res.json({ mandi: india.mandiConfigured(), helpline: india.KISAN_CALL_CENTRE }));
  router.post('/farmer/crop', farmer, aiLimit, validate({ body: z.object({ uploadId: objectId, language, crop: z.string().trim().max(60).default('') }) }), track('crop_doctor'),
    async (req, res) => res.status(201).json({ guide: await india.cropDoctor(req.user, req.valid.body) }));
  router.get('/farmer/crops', farmer, async (req, res) => res.json({ guides: await india.listGuides(req.user, 'crop') }));
  router.get('/farmer/weather', farmer, validate({ query: z.object({ place: z.string().trim().min(2).max(80) }) }),
    async (req, res) => res.json(await india.farmWeather(req.valid.query.place)));
  router.get('/farmer/mandi', farmer, validate({ query: z.object({ state: z.enum(STATES), district: z.string().trim().max(60).default(''), commodity: z.string().trim().max(60).default('') }) }),
    async (req, res) => res.json(await india.mandiPrices(req.valid.query)));

  const letters = requireFeature('letter_writer');
  router.post('/letters', letters, aiLimit, validate({ body: z.object({
    kind: z.enum(LETTER_KINDS), language, to: z.string().trim().min(2).max(300), subject: z.string().trim().max(200).default(''),
    facts: z.string().trim().min(10).max(3000), fromName: z.string().trim().max(100).default(''), fromAddress: z.string().trim().max(300).default(''), place: z.string().trim().max(80).default(''),
  }) }), track('letter_writer'), async (req, res) => res.status(201).json({ letter: await india.draftLetter(req.user, req.valid.body) }));
  router.get('/letters', letters, async (req, res) => res.json({ letters: await india.listLetters(req.user) }));
  router.patch('/letters/:id', letters, id, validate({ body: z.object({ title: z.string().trim().min(1).max(150), body: z.string().max(19_000) }).partial() }),
    async (req, res) => res.json({ letter: await india.updateLetter(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/letters/:id', letters, id, async (req, res) => { await india.deleteLetter(req.user, req.valid.params.id); res.status(204).end(); });

  const cal = requireFeature('india_calendar');
  router.get('/holidays', cal, validate({ query: z.object({ from: day.optional(), to: day.optional() }) }), async (req, res) => res.json(await india.holidays(req.valid.query)));
  router.get('/reminders', cal, async (req, res) => res.json({ reminders: await india.listReminders(req.user) }));
  router.post('/reminders', cal, validate({ body: z.object({
    kind: z.enum(['festival', 'exam']), title: z.string().trim().min(1).max(120), date: day, daysBefore: z.array(z.number().int().min(0).max(30)).min(1).max(4).default([1]),
  }) }), track('india_reminder'), async (req, res) => res.status(201).json({ reminder: await india.addReminder(req.user, req.valid.body) }));
  router.delete('/reminders/:id', cal, id, async (req, res) => { await india.removeReminder(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}
