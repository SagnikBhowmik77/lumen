// /api/security: phase L account security and family/class accounts (signed in).
//   GET /sessions · DELETE /sessions/:id · POST /sessions/sign-out-others
//   POST /2fa/setup · POST /2fa/confirm {code} · POST /2fa/disable {code}
//   GET /passkeys · POST /passkeys/options · POST /passkeys {challengeId, response, name} · DELETE /passkeys/:id
//   POST /password {newPassword}  (accounts made with Google/GitHub, which have no password yet)
//   Family & class: POST /guardian/invites {role} · GET /guardian/managed · PATCH /guardian/managed/:id
//     {contentFilter, dailyMessageLimit} · DELETE /guardian/managed/:id · GET /guardian/me · POST /guardian/accept {code}
// Signing in with a passkey, the second factor and Google/GitHub are under /api/auth.
import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { requireDb } from '../db.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, track } from '../middleware/requireAuth.js';
import { requireFeature } from '../services/site.service.js';
import { objectId, newPassword } from '../schemas/auth.schemas.js';
import { User } from '../models/index.js';
import * as sec from '../services/security.service.js';
import { requireAuthConfigured } from './auth.routes.js';

const id = z.object({ id: objectId });
const code = z.object({ code: z.string().trim().min(6).max(12) });

export function securityRouter() {
  const router = Router();
  router.use(requireAuthConfigured, requireDb, requireAuth);

  router.get('/sessions', async (req, res) => res.json({ sessions: await sec.listSessions(req.user, req.auth.jti) }));
  router.delete('/sessions/:id', validate({ params: id }), track('session_signout'), async (req, res) => { await sec.revokeSession(req.user, req.valid.params.id); res.status(204).end(); });
  router.post('/sessions/sign-out-others', track('session_signout'), async (req, res) => res.json(await sec.revokeOtherSessions(req.user, req.auth.jti)));

  const tfa = requireFeature('two_factor');
  router.post('/2fa/setup', tfa, async (req, res) => res.json(await sec.startTwoFactor(req.user)));
  router.post('/2fa/confirm', tfa, validate({ body: code }), track('two_factor_on'), async (req, res) => res.json(await sec.confirmTwoFactor(req.user, req.valid.body.code)));
  router.post('/2fa/disable', validate({ body: code }), async (req, res) => { await sec.disableTwoFactor(req.user, req.valid.body.code); res.status(204).end(); });

  const pk = requireFeature('passkeys');
  router.get('/passkeys', pk, async (req, res) => res.json({ passkeys: await sec.listPasskeys(req.user) }));
  router.post('/passkeys/options', pk, async (req, res) => res.json(await sec.passkeyRegisterOptions(req.user)));
  router.post('/passkeys', pk, validate({ body: z.object({ challengeId: objectId, response: z.record(z.string(), z.unknown()), name: z.string().trim().max(60).optional() }) }), track('passkey_added'),
    async (req, res) => res.status(201).json({ passkey: await sec.passkeyRegister(req.user, req.valid.body) }));
  router.delete('/passkeys/:id', validate({ params: id }), async (req, res) => { await sec.deletePasskey(req.user, req.valid.params.id); res.status(204).end(); });

  router.post('/password', validate({ body: z.object({ newPassword }) }), async (req, res) => {
    const fresh = await User.findById(req.user._id);
    if (fresh.passwordSet !== false) throw new HttpError(400, 'has_password', 'Change your password with your current one instead');
    fresh.passwordHash = await bcrypt.hash(req.valid.body.newPassword, config.bcryptRounds ?? 12);
    fresh.passwordSet = true;
    await fresh.save();
    res.status(204).end();
  });

  const fam = requireFeature('guardian_accounts');
  router.post('/guardian/invites', fam, validate({ body: z.object({ role: z.enum(['parent', 'teacher']) }) }), track('guardian_invite'),
    async (req, res) => res.status(201).json(await sec.createGuardianInvite(req.user, req.valid.body.role)));
  router.get('/guardian/managed', fam, async (req, res) => res.json({ accounts: await sec.managedAccounts(req.user) }));
  router.patch('/guardian/managed/:id', fam, validate({ params: id, body: z.object({ contentFilter: z.enum(sec.FILTERS), dailyMessageLimit: z.number().int().min(0).max(500).nullable(), kidsMode: z.boolean() }).partial().strict() }),
    async (req, res) => res.json({ account: await sec.updateManaged(req.user, req.valid.params.id, req.valid.body) }));
  router.delete('/guardian/managed/:id', fam, validate({ params: id }), async (req, res) => { await sec.unlinkManaged(req.user, req.valid.params.id); res.status(204).end(); });
  router.get('/guardian/me', async (req, res) => res.json({ guardian: await sec.guardianInfo(req.user) }));
  router.post('/guardian/accept', fam, validate({ body: z.object({ code: z.string().trim().min(6).max(20) }) }), track('guardian_link'),
    async (req, res) => res.json(await sec.acceptGuardian(req.user, req.valid.body.code)));
  return router;
}
