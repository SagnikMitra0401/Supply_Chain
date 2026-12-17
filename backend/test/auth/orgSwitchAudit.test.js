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

test('switching the active organization writes an audit record', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const firstOrg = await store.createOrganization('Northwind Logistics');
  const secondOrg = await store.createOrganization('Contoso Freight');
  const user = await store.createUser({ email: 'multi@switch.test', passwordHash });
  await store.createMembership({
    organizationId: firstOrg._id,
    userId: user._id,
    role: 'org_admin',
  });
  await store.createMembership({
    organizationId: secondOrg._id,
    userId: user._id,
    role: 'org_admin',
  });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60000, max: 600 },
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
      body: JSON.stringify({ email: 'multi@switch.test', password: PASSWORD }),
    });
    assert.equal(login.status, 200);
    const loginBody = await login.json();
    const cookie = login.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');

    assert.equal(loginBody.activeOrganizationId, String(firstOrg._id));

    const switched = await fetch(`${base}/api/v1/auth/session/active-organization`, {
      method: 'POST',
      headers: {
        cookie,
        origin: CLIENT_ORIGIN,
        'content-type': 'application/json',
        'x-csrf-token': loginBody.csrfToken,
      },
      body: JSON.stringify({ organizationId: String(secondOrg._id) }),
    });
    assert.equal(switched.status, 200);
    assert.equal((await switched.json()).activeOrganizationId, String(secondOrg._id));

    const audits = await db
      .collection('auditLogs')
      .find({ action: 'organization.active_changed' })
      .toArray();

    assert.equal(audits.length, 1);
    const [entry] = audits;
    assert.equal(entry.resourceType, 'organization');
    assert.equal(String(entry.resourceId), String(secondOrg._id));
    assert.equal(String(entry.organizationId), String(secondOrg._id));
    assert.equal(String(entry.actorId), String(user._id));
    assert.equal(entry.actorType, 'user');
    assert.equal(entry.metadata.previousOrganizationId, String(firstOrg._id));
    assert.ok(entry.correlationId, 'the request correlation id must be recorded');
    assert.equal(entry.reason, null);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});
