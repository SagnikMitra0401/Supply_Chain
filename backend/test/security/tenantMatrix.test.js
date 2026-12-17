import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { createCarrierStore } from '../../src/store/carriers.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };
const KOLKATA_BOX = '88.2,22.4,88.6,22.8';

test('cross-tenant authorization matrix', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const carrierStore = createCarrierStore(db);
  const passwordHash = await hashPassword(PASSWORD);

  const orgA = await store.createOrganization('Northwind Logistics');
  const orgB = await store.createOrganization('Contoso Freight');
  const owner = await store.createUser({ email: 'owner@northwind.test', passwordHash });
  const intruder = await store.createUser({ email: 'intruder@contoso.test', passwordHash });

  await store.createMembership({ organizationId: orgA._id, userId: owner._id, role: 'org_admin' });
  await store.createMembership({
    organizationId: orgB._id,
    userId: intruder._id,
    role: 'org_admin',
  });

  const carrierA = await carrierStore.create({
    organizationId: orgA._id,
    input: { name: 'Blue Dart Freight' },
  });
  const hubA = await db.collection('hubs').insertOne({
    organizationId: orgA._id,
    name: 'Kolkata DC',
    location: KOLKATA,
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const shipmentA = await db.collection('shipments').insertOne({
    organizationId: orgA._id,
    reference: 'ORG-A-1',
    referenceNormalized: 'ORG-A-1',
    mode: 'live',
    status: 'created',
    carrierId: carrierA._id,
    origin: { point: KOLKATA, label: 'Kolkata origin' },
    destination: { point: MUMBAI, label: 'Mumbai destination' },
    currentLocation: KOLKATA,
    locationType: 'operator_reported',
    locationObservedAt: new Date(),
    lastEventSequence: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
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

  const signIn = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(response.status, 200, `expected ${email} to sign in`);
    const body = await response.json();
    return {
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
      csrfToken: body.csrfToken,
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
        ...(method === 'GET' ? {} : { 'x-csrf-token': session.csrfToken }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  try {
    const ownerSession = await signIn('owner@northwind.test');
    const intruderSession = await signIn('intruder@contoso.test');

    await t.test('shipment read by id is hidden from a foreign organization', async () => {
      const response = await call(
        intruderSession,
        'GET',
        `/api/v1/shipments/${shipmentA.insertedId}`,
      );
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'SHIPMENT_NOT_FOUND');
    });

    await t.test('shipment list never includes a foreign shipment', async () => {
      const response = await call(intruderSession, 'GET', '/api/v1/shipments');
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).shipments, []);
    });

    await t.test('shipment creation cannot attach a foreign carrier', async () => {
      const response = await call(intruderSession, 'POST', '/api/v1/shipments', {
        reference: 'ORG-B-1',
        mode: 'live',
        origin: { point: KOLKATA },
        destination: { point: MUMBAI },
        carrierId: String(carrierA._id),
      });
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'CARRIER_NOT_FOUND');
    });

    await t.test('shipment status write is denied for a foreign shipment', async () => {
      const response = await call(
        intruderSession,
        'POST',
        `/api/v1/shipments/${shipmentA.insertedId}/status`,
        { status: 'in_transit' },
      );
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'SHIPMENT_NOT_FOUND');

      const stored = await db.collection('shipments').findOne({ _id: shipmentA.insertedId });
      assert.equal(stored.status, 'created', 'a refused write must not change state');
    });

    await t.test('shipment carrier assignment is denied for a foreign shipment', async () => {
      const response = await call(
        intruderSession,
        'POST',
        `/api/v1/shipments/${shipmentA.insertedId}/assign-carrier`,
        { carrierId: String(new ObjectId()) },
      );
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'SHIPMENT_NOT_FOUND');
    });

    await t.test('tracking events are hidden from a foreign organization', async () => {
      const response = await call(
        intruderSession,
        'GET',
        `/api/v1/shipments/${shipmentA.insertedId}/events`,
      );
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'SHIPMENT_NOT_FOUND');
    });

    await t.test('audit records are hidden from a foreign organization', async () => {
      const response = await call(
        intruderSession,
        'GET',
        `/api/v1/shipments/${shipmentA.insertedId}/audit`,
      );
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'SHIPMENT_NOT_FOUND');
    });

    await t.test('carrier list is scoped to the active organization', async () => {
      const response = await call(intruderSession, 'GET', '/api/v1/carriers');
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).carriers, []);
    });

    await t.test('hub list is scoped to the active organization', async () => {
      const response = await call(intruderSession, 'GET', '/api/v1/hubs');
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).hubs, []);

      const owned = await call(ownerSession, 'GET', '/api/v1/hubs');
      assert.deepEqual(
        (await owned.json()).hubs.map((hub) => hub.id),
        [String(hubA.insertedId)],
      );
    });

    await t.test('map viewport query cannot leak a foreign shipment', async () => {
      const response = await call(
        intruderSession,
        'GET',
        `/api/v1/map/shipments?bbox=${KOLKATA_BOX}`,
      );
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).shipments, []);
    });

    await t.test('analytics exclude a foreign shipment', async () => {
      const response = await call(intruderSession, 'GET', '/api/v1/analytics/overview');
      assert.equal(response.status, 200);
      assert.equal((await response.json()).overview.total, 0);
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
