import { Router } from 'express';
import { z } from 'zod';
import { RATINGS, ROLES } from '../models/index.js';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAdmin, requireAuth } from '../middleware/requireAuth.js';
import { objectId } from '../schemas/auth.schemas.js';
import * as ctrl from '../controllers/admin.controller.js';
import { requireAuthConfigured } from './auth.routes.js';
import { ANNOUNCEMENT_LEVELS, FLAG_MODES, IDEA_STATUSES, SEGMENTS } from '../models/index.js';
import { createAiLimiter } from '../middleware/rateLimits.js';
import { adminSite, updateSite } from '../services/site.service.js';
import { featureStats } from '../services/featureUsage.service.js';
import { jobSummary } from '../services/jobs.service.js';
import { disconnectNonAdmins } from '../realtime.js';
import { CATEGORIES, TONES } from '../models/index.js';

// Phase Z2: what admins may change at runtime. null resets a section to the defaults.
const modelId = z.string().trim().regex(/^[a-z0-9][a-z0-9.-]{1,60}$/, 'Use a Gemini model id like gemini-3.6-flash');
const int = (min, max) => z.number().int().min(min).max(max);
const template = z.object({ subject: z.string().trim().min(1).max(150), body: z.string().trim().min(10).max(5000) }).strict();
const legalPage = z.object({ title: z.string().trim().min(1).max(80), body: z.string().trim().min(50, 'Write at least a few sentences').max(30000) }).strict();
const runtimeBody = z.object({
  prompt: z.object({ houseRules: z.string().trim().max(2000) }).strict().nullable(),
  models: z.object({ chat: modelId, fast: modelId, fallbacks: z.array(modelId).max(5) }).partial().strict().nullable(),
  limits: z.object({ daily: int(1, 1000), aiPerMinute: int(1, 300) }).partial().strict().nullable(),
  plans: z.object({ proDaily: int(1, 5000), schoolDaily: int(1, 5000), proPricePaise: int(100, 10_000_000), schoolSeatPaise: int(100, 10_000_000), periodDays: int(1, 366) }).partial().strict().nullable(),
  personas: z.array(z.object({
    key: z.string().trim().regex(/^[a-z0-9-]{2,30}$/, 'Use lowercase letters, digits and dashes'), name: z.string().trim().min(1).max(40), emoji: z.string().trim().max(8).default(''),
    tone: z.enum(TONES).default('neutral'), category: z.enum(CATEGORIES).default('general'), description: z.string().trim().max(120).default(''), instructions: z.string().trim().min(10).max(2000),
  }).strict()).min(1).max(12).refine((l) => new Set(l.map((p) => p.key)).size === l.length, 'Each persona needs its own key').nullable(),
  branding: z.object({ appName: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #E8890C').nullable(), logo: objectId.nullable() }).partial().strict().nullable(),
  legal: z.object({ ownerName: z.string().trim().max(100), contactEmail: z.union([z.email(), z.literal('')]) }).partial().strict().nullable(),
  pages: z.object({ privacy: legalPage, terms: legalPage }).partial().strict(),
  emails: z.object({ welcome: template, verify: template, reset: template, parent: template, loginAlert: template, deletion: template }).partial().strict(),
  moderation: z.object({
    blockedWords: z.array(z.string().trim().toLowerCase().min(2).max(40)).max(500), action: z.enum(['mask', 'block']),
    spamPerMinute: int(2, 60), repeatLimit: int(2, 20),
  }).partial().strict().nullable(),
}).partial().strict().refine((b) => Object.keys(b).length > 0, 'Send at least one section');

const siteUpdate = z.object({
  maintenance: z.object({ on: z.boolean(), message: z.string().trim().max(300) }).partial().strict(),
  announcement: z.object({ text: z.string().trim().max(300), level: z.enum(ANNOUNCEMENT_LEVELS) }).partial().strict(),
  flags: z.record(z.string().max(40), z.object({
    mode: z.enum(FLAG_MODES),
    users: z.array(objectId).max(500).default([]),
    percent: z.number().int().min(0).max(100).default(0),
  }).strict()),
}).partial().strict().refine((b) => Object.keys(b).length > 0, 'Send at least one change');

const page = z.coerce.number().int().min(1).default(1);
const overviewQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });
const usersQuery = z.object({ q: z.string().trim().max(100).optional(), page, limit: z.coerce.number().int().min(1).max(100).default(25) });
const feedbackQuery = z.object({ rating: z.enum(RATINGS).optional(), page, limit: z.coerce.number().int().min(1).max(100).default(25) });
const userUpdate = z.object({
  disabled: z.boolean(),
  dailyMessageLimit: z.number().int().min(0).max(10_000).nullable(),
  role: z.enum(ROLES),
}).partial().strict().refine((b) => Object.keys(b).length > 0, 'Send at least one change');

// /api/admin: admins only (ADMIN_EMAILS).
export function adminRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireAdmin);
  router.get('/overview', validate({ query: overviewQuery }), ctrl.overview);
  router.get('/users', validate({ query: usersQuery }), ctrl.users);
  router.patch('/users/:id', validate({ params: z.object({ id: objectId }), body: userUpdate }), ctrl.updateUser);
  router.get('/feedback', validate({ query: feedbackQuery }), ctrl.feedback);
  router.get('/site', async (_req, res) => res.json(await adminSite()));
  // Phase Z2: settings that change without a redeploy.
  router.get('/runtime', async (_req, res) => { const { adminRuntime } = await import('../services/runtime.service.js'); res.json(adminRuntime()); });
  router.patch('/runtime', validate({ body: runtimeBody }), async (req, res) => {
    const { updateRuntime } = await import('../services/runtime.service.js');
    res.json(await updateRuntime(req.user, req.valid.body));
  });
  // Phase L: reported replies.
  router.get('/reports', validate({ query: z.object({ status: z.enum(['open', 'resolved', 'dismissed', 'all']).default('open') }) }), async (req, res) => {
    const { listReports } = await import('../services/security.service.js');
    res.json({ reports: await listReports(req.valid.query) });
  });
  router.patch('/reports/:id', validate({ params: z.object({ id: objectId }), body: z.object({ status: z.enum(['open', 'resolved', 'dismissed']), adminNote: z.string().trim().max(1000).optional() }) }), async (req, res) => {
    const { resolveReport } = await import('../services/security.service.js');
    res.json({ report: await resolveReport(req.user, req.valid.params.id, req.valid.body) });
  });
  router.put('/site', validate({ body: siteUpdate }), async (req, res) => {
    const site = await updateSite(req.valid.body);
    // Maintenance on: everyone but admins is signed out of live connections at once.
    if (req.valid.body.maintenance?.on) await disconnectNonAdmins();
    res.json(site);
  });
  router.get('/features', validate({ query: overviewQuery }), async (req, res) => res.json(await featureStats(req.valid.query)));
  router.get('/jobs', async (_req, res) => res.json(await jobSummary()));
  // Phase N: feature ideas, "what's new" notes, gallery moderation, Telegram webhook.
  router.patch('/ideas/:id', validate({ params: z.object({ id: objectId }), body: z.object({ status: z.enum(IDEA_STATUSES), adminReply: z.string().trim().max(1000).default('') }) }), async (req, res) => {
    const { setIdeaStatus } = await import('../services/community.service.js');
    res.json({ idea: await setIdeaStatus(req.user, req.valid.params.id, req.valid.body) });
  });
  router.post('/whats-new', validate({ body: z.object({ title: z.string().trim().min(3).max(120), body: z.string().trim().max(2000).default('') }) }), async (req, res) => {
    const { publishWhatsNew } = await import('../services/community.service.js');
    res.status(201).json({ entry: await publishWhatsNew(req.valid.body) });
  });
  router.post('/gallery/:id/hide', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
    const { removePrompt } = await import('../services/community.service.js');
    await removePrompt(req.user, req.valid.params.id, { hide: true });
    res.status(204).end();
  });
  router.post('/bridges/telegram/setup', async (_req, res) => {
    const { setupTelegramWebhook } = await import('../services/bridges.service.js');
    res.json(await setupTelegramWebhook());
  });

  // Phase O: insights (👎 themes, quota forecast, retention), live rooms, prompt playground,
  // A/B tests, abuse alerts, journey replay, bulk announcements.
  const insights = () => import('../services/insights.service.js');
  const tools = () => import('../services/adminTools.service.js');
  const exps = () => import('../services/experiments.service.js');
  const byId = validate({ params: z.object({ id: objectId }) });
  router.post('/insights/downvotes', validate({ body: z.object({ days: z.number().int().min(1).max(90).default(30) }) }), async (req, res) => res.json(await (await insights()).clusterDownvotes(req.user, req.valid.body)));
  router.get('/insights/quota', async (_req, res) => res.json(await (await insights()).quotaForecast()));
  router.get('/insights/retention', async (_req, res) => res.json(await (await insights()).retention()));
  router.get('/rooms/live', async (_req, res) => res.json(await (await insights()).liveRooms()));
  router.get('/playground', async (_req, res) => res.json({ models: (await insights()).playgroundModels() }));
  router.post('/playground', createAiLimiter(), validate({ body: z.object({
    system: z.string().trim().min(1).max(8000), systemB: z.string().trim().max(8000).optional(),
    message: z.string().trim().min(1).max(4000), model: z.string().max(80).optional(),
  }) }), async (req, res) => res.json(await (await insights()).playground(req.user, req.valid.body)));

  router.get('/experiments', async (_req, res) => res.json({ experiments: await (await exps()).listExperiments() }));
  router.post('/experiments', validate({ body: z.object({
    name: z.string().trim().min(3).max(80), personaName: z.string().trim().max(60).default(''),
    variants: z.array(z.object({ label: z.string().trim().min(1).max(60), instruction: z.string().trim().max(1500).default('') })).min(2).max(3),
  }) }), async (req, res) => res.status(201).json({ experiment: await (await exps()).createExperiment(req.user, req.valid.body) }));
  router.get('/experiments/:id', byId, async (req, res) => res.json(await (await exps()).experimentResults(req.valid.params.id)));
  router.post('/experiments/:id/stop', byId, async (req, res) => res.json({ experiment: await (await exps()).stopExperiment(req.valid.params.id) }));

  router.get('/abuse', validate({ query: z.object({ status: z.enum(['open', 'resolved', 'dismissed', 'all']).default('open') }) }), async (req, res) => res.json({ alerts: await (await tools()).listAlerts(req.valid.query) }));
  router.post('/abuse/scan', async (_req, res) => res.json(await (await tools()).scanAbuse()));
  router.patch('/abuse/:id', byId, validate({ body: z.object({ status: z.enum(['open', 'resolved', 'dismissed']) }) }), async (req, res) => res.json({ alert: await (await tools()).resolveAlert(req.user, req.valid.params.id, req.valid.body) }));

  router.get('/journeys', validate({ query: z.object({ email: z.string().trim().max(254).optional() }) }), async (req, res) => res.json({ journeys: await (await tools()).listJourneys(req.valid.query) }));
  router.get('/journeys/:session', validate({ params: z.object({ session: z.string().regex(/^[\w-]{8,40}$/) }) }), async (req, res) => res.json(await (await tools()).getJourney(req.valid.params.session)));

  const segment = z.enum(SEGMENTS);
  const emails = z.array(z.string().trim().toLowerCase().email()).max(500).default([]);
  // Phase P: the error log (server 500s and errors reported by the app).
  router.get('/errors', validate({ query: z.object({ source: z.enum(['server', 'client']).optional() }) }), async (req, res) => res.json(await (await import('../services/monitoring.service.js')).listErrors(req.valid.query)));
  router.get('/announcements', async (_req, res) => res.json({ announcements: await (await tools()).listAnnouncements() }));
  router.get('/announcements/audience', validate({ query: z.object({ segment, emails: z.string().max(20_000).optional() }) }), async (req, res) => {
    const list = (req.valid.query.emails ?? '').split(',').map((e) => e.trim()).filter(Boolean);
    res.json({ people: await (await tools()).audienceSize({ segment: req.valid.query.segment, emails: list }) });
  });
  router.post('/announcements', validate({ body: z.object({
    title: z.string().trim().min(3).max(120), body: z.string().trim().max(500).default(''),
    url: z.string().trim().regex(/^\/(?![/\\])/, 'An address inside the app, like /community').max(300).default('/'),
    segment, emails, sendAt: z.coerce.date().optional(),
  }) }), async (req, res) => res.status(201).json({ announcement: await (await tools()).createAnnouncement(req.user, req.valid.body) }));
  router.delete('/announcements/:id', byId, async (req, res) => res.json({ announcement: await (await tools()).cancelAnnouncement(req.valid.params.id) }));
  return router;
}
