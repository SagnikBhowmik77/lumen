import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';
import { User } from '../src/models/index.js';

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());

let seq = 0;
const creds = (extra = {}) => ({ name: 'Asha Roy', email: `asha${++seq}@example.com`, password: 'correct horse 1', ...extra });
const signUp = async (extra) => {
  const body = creds(extra);
  const res = await t.api('POST', '/api/auth/register', { body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { ...res.body, password: body.password };
};

test('register returns a token and the user without secrets', async () => {
  const { status, body } = await t.api('POST', '/api/auth/register', { body: creds({ email: '  Mixed@Example.COM ' }) });
  assert.equal(status, 201);
  assert.ok(body.token.split('.').length === 3);
  assert.equal(body.user.email, 'mixed@example.com');
  assert.equal(body.user.role, 'user');
  assert.equal(body.user.settings.botName, 'Lumen');
  assert.equal(body.user.passwordHash, undefined);
  assert.equal(body.user.tokenVersion, undefined);
  const stored = await User.findOne({ email: 'mixed@example.com' }).select('+passwordHash');
  assert.notEqual(stored.passwordHash, 'correct horse 1');
  assert.match(stored.passwordHash, /^\$2[aby]\$/);
});

test('the same email cannot register twice, whatever the case', async () => {
  const { user } = await signUp();
  const res = await t.api('POST', '/api/auth/register', { body: creds({ email: user.email.toUpperCase() }) });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'email_taken');
});

test('register explains every invalid field', async () => {
  const res = await t.api('POST', '/api/auth/register', { body: { name: ' ', email: 'not-an-email', password: 'short' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'validation_failed');
  const fields = res.body.error.details.map((d) => d.field).sort();
  assert.deepEqual(fields, ['email', 'name', 'password']);
  const spaces = await t.api('POST', '/api/auth/register', { body: creds({ password: '          ' }) });
  assert.equal(spaces.status, 400);
});

test('an email listed in ADMIN_EMAILS becomes admin', async () => {
  const { user } = await signUp({ email: 'Boss@example.com' });
  assert.equal(user.role, 'admin');
});

test('login works with the right password and gives the same answer for a wrong password or unknown email', async () => {
  const { user, password } = await signUp();
  const ok = await t.api('POST', '/api/auth/login', { body: { email: user.email, password } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.id, user.id);
  const wrong = await t.api('POST', '/api/auth/login', { body: { email: user.email, password: 'nope nope nope' } });
  const unknown = await t.api('POST', '/api/auth/login', { body: { email: 'ghost@example.com', password: 'nope nope nope' } });
  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.deepEqual(wrong.body, unknown.body);
  assert.equal(wrong.body.error.code, 'invalid_credentials');
});

test('/api/me needs a valid token', async () => {
  const { token, user } = await signUp();
  const none = await t.api('GET', '/api/me');
  assert.equal(none.status, 401);
  assert.equal(none.body.error.code, 'auth_required');
  const junk = await t.api('GET', '/api/me', { token: 'abc.def.ghi' });
  assert.equal(junk.status, 401);
  assert.equal(junk.body.error.code, 'invalid_token');
  const me = await t.api('GET', '/api/me', { token });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.id, user.id);
});

test('logout ends only that device; logout-all ends every device', async () => {
  const { user, token, password } = await signUp();
  const second = (await t.api('POST', '/api/auth/login', { body: { email: user.email, password } })).body.token;

  assert.equal((await t.api('POST', '/api/auth/logout', { token })).status, 204);
  const after1 = await t.api('GET', '/api/me', { token });
  assert.equal(after1.status, 401);
  assert.equal(after1.body.error.code, 'token_revoked');
  assert.equal((await t.api('GET', '/api/me', { token: second })).status, 200);

  const third = (await t.api('POST', '/api/auth/login', { body: { email: user.email, password } })).body.token;
  assert.equal((await t.api('POST', '/api/auth/logout-all', { token: second })).status, 204);
  assert.equal((await t.api('GET', '/api/me', { token: second })).status, 401);
  assert.equal((await t.api('GET', '/api/me', { token: third })).status, 401);
  // Logging in again works normally.
  const fresh = (await t.api('POST', '/api/auth/login', { body: { email: user.email, password } })).body.token;
  assert.equal((await t.api('GET', '/api/me', { token: fresh })).status, 200);
});

test('a disabled account cannot log in and its existing tokens stop working', async () => {
  const { user, token, password } = await signUp();
  await User.updateOne({ _id: user.id }, { $set: { disabledAt: new Date() } });
  const me = await t.api('GET', '/api/me', { token });
  assert.equal(me.status, 403);
  assert.equal(me.body.error.code, 'account_disabled');
  const login = await t.api('POST', '/api/auth/login', { body: { email: user.email, password } });
  assert.equal(login.status, 403);
});

test('using the API updates "last active"', async () => {
  const { user, token } = await signUp();
  await User.updateOne({ _id: user.id }, { $set: { lastActiveAt: new Date('2026-01-01') } });
  await t.api('GET', '/api/me', { token });
  await new Promise((r) => setTimeout(r, 50));
  const fresh = await User.findById(user.id);
  assert.ok(fresh.lastActiveAt > new Date('2026-06-01'));
});
