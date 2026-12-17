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
const DAY_MS = 24 * 60 * 60 * 1000;

test('analytics overview and throughput are named, scoped pipelines', { skip: SKIP }, async (t) => {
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
  const admin = await store.createUser({ email: 'admin@northwind.test', passwordHash });
  const viewer = await store.createUser({ email: 'viewer@northwind.test', passwordHash });
  const foreign = await store.createUser({ email: 'admin@contoso.test', passwordHash });
  await store.createMembership({ organizationId: orgA._id, userId: admin._id, role: 'org_admin' });
  await store.createMembership({ organizationId: orgA._id, userId: viewer._id, role: 'viewer' });
  await store.createMembership({
    organizationId: orgB._id,
    userId: foreign._id,
    role: 'org_admin',
  });

  const carrier = await db.collection('carriers').insertOne({
    organizationId: orgA._id,
    name: 'Blue Line Cargo',
    integrationType: 'manual',
    integrationStatus: 'not_connected',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const now = Date.now();
  const today = new Date(now - 2 * 60 * 60 * 1000);
  const yesterday = new Date(now - DAY_MS);
  const before = new Date(now - 2 * DAY_MS);
  const longAgo = new Date(now - 40 * DAY_MS);

  let reference = 0;
  const shipment = (organizationId, { mode, status, createdAt, carrierId = null }) => {
    reference += 1;
    const ref = `AN-${reference}`;
    return {
      organizationId,
      reference: ref,
      referenceNormalized: ref.toLowerCase(),
      mode,
      status,
      carrierId,
      origin: null,
      destination: null,
      currentLocation: null,
      locationType: 'unknown',
      createdAt,
      updatedAt: createdAt,
    };
  };

  await db.collection('shipments').insertMany([
    shipment(orgA._id, { mode: 'live', status: 'in_transit', createdAt: today }),
    shipment(orgA._id, {
      mode: 'live',
      status: 'delayed',
      createdAt: today,
      carrierId: carrier.insertedId,
    }),
    shipment(orgA._id, { mode: 'live', status: 'delivered', createdAt: yesterday }),
    shipment(orgA._id, { mode: 'live', status: 'exception', createdAt: before }),
    shipment(orgA._id, { mode: 'simulation', status: 'in_transit', createdAt: today }),
    shipment(orgA._id, { mode: 'live', status: 'delivered', createdAt: longAgo }),
    shipment(orgB._id, { mode: 'live', status: 'delayed', createdAt: today }),
  ]);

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

  const login = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    const body = await response.json();
    assert.equal(response.status, 200, `expected ${email} to sign in`);
    return {
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
      body,
    };
  };

  const read = async (session, path) => {
    const response = await fetch(`${base}/api/v1/analytics${path}`, {
      headers: { cookie: session.cookie },
    });
    return { status: response.status, body: await response.json() };
  };

  try {
    let adminSession;

    await t.test('requires a session before any chart is readable', async () => {
      const response = await fetch(`${base}/api/v1/analytics/overview`);
      assert.equal(response.status, 401);
      assert.equal((await response.json()).error.code, 'AUTH_REQUIRED');
    });

    await t.test('counts live shipments by status and excludes simulation by default', async () => {
      adminSession = await login('admin@northwind.test');
      const { status, body } = await read(adminSession, '/overview');

      assert.equal(status, 200);
      assert.equal(body.overview.pipeline, 'shipmentCountsByStatus');
      assert.equal(body.overview.mode, 'live');
      assert.equal(body.overview.carrierId, null);
      assert.equal(body.overview.window.timeZone, 'UTC');
      assert.equal(body.overview.total, 4);
      assert.deepEqual(
        [...body.overview.byStatus].sort((left, right) => left.status.localeCompare(right.status)),
        [
          { status: 'delayed', count: 1 },
          { status: 'delivered', count: 1 },
          { status: 'exception', count: 1 },
          { status: 'in_transit', count: 1 },
        ],
      );
      assert.ok(!Number.isNaN(Date.parse(body.overview.generatedAt)));
      assert.ok(!Number.isNaN(Date.parse(body.overview.window.from)));
      assert.ok(!Number.isNaN(Date.parse(body.overview.window.to)));
      assert.equal(body.overview.window.days, 7);
    });

    await t.test('never counts another organization shipments', async () => {
      const foreignSession = await login('admin@contoso.test');
      const { status, body } = await read(foreignSession, '/overview');

      assert.equal(status, 200);
      assert.equal(body.overview.total, 1);
      assert.deepEqual(body.overview.byStatus, [{ status: 'delayed', count: 1 }]);
    });

    await t.test('returns one bucket per day with gaps zero-filled', async () => {
      const { status, body } = await read(adminSession, '/throughput?days=3');

      assert.equal(status, 200);
      assert.equal(body.throughput.pipeline, 'shipmentThroughputByDay');
      assert.equal(body.throughput.days.length, 3);
      assert.equal(body.throughput.total, 4);
      assert.equal(body.throughput.days.at(-1).count, 2);
      assert.equal(body.throughput.days.at(-2).count, 1);
      assert.equal(body.throughput.days[0].count, 1);
      assert.match(body.throughput.days.at(-1).date, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(body.throughput.window.days, 3);
    });

    await t.test('accepts an explicit simulation mode and a carrier filter', async () => {
      const simulation = await read(adminSession, '/overview?mode=simulation');
      assert.equal(simulation.body.overview.mode, 'simulation');
      assert.equal(simulation.body.overview.total, 1);

      const carrierScoped = await read(adminSession, `/overview?carrierId=${carrier.insertedId}`);
      assert.equal(carrierScoped.body.overview.carrierId, String(carrier.insertedId));
      assert.equal(carrierScoped.body.overview.total, 1);
      assert.deepEqual(carrierScoped.body.overview.byStatus, [{ status: 'delayed', count: 1 }]);
    });

    await t.test(
      'returns zero for days with no shipments instead of inventing numbers',
      async () => {
        const { status, body } = await read(adminSession, '/throughput?days=2&mode=live');

        assert.equal(status, 200);
        assert.equal(body.throughput.days.length, 2);
        assert.equal(body.throughput.total, 3);
        assert.deepEqual(
          body.throughput.days.map((day) => day.count),
          [1, 2],
        );

        const wider = await read(adminSession, '/throughput?days=90&mode=live');
        assert.equal(wider.body.throughput.days.length, 90);
        assert.equal(
          wider.body.throughput.days.filter((day) => day.count > 0).length,
          4,
          'zero days are still present in the series',
        );
        assert.equal(wider.body.throughput.total, 5);
      },
    );

    await t.test('lets a viewer read analytics', async () => {
      const viewerSession = await login('viewer@northwind.test');
      const { status, body } = await read(viewerSession, '/overview');

      assert.equal(status, 200);
      assert.equal(body.overview.total, 4);
    });

    await t.test('counts hub-to-hub volume and names the coverage gaps', async () => {
      const zoneWest = await db.collection('networkZones').insertOne({
        organizationId: orgA._id,
        name: 'West',
        maxDeliveryRadiusKm: 300,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      // A zone with no major is one of the two coverage gaps the chart reports.
      await db.collection('networkZones').insertOne({
        organizationId: orgA._id,
        name: 'East',
        maxDeliveryRadiusKm: 300,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const hubA = await db.collection('hubs').insertOne({
        organizationId: orgA._id,
        name: 'Pune Major',
        networkRole: 'major',
        networkZoneId: zoneWest.insertedId,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const hubB = await db.collection('hubs').insertOne({
        organizationId: orgA._id,
        name: 'Nashik Minor',
        networkRole: 'minor',
        networkZoneId: zoneWest.insertedId,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.collection('hubs').insertOne({
        organizationId: orgA._id,
        name: 'Loose Hub',
        networkRole: null,
        networkZoneId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const transfer = (createdAt, quantity) => ({
        organizationId: orgA._id,
        reference: `TR-${quantity}-${createdAt.getTime()}`,
        referenceNormalized: `tr-${quantity}-${createdAt.getTime()}`,
        mode: 'live',
        status: 'delivered',
        kind: 'transfer',
        fromHubId: hubA.insertedId,
        toHubId: hubB.insertedId,
        quantity,
        createdAt,
        updatedAt: createdAt,
      });
      await db.collection('shipments').insertMany([
        transfer(today, 4),
        transfer(yesterday, 6),
        transfer(longAgo, 9),
      ]);

      // N7c: exceptions are grouped per satellite and its parent major, and a
      // satellite without a valid parent is its own coverage gap.
      const satellite = await db.collection('hubs').insertOne({
        organizationId: orgA._id,
        name: 'Goa Satellite',
        networkRole: 'satellite',
        parentHubId: hubA.insertedId,
        coverageRadiusKm: 30,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.collection('hubs').insertOne({
        organizationId: orgA._id,
        name: 'Lonely Satellite',
        networkRole: 'satellite',
        parentHubId: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      await db.collection('shipments').insertMany([
        {
          organizationId: orgA._id,
          reference: 'SAT-EXC-1',
          referenceNormalized: 'sat-exc-1',
          mode: 'live',
          status: 'exception',
          kind: 'delivery',
          fromHubId: hubA.insertedId,
          toHubId: satellite.insertedId,
          quantity: 2,
          createdAt: today,
          updatedAt: today,
        },
        {
          organizationId: orgA._id,
          reference: 'SAT-LATE-1',
          referenceNormalized: 'sat-late-1',
          mode: 'live',
          status: 'delayed',
          kind: 'delivery',
          fromHubId: satellite.insertedId,
          toHubId: null,
          quantity: 2,
          createdAt: today,
          updatedAt: today,
        },
      ]);

      const { status, body } = await read(adminSession, '/network?days=7');

      assert.equal(status, 200);
      assert.equal(body.network.pipeline, 'hubToHubVolumeByPair');
      assert.equal(body.network.pairs.length, 1, 'one hub pair in the window');
      assert.equal(body.network.pairs[0].fromHubName, 'Pune Major');
      assert.equal(body.network.pairs[0].toHubName, 'Nashik Minor');
      assert.equal(body.network.pairs[0].count, 2);
      assert.equal(body.network.pairs[0].units, 10);
      assert.deepEqual(body.network.coverage, {
        hubsWithoutZone: 1,
        zonesWithoutMajor: 1,
        hubsWithoutParent: 1,
      });

      assert.equal(body.network.satellites.length, 2);
      const goa = body.network.satellites.find(
        (row) => row.satelliteHubName === 'Goa Satellite',
      );
      assert.equal(goa.satelliteHubId, String(satellite.insertedId));
      assert.equal(goa.parentHubName, 'Pune Major');
      assert.equal(goa.exceptionCount, 1);
      assert.equal(goa.delayedCount, 1);
      const lonely = body.network.satellites.find(
        (row) => row.satelliteHubName === 'Lonely Satellite',
      );
      assert.equal(lonely.parentHubName, null, 'an invalid parent is reported, not invented');
      assert.equal(lonely.exceptionCount, 0);

      const foreignSession = await login('admin@contoso.test');
      const foreign = await read(foreignSession, '/network');
      assert.equal(foreign.body.network.pairs.length, 0, 'another organization sees no pairs');
      assert.deepEqual(foreign.body.network.satellites, []);
      assert.deepEqual(foreign.body.network.coverage, {
        hubsWithoutZone: 0,
        zonesWithoutMajor: 0,
        hubsWithoutParent: 0,
      });
    });

    await t.test('rejects invalid ranges, modes, time zones and carriers', async () => {
      for (const query of [
        '?days=0',
        '?days=91',
        '?days=week',
        '?mode=nearline',
        '?timezone=Mars%2FOlympus',
        '?carrierId=not-an-id',
      ]) {
        const { status, body } = await read(adminSession, `/overview${query}`);
        assert.equal(status, 400, `expected 400 for ${query}`);
        assert.equal(body.error.code, 'INVALID_INPUT');
      }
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
