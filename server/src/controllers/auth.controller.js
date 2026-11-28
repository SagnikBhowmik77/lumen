import * as auth from '../services/auth.service.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { checkSecondFactor, passkeyLogin, passkeyLoginOptions, readTicket, recordSession, twoFactorTicket } from '../services/security.service.js';
import { completeOAuth, providers, startUrl } from '../services/oauth.service.js';

// Phase L: the device a sign-in comes from (for the sessions list and login alerts).
const meta = (req) => ({ userAgent: req.get('user-agent') ?? '' });

// Thin HTTP layer: validated input in (req.valid), service call, JSON out.

export async function register(req, res) {
  const { token, user } = await auth.register(req.valid.body, meta(req));
  res.status(201).json({ token, user });
}

export async function login(req, res) {
  const out = await auth.login(req.valid.body, meta(req));
  if (out.twoFactorRequired) return res.json({ twoFactorRequired: true, ticket: out.ticket });
  res.json({ token: out.token, user: out.user, ...(out.deletionCancelled && { deletionCancelled: true }) });
}

export async function logout(req, res) {
  await auth.logout(req.auth);
  res.status(204).end();
}

export async function logoutEverywhere(req, res) {
  await auth.logoutEverywhere(req.user);
  res.status(204).end();
}

export async function me(req, res) {
  // Phase Z3: consent, email confirmation and deletion state for the app to show.
  const { accountState } = await import('../services/account.service.js');
  res.json({ user: req.user, account: await accountState(req.user) });
}

export async function updateProfile(req, res) {
  res.json({ user: await auth.updateProfile(req.user, req.valid.body) });
}

export async function updateSettings(req, res) {
  res.json({ user: await auth.updateSettings(req.user, req.valid.body) });
}

export async function changePassword(req, res) {
  const { token, user } = await auth.changePassword(req.user, req.valid.body, meta(req));
  res.json({ token, user });
}

export async function deleteAccount(req, res) {
  const r = await auth.deleteAccount(req.user, req.valid.body);
  res.json(r.scheduled ? r : { deleted: r });
}

// Phase L: the second step of signing in (authenticator code or a recovery code).
export async function twoFactorLogin(req, res) {
  const user = await readTicket(req.valid.body.ticket);
  if (!(await checkSecondFactor(user._id, req.valid.body.code))) throw new HttpError(401, 'wrong_code', 'That code is not right');
  const token = auth.signToken(user);
  await recordSession(user, token, { ...meta(req), method: 'password' });
  res.json({ token, user });
}

export async function passkeyOptions(_req, res) {
  res.json(await passkeyLoginOptions());
}

export async function passkeySignIn(req, res) {
  const user = await passkeyLogin(req.valid.body);
  const token = auth.signToken(user);
  await recordSession(user, token, { ...meta(req), method: 'passkey' });
  res.json({ token, user });
}

export function oauthProviders(_req, res) {
  res.json({ providers: providers() });
}

export function oauthStart(req, res) {
  res.redirect(startUrl(req.valid.params.provider));
}

// Back from Google/GitHub: to the app with a token (or a 2FA ticket, or an error) in the URL fragment.
export async function oauthCallback(req, res) {
  const provider = req.valid.params.provider;
  const back = `${config.appUrl}/oauth`;
  try {
    const user = await completeOAuth(provider, req.query);
    if (user.twoFactor?.enabled) return res.redirect(`${back}#ticket=${encodeURIComponent(twoFactorTicket(user))}`);
    const token = auth.signToken(user);
    await recordSession(user, token, { ...meta(req), method: provider });
    res.redirect(`${back}#token=${encodeURIComponent(token)}`);
  } catch (err) {
    res.redirect(`${back}#error=${encodeURIComponent(err.message)}`);
  }
}
