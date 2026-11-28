// Phase A routes:
//   GET  /api/site                      banner, maintenance notice, my features (works signed out too)
//   GET  /api/notifications             my inbox (+ unread count)
//   POST /api/notifications/read        { ids } or { all: true }
//   DELETE /api/notifications/:id
//   GET  /api/push                      is push set up, the public key, my device count
//   POST /api/push/subscribe            a browser's PushSubscription JSON
//   DELETE /api/push/subscribe          { endpoint }
//   POST /api/push/test                 sends me a test notification (inbox + my devices)
import { Router } from 'express';
import { HttpError } from '../errors.js';
import { z } from 'zod';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { objectId } from '../schemas/auth.schemas.js';
import { verifyToken } from '../services/auth.service.js';
import { publicSite } from '../services/site.service.js';
import * as notes from '../services/notification.service.js';
import { trackFeature } from '../services/featureUsage.service.js';
import { requireAuthConfigured } from './auth.routes.js';

// Signed-in or not: a bad or missing token just means "signed out" here.
async function optionalUser(req) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  try { return (await verifyToken(token)).user; } catch { return null; }
}

export function siteRouter() {
  const router = Router();
  router.use(requireDb);
  router.get('/', async (req, res) => {
    res.set('cache-control', 'no-store');
    res.json(await publicSite(await optionalUser(req)));
  });
  // Phase Z2: the legal pages (privacy policy, terms), editable by admins. Public.
  router.get('/pages/:slug', async (req, res) => {
    const { page } = await import('../services/runtime.service.js');
    const p = page(String(req.params.slug));
    if (!p) throw new HttpError(404, 'not_found', 'No such page');
    res.set('cache-control', 'no-store');
    res.json({ page: p });
  });
  return router;
}

const listQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), before: z.iso.datetime().optional() });
const readBody = z.union([
  z.object({ all: z.literal(true) }).strict(),
  z.object({ ids: z.array(objectId).min(1).max(100) }).strict(),
]);

export function notificationRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', validate({ query: listQuery }), async (req, res) => res.json(await notes.listNotifications(req.user, req.valid.query)));
  router.post('/read', validate({ body: readBody }), async (req, res) => res.json(await notes.markRead(req.user, req.valid.body)));
  router.delete('/:id', validate({ params: z.object({ id: objectId }) }), async (req, res) => {
    await notes.deleteNotification(req.user, req.valid.params.id);
    res.status(204).end();
  });
  return router;
}

// A PushSubscription as browsers serialise it (endpoint is always https).
const subscriptionBody = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith('https://'), 'Must be an https URL'),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
  expirationTime: z.number().nullable().optional(),
  device: z.string().trim().max(200).optional(),
});

export function pushRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);
  router.get('/', async (req, res) => res.json(await notes.pushInfo(req.user)));
  router.post('/subscribe', validate({ body: subscriptionBody }), async (req, res) => {
    const { endpoint, keys, device } = req.valid.body;
    const result = await notes.subscribe(req.user, { endpoint, keys, device: device || (req.get('user-agent') ?? '').slice(0, 200) });
    trackFeature(req.user, 'push_enabled');
    res.status(201).json(result);
  });
  router.delete('/subscribe', validate({ body: z.object({ endpoint: z.string().max(1000) }) }), async (req, res) => res.json(await notes.unsubscribe(req.user, req.valid.body.endpoint)));
  router.post('/test', async (req, res) => {
    const { notification, pushed } = await notes.notify(req.user, { kind: 'test', title: 'Lumen notifications work', body: 'This is a test from your settings.', url: '/' });
    res.status(201).json({ notification, pushed });
  });
  return router;
}
