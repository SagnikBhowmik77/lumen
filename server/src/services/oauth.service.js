// Phase L: sign in with Google or GitHub (OAuth 2.0 authorization code flow). Switched on only
// when the server has the client id and secret for that provider (GOOGLE_CLIENT_ID/SECRET,
// GITHUB_CLIENT_ID/SECRET); until then the app does not show the buttons.
// An existing account is linked when the provider says the email is verified; otherwise a new
// account is made (without a password; one can be set later in Settings).
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { HttpError } from '../errors.js';
import { User } from '../models/index.js';

let fetchImpl = (...args) => fetch(...args);
export function __setOAuthFetch(fn) { fetchImpl = fn ?? ((...args) => fetch(...args)); }

export const PROVIDERS = ['google', 'github'];
export const providerOn = (p) => Boolean(config.oauth?.[p]?.clientId && config.oauth?.[p]?.clientSecret);
export const providers = () => Object.fromEntries(PROVIDERS.map((p) => [p, providerOn(p)]));
const redirectUri = (p) => `${config.apiUrl}/api/auth/oauth/${p}/callback`;

export function startUrl(provider) {
  if (!providerOn(provider)) throw new HttpError(503, 'oauth_not_configured', `Sign-in with ${provider === 'google' ? 'Google' : 'GitHub'} is not set up on this server yet`);
  const state = jwt.sign({ purpose: 'oauth', p: provider, n: crypto.randomBytes(8).toString('hex') }, config.jwt.secret, { algorithm: 'HS256', expiresIn: '10m', issuer: config.jwt.issuer });
  const { clientId } = config.oauth[provider];
  if (provider === 'google') {
    return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(provider), response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' })}`;
  }
  return `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri(provider), scope: 'read:user user:email', state })}`;
}

async function json(res, what) {
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) throw new HttpError(502, 'oauth_failed', `${what} did not work (${body?.error_description ?? body?.error ?? res.status})`);
  return body;
}

// The person's verified identity from the provider: { id, email, emailVerified, name }.
async function identity(provider, code) {
  const { clientId, clientSecret } = config.oauth[provider];
  if (provider === 'google') {
    const tok = await json(await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri(provider), grant_type: 'authorization_code' }),
    }), 'Google sign-in');
    const me = await json(await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tok.access_token}` } }), 'Reading your Google profile');
    return { id: String(me.sub), email: String(me.email ?? '').toLowerCase(), emailVerified: me.email_verified === true, name: me.name || me.email?.split('@')[0] };
  }
  const tok = await json(await fetchImpl('https://github.com/login/oauth/access_token', {
    method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri(provider) }),
  }), 'GitHub sign-in');
  const headers = { authorization: `Bearer ${tok.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'Lumen' };
  const me = await json(await fetchImpl('https://api.github.com/user', { headers }), 'Reading your GitHub profile');
  const emails = await json(await fetchImpl('https://api.github.com/user/emails', { headers }), 'Reading your GitHub email');
  const main = (Array.isArray(emails) ? emails : []).find((e) => e.primary && e.verified);
  return { id: String(me.id), email: String(main?.email ?? '').toLowerCase(), emailVerified: Boolean(main), name: me.name || me.login };
}

// Code from the provider -> the Lumen account (found, linked or new).
export async function completeOAuth(provider, { code, state }) {
  if (!providerOn(provider)) throw new HttpError(503, 'oauth_not_configured', 'This sign-in is not set up on this server');
  let claims;
  try { claims = jwt.verify(String(state), config.jwt.secret, { algorithms: ['HS256'], issuer: config.jwt.issuer }); } catch { claims = null; }
  if (!claims || claims.purpose !== 'oauth' || claims.p !== provider) throw new HttpError(400, 'oauth_state', 'That sign-in link expired. Try again.');
  if (!code) throw new HttpError(400, 'oauth_cancelled', 'Sign-in was cancelled');
  const who = await identity(provider, String(code));
  let user = await User.findOne({ [`oauth.${provider}`]: who.id }).select('+tokenVersion');
  if (!user) {
    if (!who.email || !who.emailVerified) throw new HttpError(400, 'email_not_verified', `Your ${provider === 'google' ? 'Google' : 'GitHub'} account has no verified email. Verify it there, or sign up with email.`);
    user = await User.findOne({ email: who.email }).select('+tokenVersion');
    if (user) {
      await User.updateOne({ _id: user._id }, { $set: { [`oauth.${provider}`]: who.id } });
    } else {
      const unusable = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 4);
      user = await User.create({ name: String(who.name || 'Lumen user').slice(0, 80), email: who.email, passwordHash: unusable, passwordSet: false, oauth: { [provider]: who.id }, lastActiveAt: new Date(), emailVerifiedAt: new Date() });
      user = await User.findById(user._id).select('+tokenVersion');
    }
  }
  if (user.disabledAt) throw new HttpError(403, 'account_disabled', 'This account has been disabled by an admin');
  return user;
}
