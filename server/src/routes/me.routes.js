import { Router } from 'express';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createAuthLimiters } from '../middleware/rateLimits.js';
import * as ctrl from '../controllers/auth.controller.js';
import { profileSchema, settingsSchema, changePasswordSchema, deleteAccountSchema, consentSchema } from '../schemas/auth.schemas.js';
import { requireAuthConfigured } from './auth.routes.js';
import { z } from 'zod';
import { requireFeature } from '../services/site.service.js';
import { removeOwnKey, setOwnKey } from '../services/aiKey.service.js';
import { checkApiKey } from '../ai/gemini.js';
import { CLIENT_FEATURES, trackFeature } from '../services/featureUsage.service.js';

const aiKeyBody = z.object({ apiKey: z.string().trim().min(20, 'That does not look like a Gemini API key').max(200).regex(/^[\w.-]+$/, 'That does not look like a Gemini API key') });
const eventBody = z.object({ feature: z.enum(CLIENT_FEATURES) });
const journeyBody = z.object({
  session: z.string().regex(/^[\w-]{8,40}$/),
  steps: z.array(z.object({
    t: z.coerce.number().int().positive(), type: z.enum(['page', 'click', 'error']),
    name: z.string().max(200).default(''), path: z.string().max(300).default('/'),
  })).min(1).max(100),
});

// The signed-in person's own account: /api/me
export function meRouter() {
  const router = Router();
  const limit = createAuthLimiters();
  router.use(requireAuthConfigured, requireDb, requireAuth);

  router.get('/', ctrl.me);
  router.patch('/', validate({ body: profileSchema }), ctrl.updateProfile);
  router.patch('/settings', validate({ body: settingsSchema }), ctrl.updateSettings);
  // Phase M: signed addresses of my bot avatar / wallpaper images, and suggestions for an empty chat.
  router.get('/media', async (req, res) => {
    const { mediaFor } = await import('../services/appearance.service.js');
    res.json(await mediaFor(req.user));
  });
  router.get('/starters', requireFeature('smart_starters'), async (req, res) => {
    const { startersFor } = await import('../services/appearance.service.js');
    res.json({ starters: await startersFor(req.user) });
  });
  // Wrong current passwords count against the same limit as failed logins.
  router.post('/password', limit.login, validate({ body: changePasswordSchema }), ctrl.changePassword);
  // Bring your own Gemini key: checked with Google, stored encrypted, only the last 4 shown.
  router.put('/ai-key', requireFeature('own_ai_key'), limit.login, validate({ body: aiKeyBody }), async (req, res) => {
    res.json({ aiKey: await setOwnKey(req.user, req.valid.body.apiKey, checkApiKey) });
  });
  router.delete('/ai-key', async (req, res) => {
    await removeOwnKey(req.user);
    res.status(204).end();
  });
  // Features used only in the browser (voice, read-aloud, …) report themselves for admin stats.
  router.post('/events', validate({ body: eventBody }), (req, res) => {
    trackFeature(req.user, req.valid.body.feature);
    res.status(204).end();
  });
  // Phase O: UI steps (pages, button labels; never message text) for admin journey replay.
  // Switched off with settings.journeyLog = false.
  router.post('/journey', validate({ body: journeyBody }), async (req, res) => {
    const { recordJourney } = await import('../services/adminTools.service.js');
    await recordJourney(req.user, req.valid.body);
    res.status(204).end();
  });
  router.delete('/', limit.login, validate({ body: deleteAccountSchema }), ctrl.deleteAccount);
  // Phase Z3: download everything; accept terms + privacy (again after a change); resend confirmation.
  router.get('/export', async (req, res) => {
    const { exportData } = await import('../services/account.service.js');
    const data = await exportData(req.user);
    res.set('content-disposition', `attachment; filename="lumen-data-${new Date().toISOString().slice(0, 10)}.json"`);
    res.set('cache-control', 'no-store');
    res.json(data);
  });
  router.post('/consent', validate({ body: consentSchema }), async (req, res) => {
    const { accountState, recordConsent } = await import('../services/account.service.js');
    const user = await recordConsent(req.user, req.valid.body);
    res.json({ user, account: await accountState(user) });
  });
  router.post('/verify-email/resend', limit.login, async (req, res) => {
    const { resendVerification } = await import('../services/account.service.js');
    res.json(await resendVerification(req.user));
  });
  return router;
}
