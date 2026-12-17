import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';

test('authentication, CSRF and organization access', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const orgA = await store.createOrganization('Northwind Logistics');
  const orgB = await store.createOrganization('Contoso Freight');
  const user = await store.createUser({
    email: 'dispatcher@example.test',
    passwordHash,
    displayName: 'Dana',
  });
  await store.createMembership({ organizationId: orgA._id, userId: user._id, role: 'dispatcher' });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
  };
  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const login = (email, password) =>
    fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password }),
    });

  const cookiesOf = (response) =>
    response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');

  try {
    await t.test('rejects an unknown account with the same generic error', async () => {
      const response = await login('nobody@example.test', PASSWORD);
      const body = await response.json();

      assert.equal(response.status, 401);
      assert.equal(body.error.code, 'AUTH_INVALID_CREDENTIALS');
      assert.equal(body.error.message, 'Email or password is incorrect.');
      assert.equal(response.headers.getSetCookie().length, 0);
    });

    await t.test('rejects a wrong password without issuing a session', async () => {
      const response = await login('dispatcher@example.test', 'wrong-password-value');
      const body = await response.json();

      assert.equal(response.status, 401);
      assert.equal(body.error.code, 'AUTH_INVALID_CREDENTIALS');
      assert.equal(response.headers.getSetCookie().length, 0);
    });

    await t.test('refuses a foreign browser origin before checking credentials', async () => {
      const response = await fetch(`${base}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
        body: JSON.stringify({ email: 'dispatcher@example.test', password: PASSWORD }),
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'ORIGIN_NOT_ALLOWED');
    });

    let sessionCookie = '';
    let csrfToken = '';

    await t.test('signs in and sets a non-readable session cookie', async () => {
      const response = await login('dispatcher@example.test', PASSWORD);
      const body = await response.json();
      const rawCookies = response.headers.getSetCookie();

      assert.equal(response.status, 200);
      assert.equal(body.user.email, 'dispatcher@example.test');
      assert.equal(body.activeOrganizationId, String(orgA._id));
      assert.equal(body.organizations.length, 1);
      assert.equal(body.organizations[0].role, 'dispatcher');

      const sessionLine = rawCookies.find((line) => line.startsWith('sc_session='));
      const csrfLine = rawCookies.find((line) => line.startsWith('sc_csrf='));

      assert.ok(sessionLine, 'session cookie must be issued');
      assert.match(sessionLine, /HttpOnly/i);
      assert.match(sessionLine, /SameSite=Lax/i);
      assert.ok(!/Secure/i.test(sessionLine), 'test environment must not require HTTPS');
      assert.ok(csrfLine, 'csrf cookie must be issued');
      assert.ok(!/HttpOnly/i.test(csrfLine), 'csrf cookie must be readable by the app');

      sessionCookie = cookiesOf(response);
      csrfToken = body.csrfToken;
    });

    await t.test('returns the session for a valid cookie', async () => {
      const response = await fetch(`${base}/api/v1/auth/session`, {
        headers: { cookie: sessionCookie },
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.user.id, String(user._id));
      assert.equal(body.csrfToken, csrfToken);
    });

    await t.test('requires a session for the session endpoint', async () => {
      const response = await fetch(`${base}/api/v1/auth/session`);
      const body = await response.json();

      assert.equal(response.status, 401);
      assert.equal(body.error.code, 'AUTH_REQUIRED');
    });

    await t.test('rejects a mutation without the CSRF header', async () => {
      const response = await fetch(`${base}/api/v1/auth/session/active-organization`, {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ organizationId: String(orgA._id) }),
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'CSRF_REJECTED');
    });

    await t.test('rejects a mutation with a mismatched CSRF token', async () => {
      const response = await fetch(`${base}/api/v1/auth/session/active-organization`, {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
          'x-csrf-token': 'not-the-issued-token',
        },
        body: JSON.stringify({ organizationId: String(orgA._id) }),
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'CSRF_REJECTED');
    });

    await t.test('refuses an organization the user does not belong to', async () => {
      const response = await fetch(`${base}/api/v1/auth/session/active-organization`, {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({ organizationId: String(orgB._id) }),
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'ORGANIZATION_FORBIDDEN');
    });

    await t.test('keeps the active organization after a valid switch', async () => {
      const response = await fetch(`${base}/api/v1/auth/session/active-organization`, {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
          'x-csrf-token': csrfToken,
        },
        body: JSON.stringify({ organizationId: String(orgA._id) }),
      });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.activeOrganizationId, String(orgA._id));
    });

    await t.test('revokes the session on logout', async () => {
      const logout = await fetch(`${base}/api/v1/auth/logout`, {
        method: 'POST',
        headers: {
          cookie: sessionCookie,
          origin: CLIENT_ORIGIN,
          'x-csrf-token': csrfToken,
        },
      });
      assert.equal(logout.status, 204);

      const after = await fetch(`${base}/api/v1/auth/session`, {
        headers: { cookie: sessionCookie },
      });
      assert.equal(after.status, 401);

      const stored = await db
        .collection('sessions')
        .countDocuments({ userId: user._id, revokedAt: null });
      assert.equal(stored, 0);
    });

    await t.test('rate limits repeated failures for one account', async () => {
      const attempts = [];
      for (let index = 0; index < 11; index += 1) {
        attempts.push(await login('ratelimit@example.test', 'definitely-wrong'));
      }

      assert.equal(attempts[9].status, 401);
      assert.equal(attempts[10].status, 429);
      assert.equal((await attempts[10].json()).error.code, 'RATE_LIMITED');
      assert.ok(Number(attempts[10].headers.get('retry-after')) > 0);
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});
