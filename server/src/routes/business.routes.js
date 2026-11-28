// Phase X: growth and business.
// /api/widgets (signed in): GET · POST {name, personaId?, documentIds?, origins, greeting?, color?, dailyCap?}
//   · PATCH /:id · POST /:id/key (new key; the old snippet stops working) · DELETE /:id
// /api/widget (public, for the website's visitors; only from the widget's listed origins):
//   GET /:key/config · POST /:key/chat {messages: [{role: user | assistant, text}]}
// /widget.js: the script a website pastes in.
// /api/billing: GET (plans, current plan, payments) · POST /orders {plan: pro | school, institutionId?, seats?}
//   · POST /verify {orderId, paymentId, signature} · POST /webhook (Razorpay, signed; no sign-in)
// /api/school: GET|POST /institutions · POST /institutions/join {code} · GET /institutions/:id/report
//   · GET|POST /classes · GET /classes/:id · GET /classes/:id/report.csv?days= · DELETE /classes/:id
//   · DELETE /classes/:id/students/:userId · GET /my-classes · POST /join {code} · POST /classes/:id/leave
// /api/creators: GET /gallery?sort=featured|popular|new&category=&q= · POST /personas/:id/publish {published}
//   · POST /personas/:id/copy · GET /me · PATCH /admin/personas/:id {featured?, published?} (admins)
import { readFileSync } from 'node:fs';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAdmin, requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { objectId } from '../schemas/auth.schemas.js';
import { CATEGORIES } from '../models/index.js';
import * as widgets from '../services/widget.service.js';
import * as biz from '../services/business.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = validate({ params: z.object({ id: objectId }) });
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #f59e0b');
const origins = z.array(z.string().trim().min(4).max(200)).min(1, 'Add the website address it will be on').max(5);

export function widgetsRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('widgets'));
  router.get('/', async (req, res) => res.json({ widgets: await widgets.listWidgets(req.user) }));
  router.post('/', validate({ body: z.object({
    name: z.string().trim().min(1).max(60), personaId: objectId.nullable().default(null), documentIds: z.array(objectId).max(5).default([]), origins,
    greeting: z.string().trim().max(200).default(''), color: color.default('#f59e0b'), dailyCap: z.number().int().min(1).max(1000).default(100),
  }) }), track('widget_create'), async (req, res) => res.status(201).json({ widget: await widgets.createWidget(req.user, req.valid.body) }));
  // No defaults in a PATCH: zod keeps .default() inside .partial() and would reset fields not sent.
  router.patch('/:id', id, validate({ body: z.object({
    name: z.string().trim().min(1).max(60), personaId: objectId.nullable(), documentIds: z.array(objectId).max(5), origins,
    greeting: z.string().trim().max(200), color, dailyCap: z.number().int().min(1).max(1000), active: z.boolean(),
  }).partial() }), async (req, res) => res.json({ widget: await widgets.updateWidget(req.user, req.valid.params.id, req.valid.body) }));
  router.post('/:id/key', id, async (req, res) => res.json({ widget: await widgets.rotateKey(req.user, req.valid.params.id) }));
  router.delete('/:id', id, async (req, res) => { await widgets.deleteWidget(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}

// Mounted before the app-wide CORS rule: any website may ask, the widget decides (its origins).
export function publicWidgetRouter() {
  const router = Router();
  router.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin) { res.set('Access-Control-Allow-Origin', origin); res.set('Vary', 'Origin'); }
    res.set('Access-Control-Allow-Headers', 'Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
  });
  router.use(express.json({ limit: '40kb' }), requireDb);
  const perVisitor = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: { code: 'rate_limited', message: 'Too many messages. Wait a minute.' } } });
  const key = validate({ params: z.object({ key: z.string().regex(/^wk_[A-Za-z0-9_-]{20,40}$/) }) });
  router.get('/:key/config', key, async (req, res) => res.json(await widgets.widgetConfig(req.valid.params.key, req.get('origin'))));
  router.post('/:key/chat', key, perVisitor, validate({ body: z.object({
    messages: z.array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(2000) })).min(1).max(12),
  }) }), async (req, res) => res.json(await widgets.widgetChat(req.valid.params.key, req.get('origin'), req.valid.body)));
  return router;
}

const WIDGET_JS = readFileSync(new URL('../public/widget.js', import.meta.url), 'utf8');
export function widgetScript(_req, res) {
  res.set('Content-Type', 'application/javascript; charset=utf-8');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin'); // other websites load this file
  res.set('Cache-Control', 'public, max-age=300');
  res.send(WIDGET_JS);
}

export function billingRouter() {
  const router = Router();
  // Razorpay calls this; it proves itself with a signature over the raw body (kept by express.json).
  router.post('/webhook', requireDb, async (req, res) => res.json(await biz.billingWebhook(req.rawBody, req.get('x-razorpay-signature'))));
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('pro_plan'));
  router.get('/', async (req, res) => res.json(await biz.billingStatus(req.user)));
  router.post('/orders', validate({ body: z.discriminatedUnion('plan', [
    z.object({ plan: z.literal('pro') }),
    z.object({ plan: z.literal('school'), institutionId: objectId, seats: z.number().int().min(5).max(2000) }),
  ]) }), track('billing_order'), async (req, res) => res.status(201).json({ order: await biz.createOrder(req.user, req.valid.body) }));
  router.post('/verify', validate({ body: z.object({ orderId: z.string().max(60), paymentId: z.string().max(60), signature: z.string().max(200) }) }),
    async (req, res) => res.json(await biz.verifyPayment(req.user, req.valid.body)));
  return router;
}

export function schoolRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('school_plan'));
  const classMember = validate({ params: z.object({ id: objectId, userId: objectId }) });
  router.get('/institutions', async (req, res) => res.json({ institutions: await biz.myInstitutions(req.user) }));
  router.post('/institutions', validate({ body: z.object({ name: z.string().trim().min(2).max(120), kind: z.enum(['school', 'college', 'coaching', 'other']).default('school') }) }), track('institution_create'),
    async (req, res) => res.status(201).json({ institution: await biz.createInstitution(req.user, req.valid.body) }));
  router.post('/institutions/join', validate({ body: z.object({ code: z.string().trim().min(4).max(20) }) }), async (req, res) => res.json({ institution: await biz.joinInstitution(req.user, req.valid.body.code) }));
  router.get('/institutions/:id/report', id, async (req, res) => res.json({ report: await biz.institutionReport(req.user, req.valid.params.id) }));
  router.get('/classes', async (req, res) => res.json({ classes: await biz.teacherClasses(req.user) }));
  router.post('/classes', validate({ body: z.object({ name: z.string().trim().min(1).max(80), subject: z.string().trim().max(80).default(''), institutionId: objectId.nullable().default(null) }) }), track('class_create'),
    async (req, res) => res.status(201).json({ class: await biz.createClass(req.user, req.valid.body) }));
  router.get('/classes/:id', id, async (req, res) => res.json({ class: await biz.classDetail(req.user, req.valid.params.id) }));
  router.get('/classes/:id/report.csv', id, validate({ query: z.object({ days: z.coerce.number().int().min(7).max(90).default(30) }) }), async (req, res) => {
    const { filename, csv } = await biz.classReportCsv(req.user, req.valid.params.id, req.valid.query.days);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
    res.send(csv);
  });
  router.delete('/classes/:id', id, async (req, res) => { await biz.deleteClass(req.user, req.valid.params.id); res.status(204).end(); });
  router.delete('/classes/:id/students/:userId', classMember, async (req, res) => res.json({ class: await biz.removeStudent(req.user, req.valid.params.id, req.valid.params.userId) }));
  router.get('/my-classes', async (req, res) => res.json({ classes: await biz.studentClasses(req.user) }));
  router.post('/join', validate({ body: z.object({ code: z.string().trim().min(4).max(20) }) }), track('class_join'), async (req, res) => res.json({ class: await biz.joinClass(req.user, req.valid.body.code) }));
  router.post('/classes/:id/leave', id, async (req, res) => { await biz.leaveClass(req.user, req.valid.params.id); res.status(204).end(); });
  return router;
}

export function creatorsRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth, requireFeature('creator_personas'));
  router.get('/gallery', validate({ query: z.object({ sort: z.enum(['featured', 'popular', 'new']).default('featured'), category: z.enum(CATEGORIES).or(z.literal('')).default(''), q: z.string().trim().max(60).default('') }) }),
    async (req, res) => res.json({ personas: await biz.gallery(req.valid.query) }));
  router.post('/personas/:id/publish', id, validate({ body: z.object({ published: z.boolean() }) }), track('persona_publish'),
    async (req, res) => res.json({ persona: await biz.publishPersona(req.user, req.valid.params.id, req.valid.body.published) }));
  router.post('/personas/:id/copy', id, track('persona_copy'), async (req, res) => res.status(201).json({ persona: await biz.copyPersona(req.user, req.valid.params.id) }));
  router.get('/me', async (req, res) => res.json({ personas: await biz.creatorStats(req.user) }));
  router.patch('/admin/personas/:id', requireAdmin, id, validate({ body: z.object({ featured: z.boolean(), published: z.boolean() }).partial().refine((b) => Object.keys(b).length > 0, 'Send featured or published') }),
    async (req, res) => res.json({ persona: await biz.moderatePersona(req.valid.params.id, req.valid.body) }));
  return router;
}
