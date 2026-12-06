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
const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };

test('hub tiers and zone capacity over HTTP', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI, 'zones');
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await db.dropDatabase();
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const orgA = await store.createOrganization('Northwind Logistics');
  const orgB = await store.createOrganization('Contoso Freight');
  const admin = await store.createUser({ email: 'admin@nw.test', passwordHash });
  const foreign = await store.createUser({ email: 'admin@co.test', passwordHash });
  await store.createMembership({ organizationId: orgA._id, userId: admin._id, role: 'org_admin' });
  await store.createMembership({
    organizationId: orgB._id,
    userId: foreign._id,
    role: 'org_admin',
  });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60_000, max: 10_000 },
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
    const body = await response.json();
    return {
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
      csrfToken: body.csrfToken,
    };
  };

  const auth = await signIn('admin@nw.test');
  const foreignAuth = await signIn('admin@co.test');

  const post = (path, body, session = auth) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        cookie: session.cookie,
        origin: CLIENT_ORIGIN,
        'content-type': 'application/json',
        'x-csrf-token': session.csrfToken,
      },
      body: JSON.stringify(body),
    });

  try {
    await t.test('creates a major hub with a region', async () => {
      const response = await post('/api/v1/hubs', {
        name: 'Kolkata Major',
        location: KOLKATA,
        tier: 'major',
        region: 'east',
      });
      assert.equal(response.status, 201);
      const hub = await response.json();
      assert.equal(hub.tier, 'major');
      assert.equal(hub.region, 'east');
    });

    await t.test('a hub created without a tier reads as local', async () => {
      const response = await post('/api/v1/hubs', { name: 'Kolkata Local', location: KOLKATA });
      assert.equal(response.status, 201);
      assert.equal((await response.json()).tier, 'local');
    });

    let hubId;
    await t.test('creates a zone with pooled capacity on a hub', async () => {
      const hubResponse = await post('/api/v1/hubs', { name: 'Zone Hub', location: KOLKATA });
      hubId = (await hubResponse.json()).id;

      const response = await post(`/api/v1/hubs/${hubId}/zones`, {
        name: 'Cold',
        capacityUnits: 250,
      });
      assert.equal(response.status, 201);
      const zone = await response.json();
      assert.equal(zone.hubId, hubId);
      assert.equal(zone.name, 'cold');
      assert.equal(zone.capacityUnits, 250);
    });

    await t.test('rejects a duplicate zone name in the same hub', async () => {
      const response = await post(`/api/v1/hubs/${hubId}/zones`, {
        name: 'cold',
        capacityUnits: 10,
      });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error.code, 'HUB_ZONE_TAKEN');
    });

    await t.test('rejects a zone with no capacity', async () => {
      const response = await post(`/api/v1/hubs/${hubId}/zones`, {
        name: 'ambient',
        capacityUnits: 0,
      });
      assert.equal(response.status, 400);
    });

    await t.test('lists zones for a hub', async () => {
      const response = await fetch(`${base}/api/v1/hubs/${hubId}/zones`, {
        headers: { cookie: auth.cookie, origin: CLIENT_ORIGIN },
      });
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.zones.length, 1);
      assert.equal(body.zones[0].name, 'cold');
    });

    await t.test('another organization cannot attach a zone to this hub', async () => {
      const response = await post(
        `/api/v1/hubs/${hubId}/zones`,
        { name: 'cold', capacityUnits: 5 },
        foreignAuth,
      );
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'HUB_NOT_FOUND');
    });

    await t.test('another organization sees no zones for this hub', async () => {
      const response = await fetch(`${base}/api/v1/hubs/${hubId}/zones`, {
        headers: { cookie: foreignAuth.cookie, origin: CLIENT_ORIGIN },
      });
      assert.equal(response.status, 200);
      assert.deepEqual((await response.json()).zones, []);
    });

    await t.test('a shipment is created as a delivery leg by default', async () => {
      const response = await post('/api/v1/shipments', {
        reference: 'LEG-1',
        mode: 'live',
        origin: { point: KOLKATA, label: 'Kolkata' },
        destination: { point: { type: 'Point', coordinates: [72.8777, 19.076] }, label: 'Mumbai' },
      });
      assert.equal(response.status, 201);
      const shipment = await response.json();
      assert.equal(shipment.kind, 'delivery');
      assert.equal(shipment.orderId, null);
      assert.equal(shipment.fromHubId, null);
    });

    await t.test('a shipment can declare a transfer leg tied to an order and hubs', async () => {
      const response = await post('/api/v1/shipments', {
        reference: 'LEG-2',
        mode: 'live',
        kind: 'transfer',
        orderId: '65f1a2b3c4d5e6f708192a3b',
        fromHubId: '65f1a2b3c4d5e6f708192a3c',
        toHubId: '65f1a2b3c4d5e6f708192a3d',
        origin: { point: KOLKATA, label: 'Kolkata' },
        destination: { point: { type: 'Point', coordinates: [72.8777, 19.076] }, label: 'Mumbai' },
      });
      assert.equal(response.status, 201);
      const shipment = await response.json();
      assert.equal(shipment.kind, 'transfer');
      assert.equal(shipment.orderId, '65f1a2b3c4d5e6f708192a3b');
      assert.equal(shipment.fromHubId, '65f1a2b3c4d5e6f708192a3c');
      assert.equal(shipment.toHubId, '65f1a2b3c4d5e6f708192a3d');
    });

    await t.test('an unknown shipment kind is rejected', async () => {
      const response = await post('/api/v1/shipments', {
        reference: 'LEG-3',
        mode: 'live',
        kind: 'teleport',
        origin: { point: KOLKATA, label: 'Kolkata' },
        destination: { point: { type: 'Point', coordinates: [72.8777, 19.076] }, label: 'Mumbai' },
      });
      assert.equal(response.status, 400);
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
