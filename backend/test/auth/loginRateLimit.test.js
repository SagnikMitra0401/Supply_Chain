import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { testDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';
const LOGIN_MAX_FAILURES = 10;

async function start(t, label) {
  const { uri, name } = testDatabase(MONGODB_URI, label);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await db.dropDatabase();
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const organization = await store.createOrganization('Northwind Logistics');
  const user = await store.createUser({ email: 'operator@login.test', passwordHash });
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
    // Generous general limit so only the sign-in limiter is under test.
    rateLimit: { windowMs: 60000, max: 100000 },
  };
  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const signIn = (email, password) =>
    fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password }),
    });

  async function stop() {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await db.dropDatabase();
    await client.close();
  }

  return { signIn, stop };
}

test('ten successful sign-ins in the window all succeed', { skip: SKIP }, async (t) => {
  const { signIn, stop } = await start(t, 'loginregen');

  try {
    // Regression: the old limiter counted every attempt, so the 11th success
    // (and the one after the 10th) was rejected with 429.
    for (let index = 0; index < LOGIN_MAX_FAILURES + 2; index += 1) {
      const response = await signIn('operator@login.test', PASSWORD);
      assert.equal(response.status, 200, `sign-in #${index + 1} must succeed`);
    }
  } finally {
    await stop();
  }
});

test(
  'repeated failures still lock out and a correct password is refused during the lockout',
  { skip: SKIP },
  async (t) => {
    const { signIn, stop } = await start(t, 'loginlock');

    try {
      for (let index = 0; index < LOGIN_MAX_FAILURES; index += 1) {
        const response = await signIn('operator@login.test', 'wrong-password-value');
        assert.equal(response.status, 401, `failure #${index + 1} must be 401`);
      }

      const locked = await signIn('operator@login.test', PASSWORD);
      const body = await locked.json();

      assert.equal(locked.status, 429);
      assert.equal(body.error.code, 'RATE_LIMITED');
      assert.ok(Number(locked.headers.get('retry-after')) > 0);
      assert.equal(
        body.error.retryAfterSeconds,
        Number(locked.headers.get('retry-after')),
        'the body hint must match the header',
      );

      const stillLocked = await signIn('operator@login.test', PASSWORD);
      assert.equal(stillLocked.status, 429);
    } finally {
      await stop();
    }
  },
);

test(
  'an unknown email is rate limited the same way, without revealing existence',
  { skip: SKIP },
  async (t) => {
    const { signIn, stop } = await start(t, 'loginenum');

    try {
      for (let index = 0; index < LOGIN_MAX_FAILURES; index += 1) {
        const response = await signIn('nobody@login.test', 'wrong-password-value');
        assert.equal(response.status, 401);
        assert.equal((await response.json()).error.code, 'AUTH_INVALID_CREDENTIALS');
      }

      const locked = await signIn('nobody@login.test', 'wrong-password-value');
      assert.equal(locked.status, 429);
      assert.equal((await locked.json()).error.code, 'RATE_LIMITED');

      // A real account on the same instance is unaffected by the unknown one.
      const real = await signIn('operator@login.test', PASSWORD);
      assert.equal(real.status, 200);
    } finally {
      await stop();
    }
  },
);

test(
  'a successful sign-in after some failures resets the failure budget',
  { skip: SKIP },
  async (t) => {
    const { signIn, stop } = await start(t, 'loginreset');

    try {
      for (let index = 0; index < LOGIN_MAX_FAILURES - 1; index += 1) {
        const response = await signIn('operator@login.test', 'wrong-password-value');
        assert.equal(response.status, 401);
      }

      const success = await signIn('operator@login.test', PASSWORD);
      assert.equal(success.status, 200, 'nine failures must not block a correct sign-in');

      // The budget is reset, so a full fresh run of failures is required again.
      for (let index = 0; index < LOGIN_MAX_FAILURES; index += 1) {
        const response = await signIn('operator@login.test', 'wrong-password-value');
        assert.equal(response.status, 401, `post-reset failure #${index + 1} must be 401`);
      }

      const locked = await signIn('operator@login.test', PASSWORD);
      assert.equal(locked.status, 429);
    } finally {
      await stop();
    }
  },
);
