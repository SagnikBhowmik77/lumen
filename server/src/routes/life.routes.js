// /api/life: phase U, personal life tools (signed in). Amounts in requests are rupees; in answers, paise.
//   Money: POST /money/chat {text} · GET /money/expenses?month=YYYY-MM · POST /money/expenses
//     PATCH /money/expenses/:id · DELETE /money/expenses/:id · GET /money/summary?month=
//     PUT /money/budgets {category, amount (0 removes)} · GET /money/export?month= (CSV)
//   Habits: GET /habits · POST /habits · PATCH /habits/:id · DELETE /habits/:id · POST /habits/:id/check {date, done}
//   Trips: GET /trips · POST /trips · GET /trips/:id · DELETE /trips/:id
//   Gifts: POST /gifts
//   Medicines: GET /medicines · POST /medicines · PATCH /medicines/:id · DELETE /medicines/:id
//     GET /medicines/day?date= · POST /medicines/:id/taken {date, time, taken}
import { Router } from 'express';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import { EXPENSE_CATEGORIES } from '../models/index.js';
import * as life from '../services/life.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');
const month = validate({ query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).default(() => life.todayIST().slice(0, 7)) }) });
const language = z.enum(['en', 'bn', 'hi']).default('en');
const money = z.number().positive().max(10_000_000);
const expense = z.object({ amount: money, category: z.enum(EXPENSE_CATEGORIES).default('other'), note: z.string().trim().max(110).default(''), date: day.optional(), tripId: objectId.nullable().default(null) });
// PATCH bodies have no defaults: zod keeps .default() inside .partial(), which would wipe fields
// that were not sent (checked: {paused: true} came back with dose '' and remindAt null).
const expensePatch = z.object({ amount: money, category: z.enum(EXPENSE_CATEGORIES), note: z.string().trim().max(110), date: day }).partial();

export function lifeRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  const aiLimit = createAiLimiter();

  const m = requireFeature('expenses');
  router.post('/money/chat', m, aiLimit, validate({ body: z.object({ text: z.string().trim().min(1).max(400) }) }), track('money_chat'), async (req, res) => res.json(await life.moneyChat(req.user, req.valid.body)));
  router.get('/money/expenses', m, month, async (req, res) => res.json({ expenses: await life.listExpenses(req.user, req.valid.query) }));
  router.post('/money/expenses', m, validate({ body: expense }), async (req, res) => res.status(201).json({ expense: await life.addExpense(req.user, req.valid.body) }));
  router.patch('/money/expenses/:id', m, id, validate({ body: expensePatch }), async (req, res) => res.json({ expense: await life.updateExpense(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/money/expenses/:id', m, id, async (req, res) => { await life.deleteExpense(req.user, req.valid.params.id); res.status(204).end(); });
  router.get('/money/summary', m, month, async (req, res) => res.json(await life.moneySummary(req.user, req.valid.query)));
  router.put('/money/budgets', m, validate({ body: z.object({ category: z.enum(['total', ...EXPENSE_CATEGORIES]), amount: z.number().min(0).max(10_000_000) }) }),
    async (req, res) => res.json({ budget: await life.setBudget(req.user, req.valid.body) }));
  router.get('/money/export', m, month, async (req, res) => {
    res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="lumen-expenses-${req.valid.query.month}.csv"` });
    res.send(`﻿${await life.exportCsv(req.user, req.valid.query)}`);
  });

  const h = requireFeature('habits');
  const habit = z.object({ name: z.string().trim().min(1).max(60), emoji: z.string().trim().max(8).default('✅'), remindAt: time.nullable().default(null) });
  router.get('/habits', h, async (req, res) => res.json({ habits: await life.listHabits(req.user) }));
  router.post('/habits', h, validate({ body: habit }), track('habit_create'), async (req, res) => res.status(201).json({ habit: await life.createHabit(req.user, req.valid.body) }));
  router.patch('/habits/:id', h, id, validate({ body: z.object({ name: z.string().trim().min(1).max(60), emoji: z.string().trim().max(8), remindAt: time.nullable(), archived: z.boolean() }).partial() }), async (req, res) => res.json({ habit: await life.updateHabit(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/habits/:id', h, id, async (req, res) => { await life.deleteHabit(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/habits/:id/check', h, id, validate({ body: z.object({ date: day.optional(), done: z.boolean().default(true) }) }), async (req, res) => res.json({ habit: await life.checkHabit(req.user, req.valid.params.id, req.valid.body) }));

  const t = requireFeature('trips');
  router.get('/trips', t, async (req, res) => res.json({ trips: await life.listTrips(req.user) }));
  router.post('/trips', t, aiLimit, validate({ body: z.object({
    destination: z.string().trim().min(2).max(80), from: z.string().trim().max(80).default(''), startDate: day.nullable().default(null), days: z.number().int().min(1).max(21),
    people: z.number().int().min(1).max(20).default(1), budget: z.number().int().min(500).max(10_000_000), style: z.enum(['budget', 'comfort', 'luxury']).default('comfort'),
    interests: z.string().trim().max(200).default(''), language,
  }) }), track('trip_plan'), async (req, res) => res.status(201).json({ trip: await life.planTrip(req.user, req.valid.body) }));
  router.get('/trips/:id', t, id, async (req, res) => res.json({ trip: await life.getTrip(req.user, req.valid.params.id) }));
  router.delete('/trips/:id', t, id, async (req, res) => { await life.deleteTrip(req.user, req.valid.params.id); res.status(204).end(); });

  router.post('/gifts', requireFeature('gifts'), aiLimit, validate({ body: z.object({
    forWhom: z.string().trim().min(2).max(80), age: z.number().int().min(0).max(120).nullable().default(null), occasion: z.string().trim().min(2).max(80),
    interests: z.string().trim().max(200).default(''), min: z.number().int().min(0).max(1_000_000), max: z.number().int().min(50).max(1_000_000), language,
  }).refine((b) => b.max >= b.min, { message: 'The top of the budget is below the bottom', path: ['max'] }) }), track('gift_ideas'),
  async (req, res) => res.json(await life.giftIdeas(req.user, req.valid.body)));

  const med = requireFeature('medicines');
  const medicine = z.object({
    name: z.string().trim().min(1).max(80), dose: z.string().trim().max(80).default(''), times: z.array(time).min(1).max(6),
    startDate: day.optional(), endDate: day.nullable().default(null), notes: z.string().trim().max(200).default(''),
  });
  router.get('/medicines', med, async (req, res) => res.json({ medicines: await life.listMedicines(req.user), note: life.MEDICINE_NOTE }));
  router.post('/medicines', med, validate({ body: medicine }), track('medicine_add'), async (req, res) => res.status(201).json({ medicine: await life.addMedicine(req.user, req.valid.body) }));
  router.patch('/medicines/:id', med, id, validate({ body: z.object({
    name: z.string().trim().min(1).max(80), dose: z.string().trim().max(80), times: z.array(time).min(1).max(6), startDate: day, endDate: day.nullable(),
    notes: z.string().trim().max(200), paused: z.boolean(),
  }).partial() }), async (req, res) => res.json({ medicine: await life.updateMedicine(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/medicines/:id', med, id, async (req, res) => { await life.deleteMedicine(req.user, req.valid.params.id); res.status(204).end(); });
  router.get('/medicines/day', med, validate({ query: z.object({ date: day.optional() }) }), async (req, res) => res.json(await life.medicineDay(req.user, req.valid.query)));
  router.post('/medicines/:id/taken', med, id, validate({ body: z.object({ date: day, time, taken: z.boolean().default(true) }) }), async (req, res) => res.json(await life.markTaken(req.user, req.valid.params.id, req.valid.body)));
  return router;
}
