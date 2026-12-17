import test from 'node:test';
import assert from 'node:assert/strict';
import { createLogger } from '../../src/lib/logger.js';
import { createApp } from '../../src/http/app.js';
import { createAuthStore } from '../../src/auth/store.js';
import { hashPassword } from '../../src/auth/password.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { MongoClient } from 'mongodb';
import { once } from 'node:events';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';
const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

function configFor(uri, overrides = {}) {
  return {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    ...overrides,
  };
}

async function startServer({ uri, config }) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const organization = await store.createOrganization('Northwind Logistics');
  const user = await store.createUser({ email: 'dispatcher@mode.test', passwordHash });
  await store.createMembership({
    organizationId: organization._id,
    userId: user._id,
    role: 'dispatcher',
  });

  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  return { client, db, server, base: `http://127.0.0.1:${server.address().port}` };
}

async function stopServer({ client, db, server }) {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
  await resetTestDatabase(db);
  await client.close();
}

async function signIn(base, email) {
  const response = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  return {
    cookie: response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; '),
    csrfToken: body.csrfToken,
  };
}

function createShipment(base, session, reference, mode) {
  return fetch(`${base}/api/v1/shipments`, {
    method: 'POST',
    headers: {
      cookie: session.cookie,
      origin: CLIENT_ORIGIN,
      'content-type': 'application/json',
      'x-csrf-token': session.csrfToken,
    },
    body: JSON.stringify({
      reference,
      mode,
      origin: { point: KOLKATA },
      destination: { point: MUMBAI },
    }),
  });
}

test('simulation creation is allowed when the deployment enables it', { skip: SKIP }, async () => {
  const { uri } = testDatabase(MONGODB_URI);
  const running = await startServer({ uri, config: configFor(uri, { allowSimulation: true }) });

  try {
    const session = await signIn(running.base, 'dispatcher@mode.test');
    const live = await createShipment(running.base, session, 'MODE-1', 'live');
    const simulated = await createShipment(running.base, session, 'MODE-2', 'simulation');

    assert.equal(live.status, 201);
    assert.equal(simulated.status, 201);
    assert.equal((await simulated.json()).mode, 'simulation');
  } finally {
    await stopServer(running);
  }
});

test(
  'simulation creation is refused with a 403 when the deployment disables it',
  { skip: SKIP },
  async () => {
    const { uri } = testDatabase(MONGODB_URI);
    const running = await startServer({ uri, config: configFor(uri, { allowSimulation: false }) });

    try {
      const session = await signIn(running.base, 'dispatcher@mode.test');
      const simulated = await createShipment(running.base, session, 'MODE-3', 'simulation');
      const body = await simulated.json();

      assert.equal(simulated.status, 403);
      assert.equal(body.error.code, 'SIMULATION_DISABLED');

      const live = await createShipment(running.base, session, 'MODE-4', 'live');
      assert.equal(live.status, 201, 'live creation must keep working when simulation is off');

      const stored = await running.db
        .collection('shipments')
        .countDocuments({ referenceNormalized: 'MODE-3' });
      assert.equal(stored, 0, 'a refused simulation must not be persisted');
    } finally {
      await stopServer(running);
    }
  },
);
