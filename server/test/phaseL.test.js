import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { backgroundKind, extrasResponse, fakeGemini, jsonResponse, replyEvents, sseResponse } from './fakeGemini.js';
import { __setGeminiFetch } from '../src/ai/gemini.js';
import { config } from '../src/config.js';
import { flushBackground } from '../src/services/background.js';
import { Notification, Report, Session, User } from '../src/models/index.js';
import { base32Encode, parseUserAgent, stepAt, totp } from '../src/services/security.service.js';
import { __setOAuthFetch } from '../src/services/oauth.service.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());
afterEach(async () => {
  await flushBackground(); __setGeminiFetch(null, null); __setOAuthFetch(null);
  config.oauth.google = { clientId: '', clientSecret: '' }; config.oauth.github = { clientId: '', clientSecret: '' };
});

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36';
const FIREFOX_ANDROID = 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0';
let seq = 0;
const PASSWORD = 'correct horse 1';
async function call(method, path, { token, body, ua = CHROME_WIN } = {}) {
  const res = await fetch(`${t.base}${path}`, { method, headers: { 'content-type': 'application/json', 'user-agent': ua, ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const signUp = async (name = 'Asha') => {
  const email = `pl${++seq}@example.com`;
  const r = (await call('POST', '/api/auth/register', { body: { name, email, password: PASSWORD } })).body;
  return { ...r, email, id: (await User.findOne({ email }))._id };
};
function fake() {
  const f = fakeGemini((c) => (backgroundKind(c) ? extrasResponse() : sseResponse(replyEvents('A reply.'))));
  __setGeminiFetch(f.fn, async () => {});
  return f;
}

test('user agents and TOTP (RFC 6238 test vector)', () => {
  assert.deepEqual(parseUserAgent(CHROME_WIN), { browser: 'Chrome', os: 'Windows', deviceType: 'desktop' });
  assert.deepEqual(parseUserAgent(FIREFOX_ANDROID), { browser: 'Firefox', os: 'Android', deviceType: 'mobile' });
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totp(secret, 1), '287082'); // T = 59 s -> 94287082
  assert.equal(totp(secret, 37037036), '081804'); // T = 1111111109 s -> 07081804
});

test('sessions: each device listed; a new browser sends a login alert; sign one device out at once', async () => {
  const me = await signUp();
  let list = (await call('GET', '/api/security/sessions', { token: me.token })).body.sessions;
  assert.deepEqual(list.map((x) => [x.browser, x.os, x.current, x.method]), [['Chrome', 'Windows', true, 'register']]);
  const phone = (await call('POST', '/api/auth/login', { ua: FIREFOX_ANDROID, body: { email: me.email, password: PASSWORD } })).body.token;
  const alert = await Notification.findOne({ user: me.id, kind: 'security' }).lean();
  assert.equal(alert.title, '🔐 New sign-in: Firefox on Android');
  // The same browser again: no second alert.
  await call('POST', '/api/auth/login', { ua: FIREFOX_ANDROID, body: { email: me.email, password: PASSWORD } });
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'security' }), 1);
  list = (await call('GET', '/api/security/sessions', { token: me.token })).body.sessions;
  assert.equal(list.length, 3);
  // The phone signed in twice: sign both of its sessions out.
  for (const phoneSession of list.filter((x) => x.browser === 'Firefox')) {
    assert.equal((await call('DELETE', `/api/security/sessions/${phoneSession.id}`, { token: me.token })).status, 204);
  }
  const after = await call('GET', '/api/me', { token: phone });
  assert.deepEqual([after.status, after.body.error.code], [401, 'session_revoked']);
  const laptop = (await call('POST', '/api/auth/login', { body: { email: me.email, password: PASSWORD } })).body.token;
  const out = await call('POST', '/api/security/sessions/sign-out-others', { token: me.token });
  assert.equal((await call('GET', '/api/me', { token: laptop })).status, 401);
  assert.equal(out.body.signedOut, 1);
  assert.equal((await call('GET', '/api/me', { token: me.token })).status, 200, 'this device stays signed in');
  // Login alerts can be switched off.
  await call('PATCH', '/api/me/settings', { token: me.token, body: { loginAlerts: false } });
  await call('POST', '/api/auth/login', { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', body: { email: me.email, password: PASSWORD } });
  assert.equal(await Notification.countDocuments({ user: me.id, kind: 'security' }), 1);
});

test('two-factor sign-in: set up with a code, then password + code; codes work once; recovery codes', async () => {
  const me = await signUp();
  const setup = (await call('POST', '/api/security/2fa/setup', { token: me.token })).body;
  assert.match(setup.uri, /^otpauth:\/\/totp\/Lumen%3A.*secret=[A-Z2-7]+&issuer=Lumen/);
  assert.match(setup.qr, /^data:image\/png;base64,/);
  assert.equal((await call('POST', '/api/security/2fa/confirm', { token: me.token, body: { code: '000000' } })).body.error.code, 'wrong_code');
  const on = (await call('POST', '/api/security/2fa/confirm', { token: me.token, body: { code: totp(setup.secret, stepAt()) } })).body;
  assert.equal(on.recoveryCodes.length, 8);
  assert.equal((await call('GET', '/api/me', { token: me.token })).body.user.twoFactor.enabled, true);
  const raw = await User.findById(me.id).lean();
  assert.ok(!raw.twoFactor.secretCipher || !raw.twoFactor.secretCipher.includes(setup.secret), 'secret stored encrypted');

  const step1 = await call('POST', '/api/auth/login', { body: { email: me.email, password: PASSWORD } });
  assert.equal(step1.body.twoFactorRequired, true);
  assert.equal(step1.body.token, undefined);
  assert.equal((await call('POST', '/api/auth/2fa', { body: { ticket: step1.body.ticket, code: '123456' } })).body.error.code, 'wrong_code');
  // The code used to switch it on cannot be used again; the next one works, once.
  assert.equal((await call('POST', '/api/auth/2fa', { body: { ticket: step1.body.ticket, code: totp(setup.secret, stepAt()) } })).status, 401);
  const next = totp(setup.secret, stepAt() + 1);
  const ok = await call('POST', '/api/auth/2fa', { body: { ticket: step1.body.ticket, code: next } });
  assert.ok(ok.body.token);
  assert.equal((await call('POST', '/api/auth/2fa', { body: { ticket: step1.body.ticket, code: next } })).status, 401);
  // A recovery code works once.
  const t2 = (await call('POST', '/api/auth/login', { body: { email: me.email, password: PASSWORD } })).body.ticket;
  assert.ok((await call('POST', '/api/auth/2fa', { body: { ticket: t2, code: on.recoveryCodes[0] } })).body.token);
  assert.equal((await call('POST', '/api/auth/2fa', { body: { ticket: t2, code: on.recoveryCodes[0] } })).status, 401);
  assert.equal((await call('POST', '/api/auth/2fa', { body: { ticket: 'x'.repeat(40), code: '123456' } })).body.error.code, 'ticket_expired');
  // Switching it off needs a code.
  assert.equal((await call('POST', '/api/security/2fa/disable', { token: ok.body.token, body: { code: on.recoveryCodes[1] } })).status, 204);
  assert.ok((await call('POST', '/api/auth/login', { body: { email: me.email, password: PASSWORD } })).body.token);
});

test('passkeys: options with a one-time challenge; unknown passkeys are refused', async () => {
  const me = await signUp();
  const reg = (await call('POST', '/api/security/passkeys/options', { token: me.token })).body;
  assert.equal(reg.options.rp.id, 'localhost');
  assert.equal(reg.options.authenticatorSelection.residentKey, 'required');
  const login = (await call('POST', '/api/auth/passkey/options', {})).body;
  assert.ok(login.options.challenge);
  const bad = await call('POST', '/api/auth/passkey', { body: { challengeId: login.challengeId, response: { id: 'nope', rawId: 'nope', type: 'public-key', response: {} } } });
  assert.equal(bad.body.error.code, 'unknown_passkey');
  // The challenge was used up.
  assert.equal((await call('POST', '/api/auth/passkey', { body: { challengeId: login.challengeId, response: { id: 'x' } } })).body.error.code, 'challenge_expired');
  assert.deepEqual((await call('GET', '/api/security/passkeys', { token: me.token })).body.passkeys, []);
});

test('Google and GitHub sign-in: off without keys; with keys, new accounts, linking by verified email, 2FA respected', async () => {
  assert.deepEqual((await call('GET', '/api/auth/oauth/providers')).body.providers, { google: false, github: false });
  assert.equal((await fetch(`${t.base}/api/auth/oauth/google/start`, { redirect: 'manual' })).status, 503);
  config.oauth.google = { clientId: 'gid', clientSecret: 'gsecret' };
  config.oauth.github = { clientId: 'hid', clientSecret: 'hsecret' };
  let profile = { sub: 'g-1', email: 'mitu@example.com', email_verified: true, name: 'Mitu Roy' };
  __setOAuthFetch(async (url, init) => {
    if (url.includes('oauth2.googleapis.com/token')) { assert.match(String(init.body), /client_secret=gsecret/); return jsonResponse(200, { access_token: 'g-token' }); }
    if (url.includes('openidconnect')) return jsonResponse(200, profile);
    if (url.includes('github.com/login/oauth/access_token')) return jsonResponse(200, { access_token: 'h-token' });
    if (url.endsWith('/user')) return jsonResponse(200, { id: 77, login: 'ravisen', name: null });
    if (url.endsWith('/user/emails')) return jsonResponse(200, [{ email: 'old@example.com', primary: false, verified: true }, { email: 'ravi@example.com', primary: true, verified: true }]);
    return jsonResponse(404, {});
  });
  const start = await fetch(`${t.base}/api/auth/oauth/google/start`, { redirect: 'manual' });
  const to = new URL(start.headers.get('location'));
  assert.equal(to.hostname, 'accounts.google.com');
  assert.equal(to.searchParams.get('redirect_uri'), `${config.apiUrl}/api/auth/oauth/google/callback`);
  const state = to.searchParams.get('state');
  const back = async (p, s, code = 'abc') => new URL((await fetch(`${t.base}/api/auth/oauth/${p}/callback?code=${code}&state=${encodeURIComponent(s)}`, { redirect: 'manual' })).headers.get('location'));
  let land = await back('google', state);
  assert.equal(land.origin + land.pathname, `${config.appUrl}/oauth`);
  const token = new URLSearchParams(land.hash.slice(1)).get('token');
  const me = (await call('GET', '/api/me', { token })).body.user;
  assert.deepEqual([me.email, me.name, me.passwordSet, me.linked.google], ['mitu@example.com', 'Mitu Roy', false, true]);
  // Set a password later (no current one needed for these accounts).
  assert.equal((await call('POST', '/api/security/password', { token, body: { newPassword: 'a brand new pass 9' } })).status, 204);
  // Linking: an existing account with the same verified email.
  const ravi = await signUp('Ravi');
  await User.updateOne({ _id: ravi.id }, { $set: { email: 'ravi@example.com' } });
  const ghState = new URL((await fetch(`${t.base}/api/auth/oauth/github/start`, { redirect: 'manual' })).headers.get('location')).searchParams.get('state');
  land = await back('github', ghState);
  const rt = new URLSearchParams(land.hash.slice(1)).get('token');
  assert.equal(String((await call('GET', '/api/me', { token: rt })).body.user.id), String(ravi.id));
  // Unverified email: refused. Tampered state: refused. 2FA on: a ticket instead of a token.
  profile = { sub: 'g-2', email: 'x@example.com', email_verified: false, name: 'X' };
  land = await back('google', state);
  assert.match(decodeURIComponent(land.hash), /no verified email/);
  land = await back('google', 'forged');
  assert.match(decodeURIComponent(land.hash), /expired/);
  await User.updateOne({ email: 'mitu@example.com' }, { $set: { 'twoFactor.enabled': true } });
  profile = { sub: 'g-1', email: 'mitu@example.com', email_verified: true, name: 'Mitu Roy' };
  land = await back('google', state);
  assert.ok(new URLSearchParams(land.hash.slice(1)).get('ticket'));
});

test('content filter: in the prompt and in the cache key; a parent manages a child account and sees reports, never chats', async () => {
  const f = fake();
  const adult = await signUp('Adult');
  const chatA = (await call('POST', '/api/chats', { token: adult.token, body: {} })).body.chat;
  await call('POST', `/api/chats/${chatA.id}/messages`, { token: adult.token, body: { content: 'Tell me about volcanoes' } });

  const parent = await signUp('Parent Das');
  const child = await signUp('Tuktuki');
  const inv = (await call('POST', '/api/security/guardian/invites', { token: parent.token, body: { role: 'parent' } })).body;
  assert.match(inv.code, /^[A-Z2-9]{8}$/);
  assert.equal((await call('POST', '/api/security/guardian/accept', { token: parent.token, body: { code: inv.code } })).body.error.code, 'own_code');
  const linked = (await call('POST', '/api/security/guardian/accept', { token: child.token, body: { code: inv.code.toLowerCase() } })).body;
  assert.deepEqual(linked.guardian, { name: 'Parent Das', role: 'parent' });
  assert.equal((await call('POST', '/api/security/guardian/accept', { token: child.token, body: { code: inv.code } })).body.error.code, 'already_managed');
  // The child cannot change the filter; the parent can, and sets a daily limit.
  assert.equal((await call('PATCH', '/api/me/settings', { token: child.token, body: { contentFilter: 'standard' } })).body.error.code, 'managed_setting');
  const set = await call('PATCH', `/api/security/guardian/managed/${child.id}`, { token: parent.token, body: { contentFilter: 'kids', dailyMessageLimit: 10 } });
  assert.deepEqual([set.body.account.contentFilter, set.body.account.dailyMessageLimit], ['kids', 10]);
  const stranger = await signUp('Stranger');
  assert.equal((await call('PATCH', `/api/security/guardian/managed/${child.id}`, { token: stranger.token, body: { contentFilter: 'standard' } })).status, 404);

  // The same question: the kids filter is in the prompt, and the shared answer is NOT reused.
  const before = f.calls.filter((c) => !backgroundKind(c)).length;
  const chatC = (await call('POST', '/api/chats', { token: child.token, body: {} })).body.chat;
  const r = await call('POST', `/api/chats/${chatC.id}/messages`, { token: child.token, body: { content: 'Tell me about volcanoes' } });
  const calls = f.calls.filter((c) => !backgroundKind(c));
  assert.equal(calls.length, before + 1);
  assert.match(calls.at(-1).body.system_instruction, /CONTENT FILTER: KIDS/);
  const why = (await call('GET', `/api/chats/${chatC.id}/messages/${r.body.reply.id}/why`, { token: child.token })).body.why;
  assert.ok(why.notes.includes('Content filter: kids (set by your parent)'));

  // Report: admins and the parent hear; the parent sees counts, not chats.
  await User.updateOne({ _id: adult.id }, { $set: { role: 'admin' } });
  const rep = await call('POST', `/api/chats/${chatC.id}/messages/${r.body.reply.id}/report`, { token: child.token, body: { reason: 'inappropriate', note: 'scary picture words' } });
  assert.equal(rep.status, 201);
  assert.equal((await call('POST', `/api/chats/${chatC.id}/messages/${r.body.reply.id}/report`, { token: child.token, body: { reason: 'other' } })).body.error.code, 'already_reported');
  assert.equal(await Notification.countDocuments({ user: adult.id, kind: 'report' }), 1);
  assert.match((await Notification.findOne({ user: parent.id, kind: 'guardian', title: /reported/ }).lean()).title, /Tuktuki reported a reply as inappropriate/);
  const managed = (await call('GET', '/api/security/guardian/managed', { token: parent.token })).body.accounts[0];
  assert.deepEqual([managed.name, managed.messagesToday, managed.reports], ['Tuktuki', 1, 1]);
  assert.equal(JSON.stringify(managed).includes('volcano'), false);
  assert.equal((await call('GET', `/api/chats/${chatC.id}`, { token: parent.token })).status, 404, 'the parent cannot open the child\'s chats');
  const admin = adult.token;
  const reports = (await call('GET', '/api/admin/reports', { token: admin })).body.reports;
  assert.equal(reports[0].excerpt, 'A reply.');
  await call('PATCH', `/api/admin/reports/${reports[0].id}`, { token: admin, body: { status: 'resolved', adminNote: 'checked' } });
  assert.equal((await Report.findById(reports[0].id)).status, 'resolved');
  // Unlinked: the child is free to change it again.
  await call('DELETE', `/api/security/guardian/managed/${child.id}`, { token: parent.token });
  assert.equal((await call('PATCH', '/api/me/settings', { token: child.token, body: { contentFilter: 'standard' } })).status, 200);
  assert.ok(await Session.countDocuments({ user: child.id }) >= 1);
});
