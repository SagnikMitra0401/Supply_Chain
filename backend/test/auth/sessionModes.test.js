import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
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
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

async function runWithConfig(t, label, configOverrides, run) {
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
  const admin = await store.createUser({ email: 'admin@session.test', passwordHash });
  const viewer = await store.createUser({ email: 'viewer@session.test', passwordHash });
  for (const [userId, role] of [
    [admin._id, 'org_admin'],
    [viewer._id, 'viewer'],
  ]) {
    await store.createMembership({ organizationId: organization._id, userId, role });
  }

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    rateLimit: { windowMs: 60000, max: 600 },
    ...configOverrides,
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
    return {
      body: await response.json(),
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
    };
  };

  const call = (session, method, path, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        cookie: session.cookie,
        ...(body === undefined
          ? {}
          : { origin: CLIENT_ORIGIN, 'content-type': 'application/json' }),
        ...(method === 'GET' ? {} : { 'x-csrf-token': session.body.csrfToken }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  try {
    await run({ base, db, store, call, signIn, organization });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await db.dropDatabase();
    await client.close();
  }
}

test(
  'allowedModes reports live and simulation when the server permits it',
  { skip: SKIP },
  async (t) => {
    await runWithConfig(t, 'modeson', { allowSimulation: true }, async ({ call, signIn }) => {
      const login = await signIn('viewer@session.test');
      assert.deepEqual(login.body.allowedModes, ['live', 'simulation']);

      const session = await call(login, 'GET', '/api/v1/auth/session');
      const body = await session.json();
      assert.deepEqual(body.allowedModes, ['live', 'simulation']);
    });
  },
);

test(
  'allowedModes reports live only when the server disables simulation',
  { skip: SKIP },
  async (t) => {
    await runWithConfig(t, 'modesoff', { allowSimulation: false }, async ({ call, signIn }) => {
      const login = await signIn('viewer@session.test');
      assert.deepEqual(login.body.allowedModes, ['live']);

      const session = await call(login, 'GET', '/api/v1/auth/session');
      const body = await session.json();
      assert.deepEqual(body.allowedModes, ['live']);
    });
  },
);

test('hub routes list and create with the right permissions', { skip: SKIP }, async (t) => {
  await runWithConfig(t, 'hubs', { allowSimulation: true }, async ({ base, call, signIn, db }) => {
    const admin = await signIn('admin@session.test');
    const viewer = await signIn('viewer@session.test');

    await t.test('requires a session to list hubs', async () => {
      const response = await fetch(`${base}/api/v1/hubs`);
      assert.equal(response.status, 401);
      assert.equal((await response.json()).error.code, 'AUTH_REQUIRED');
    });

    await t.test('creates a hub for an administrator', async () => {
      const response = await call(admin, 'POST', '/api/v1/hubs', {
        name: 'Mumbai DC',
        location: MUMBAI,
      });
      const body = await response.json();

      assert.equal(response.status, 201);
      assert.equal(body.name, 'Mumbai DC');
      assert.equal(body.status, 'active');
      assert.deepEqual(body.location, MUMBAI);
      assert.match(response.headers.get('location'), /^\/api\/v1\/hubs\/[a-f0-9]{24}$/);
      assert.ok(body.createdAt);
      assert.ok(body.updatedAt);

      const stored = await db.collection('hubs').findOne({ _id: new ObjectId(body.id) });
      assert.equal(stored.name, 'Mumbai DC');
    });

    await t.test('lists hubs for any shipment reader', async () => {
      const response = await call(viewer, 'GET', '/api/v1/hubs');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.hubs.length, 1);
      assert.equal(body.hubs[0].name, 'Mumbai DC');
    });

    await t.test('refuses hub creation for a viewer', async () => {
      const response = await call(viewer, 'POST', '/api/v1/hubs', {
        name: 'Viewer Hub',
        location: MUMBAI,
      });
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'PERMISSION_DENIED');
    });

    await t.test('refuses hub creation without the CSRF header', async () => {
      const response = await fetch(`${base}/api/v1/hubs`, {
        method: 'POST',
        headers: {
          cookie: admin.cookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ name: 'No CSRF Hub', location: MUMBAI }),
      });
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'CSRF_REJECTED');
    });

    await t.test('rejects a hub with an invalid location', async () => {
      const response = await call(admin, 'POST', '/api/v1/hubs', {
        name: 'Bad Hub',
        location: { type: 'Point', coordinates: [200, 95] },
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, 'INVALID_INPUT');
    });
  });
});
