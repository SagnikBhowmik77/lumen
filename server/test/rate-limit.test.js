// Own process (node --test runs each file separately), so low limits here don't affect other tests.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.LOGIN_RATE_LIMIT = '3';
process.env.REGISTER_RATE_LIMIT = '2';
// Imported after the limits are set, because config reads them once at import.
const { startTestServer } = await import('./helpers.js');

let t;
before(async () => { t = await startTestServer(); });
after(() => t.stop());

test('only failed logins count towards the login limit', async () => {
  const body = { name: 'Asha', email: 'limit@example.com', password: 'correct horse 1' };
  assert.equal((await t.api('POST', '/api/auth/register', { body })).status, 201);
  // Successful logins never use up the allowance.
  for (let i = 0; i < 5; i++) {
    assert.equal((await t.api('POST', '/api/auth/login', { body: { email: body.email, password: body.password } })).status, 200);
  }
  for (let i = 0; i < 3; i++) {
    assert.equal((await t.api('POST', '/api/auth/login', { body: { email: body.email, password: 'wrong wrong' } })).status, 401);
  }
  const blocked = await t.api('POST', '/api/auth/login', { body: { email: body.email, password: body.password } });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'rate_limited');
});

test('sign-ups are limited per network', async () => {
  // One registration was used by the test above.
  const reg = (n) => t.api('POST', '/api/auth/register', { body: { name: 'X', email: `x${n}@example.com`, password: 'correct horse 1' } });
  assert.equal((await reg(1)).status, 201);
  const blocked = await reg(2);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'rate_limited');
});
