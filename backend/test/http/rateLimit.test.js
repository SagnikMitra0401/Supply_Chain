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

test('a general authenticated rate limit rejects a burst per session', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const organization = await store.createOrganization('Northwind Logistics');
  const user = await store.createUser({ email: 'dispatcher@limit.test', passwordHash });
  await store.createMembership({
    organizationId: organization._id,
    userId: user._id,
    role: 'dispatcher',
  });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    // Small window so the burst is cheap to exercise; the login limiter is separate.
    rateLimit: { windowMs: 60000, max: 5 },
  };
  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const login = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email: 'dispatcher@limit.test', password: PASSWORD }),
    });
    assert.equal(login.status, 200);

    const cookie = login.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');

    const statuses = [];
    let limited;

    for (let index = 0; index < 7; index += 1) {
      const response = await fetch(`${base}/api/v1/shipments`, { headers: { cookie } });
      statuses.push(response.status);
      if (response.status === 429) {
        limited = response;
      }
    }

    assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
    assert.equal(statuses[5], 429);
    assert.equal(statuses[6], 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0, 'expected a Retry-After header');
    const limitedBody = await limited.json();
    assert.equal(limitedBody.error.code, 'RATE_LIMITED');
    assert.equal(
      limitedBody.error.retryAfterSeconds,
      Number(limited.headers.get('retry-after')),
      'the JSON body must carry the same retry hint as the header',
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});

test('the limiter is per session, so a second session is unaffected', { skip: SKIP }, async () => {
  const { uri } = testDatabase(MONGODB_URI);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const organization = await store.createOrganization('Northwind Logistics');
  const first = await store.createUser({ email: 'first@limit.test', passwordHash });
  const second = await store.createUser({ email: 'second@limit.test', passwordHash });
  for (const userId of [first._id, second._id]) {
    await store.createMembership({ organizationId: organization._id, userId, role: 'viewer' });
  }

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60000, max: 3 },
  };
  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const signIn = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(response.status, 200);
    return response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');
  };

  try {
    const firstCookie = await signIn('first@limit.test');
    const secondCookie = await signIn('second@limit.test');

    for (let index = 0; index < 3; index += 1) {
      const response = await fetch(`${base}/api/v1/shipments`, {
        headers: { cookie: firstCookie },
      });
      assert.equal(response.status, 200);
    }

    const exhausted = await fetch(`${base}/api/v1/shipments`, { headers: { cookie: firstCookie } });
    assert.equal(exhausted.status, 429);

    const other = await fetch(`${base}/api/v1/shipments`, { headers: { cookie: secondCookie } });
    assert.equal(other.status, 200, 'another session must not share the first session bucket');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});
