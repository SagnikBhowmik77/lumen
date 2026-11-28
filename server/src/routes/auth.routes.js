import { Router } from 'express';
import { HttpError } from '../errors.js';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createAuthLimiters } from '../middleware/rateLimits.js';
import { authConfigured } from '../services/auth.service.js';
import * as ctrl from '../controllers/auth.controller.js';
import { assertNotMaintenance } from '../middleware/requireAuth.js';
import { registerSchema, loginSchema, newPassword } from '../schemas/auth.schemas.js';
import { z } from 'zod';
import { objectId } from '../schemas/auth.schemas.js';

// Without a signing secret, login is honestly "not configured" instead of half-working.
export function requireAuthConfigured(_req, _res, next) {
  if (!authConfigured()) return next(new HttpError(503, 'auth_not_configured', 'Login is not configured on this server'));
  next();
}

export function authRouter() {
  const router = Router();
  const limit = createAuthLimiters();
  router.use(requireAuthConfigured, requireDb);

  // Phase Z3: forgot password, email confirmation, a parent's consent. All by one-use links.
  router.post('/forgot', limit.register, validate({ body: z.object({ email: z.string().trim().toLowerCase().max(254) }) }), async (req, res) => {
    const { forgotPassword } = await import('../services/account.service.js');
    res.json(await forgotPassword(req.valid.body.email));
  });
  router.post('/reset', limit.login, validate({ body: z.object({ token: z.string().min(20).max(200), password: newPassword }) }), async (req, res) => {
    const { resetPassword } = await import('../services/account.service.js');
    res.json(await resetPassword(req.valid.body.token, req.valid.body.password));
  });
  router.post('/verify-email', validate({ body: z.object({ token: z.string().min(20).max(200) }) }), async (req, res) => {
    const { verifyEmail } = await import('../services/account.service.js');
    res.json(await verifyEmail(req.valid.body.token));
  });
  router.get('/parent-consent/:token', async (req, res) => {
    const { previewParentConsent } = await import('../services/account.service.js');
    res.json(await previewParentConsent(String(req.params.token).slice(0, 200)));
  });
  router.post('/parent-consent', validate({ body: z.object({ token: z.string().min(20).max(200) }) }), async (req, res) => {
    const { giveParentConsent } = await import('../services/account.service.js');
    res.json(await giveParentConsent(req.valid.body.token));
  });
  router.post('/register', async (_req, _res, next) => { await assertNotMaintenance(null); next(); }, limit.register, validate({ body: registerSchema }), ctrl.register);
  router.post('/login', limit.login, validate({ body: loginSchema }), ctrl.login);
  router.post('/logout', requireAuth, ctrl.logout);
  router.post('/logout-all', requireAuth, ctrl.logoutEverywhere);
  // Phase L: second factor, passkeys, Google / GitHub.
  router.post('/2fa', limit.login, validate({ body: z.object({ ticket: z.string().min(20).max(2000), code: z.string().trim().min(6).max(12) }) }), ctrl.twoFactorLogin);
  router.post('/passkey/options', limit.login, ctrl.passkeyOptions);
  router.post('/passkey', limit.login, validate({ body: z.object({ challengeId: objectId, response: z.record(z.string(), z.unknown()) }) }), ctrl.passkeySignIn);
  const provider = validate({ params: z.object({ provider: z.enum(['google', 'github']) }) });
  router.get('/oauth/providers', ctrl.oauthProviders);
  router.get('/oauth/:provider/start', provider, ctrl.oauthStart);
  router.get('/oauth/:provider/callback', provider, ctrl.oauthCallback);
  return router;
}
