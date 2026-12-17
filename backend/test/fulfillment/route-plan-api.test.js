import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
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

const point = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
const CHENNAI = point(80.2707, 13.0827);
const COIMBATORE = point(76.9558, 11.0168);
const KOLKATA = point(88.3639, 22.5726);
const DURGAPUR = point(87.3119, 23.5204);
const DURGAPUR_CUSTOMER = point(87.35, 23.55);

// N8: the plan read is a read. It must name the whole road before a leg exists,
// and it must agree with the legs the receive gate creates afterwards.
test('the route plan names every hop before dispatch and follows the receive gate', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Long Road Logistics');
  const admin = await auth.createUser({ email: 'routeplan@nw.test', passwordHash });
  await auth.createMembership({ organizationId: org._id, userId: admin._id, role: 'org_admin' });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60_000, max: 20_000 },
  };
  const app = createApp({
    config,
    logger: createLogger('error', { log() {}, error() {} }),
    checkDatabase: async () => ({ latencyMs: 1 }),
    db,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
    body: JSON.stringify({ email: 'routeplan@nw.test', password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  const call = (method, path, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        cookie: login.headers
          .getSetCookie()
          .map((line) => line.split(';')[0])
          .join('; '),
        origin: CLIENT_ORIGIN,
        'x-csrf-token': loginBody.csrfToken,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  try {
    const tamilNadu = await (await call('POST', '/api/v1/network-zones', {
      name: 'Tamil Nadu',
      maxDeliveryRadiusKm: 600,
    })).json();
    const westBengal = await (await call('POST', '/api/v1/network-zones', {
      name: 'West Bengal',
      maxDeliveryRadiusKm: 600,
    })).json();

    const makeHub = async (hubName, location) =>
      (await call('POST', '/api/v1/hubs', { name: hubName, location })).json();
    const chennai = await makeHub('Chennai Major', CHENNAI);
    const coimbatore = await makeHub('Coimbatore Minor', COIMBATORE);
    const kolkata = await makeHub('Kolkata Major', KOLKATA);
    const durgapur = await makeHub('Durgapur Minor', DURGAPUR);

    for (const [hub, body] of [
      [chennai, { role: 'major', networkZoneId: tamilNadu.id }],
      [coimbatore, { role: 'minor', networkZoneId: tamilNadu.id, coverageRadiusKm: 150 }],
      [kolkata, { role: 'major', networkZoneId: westBengal.id }],
      [durgapur, { role: 'minor', networkZoneId: westBengal.id, coverageRadiusKm: 120 }],
    ]) {
      assert.equal((await call('PATCH', `/api/v1/hubs/${hub.id}/network`, body)).status, 200);
    }

    const stores = new Map();
    for (const [areaName, hub] of [
      ['Coimbatore Store', coimbatore],
      ['Chennai Consolidation', chennai],
      ['Kolkata Linehaul', kolkata],
      ['Durgapur Local', durgapur],
    ]) {
      const area = await (await call('POST', '/api/v1/storage-areas', {
        name: areaName,
        capacityUnits: 400,
      })).json();
      assert.equal(
        (await call('POST', `/api/v1/storage-areas/${area.id}/hubs`, { hubId: hub.id })).status,
        200,
      );
      stores.set(hub.id, area);
    }

    const product = await (await call('POST', '/api/v1/products', {
      sku: 'LONGROAD-1',
      name: 'Brass gate valve 15 mm',
      unit: 'each',
      reorderPointUnits: 20,
    })).json();
    const service = await (await call('POST', '/api/v1/transport-services', {
      code: 'LONG-ROAD',
      name: 'Road 24h',
      mode: 'road',
      serviceLevel: 'standard',
      transitHours: 24,
      capacityUnits: 6,
    })).json();

    // The item is present in one minor hub in Tamil Nadu and nowhere else.
    assert.equal(
      (
        await call('POST', '/api/v1/inventory/receipts', {
          hubId: coimbatore.id,
          storageAreaId: stores.get(coimbatore.id).id,
          productId: product.id,
          quantity: 40,
          mode: 'live',
        })
      ).status,
      201,
    );

    const placed = await (await call('POST', '/api/v1/orders', {
      reference: 'LONG-ROAD-1',
      mode: 'live',
      serviceLevel: 'standard',
      transportServiceId: service.id,
      destination: { point: DURGAPUR_CUSTOMER, label: 'Durgapur customer' },
      lines: [{ productId: product.id, quantity: 10 }],
    })).json();

    // Before allocation there is nothing to plan, and the read still answers.
    const unallocated = await (await call('GET', `/api/v1/orders/${placed.id}/route-plan`)).json();
    assert.deepEqual(unallocated.routePlan.hops, []);
    assert.equal(unallocated.routePlan.zoneBasis, null);

    assert.equal((await call('POST', `/api/v1/orders/${placed.id}/allocate`)).status, 200);

    const plannedResponse = await call('GET', `/api/v1/orders/${placed.id}/route-plan`);
    assert.equal(plannedResponse.status, 200);
    const planned = (await plannedResponse.json()).routePlan;

    // The road the owner described: TN minor -> TN major -> WB major -> WB minor -> customer.
    assert.deepEqual(
      planned.hops.map((hop) => [
        hop.hopIndex,
        hop.kind,
        hop.fromHub.name,
        hop.toHub?.name ?? 'customer',
        hop.status,
      ]),
      [
        [0, 'transfer', 'Coimbatore Minor', 'Chennai Major', 'planned'],
        [1, 'transfer', 'Chennai Major', 'Kolkata Major', 'planned'],
        [2, 'transfer', 'Kolkata Major', 'Durgapur Minor', 'planned'],
        [3, 'delivery', 'Durgapur Minor', 'customer', 'planned'],
      ],
    );
    assert.deepEqual(
      planned.hops.map((hop) => hop.toHub?.zoneName ?? null),
      ['Tamil Nadu', 'West Bengal', 'West Bengal', null],
    );
    assert.equal(planned.hops.every((hop) => hop.hopCount === 4), true);
    assert.equal(planned.hops.every((hop) => hop.quantity === 10), true);
    assert.equal(planned.zoneBasis, 'nearestMajor');

    // The read wrote nothing: no plan row, no leg.
    assert.equal(
      await db.collection('orderLegPlans').countDocuments({ orderId: new ObjectId(placed.id) }),
      0,
    );
    assert.equal(
      await db.collection('shipments').countDocuments({ orderId: new ObjectId(placed.id) }),
      0,
    );

    assert.equal((await call('POST', `/api/v1/orders/${placed.id}/dispatch`)).status, 200);
    const dispatchedPlan = (await (await call('GET', `/api/v1/orders/${placed.id}/route-plan`)).json())
      .routePlan;
    assert.deepEqual(
      dispatchedPlan.hops.map((hop) => hop.status),
      ['active', 'planned', 'planned', 'planned'],
    );

    // Walk each transfer hop through the receive gate. Every hop is 10 units at a
    // capacity of 6, so each leaves as two parts.
    for (const hopIndex of [0, 1, 2]) {
      const detail = await (await call('GET', `/api/v1/orders/${placed.id}`)).json();
      const open = detail.shipments.filter(
        (leg) => leg.kind === 'transfer' && leg.status !== 'delivered',
      );
      assert.equal(open.length, 2, `hop ${hopIndex + 1} left as two parts`);
      assert.deepEqual(
        open.map((leg) => leg.partIndex),
        [1, 2],
      );
      for (const leg of open) {
        const received = await call('POST', `/api/v1/shipments/${leg.id}/receive`);
        assert.equal(received.status, 200, await received.text());
      }
    }

    const afterReceipts = (await (await call('GET', `/api/v1/orders/${placed.id}/route-plan`)).json())
      .routePlan;
    assert.deepEqual(
      afterReceipts.hops.map((hop) => hop.status),
      ['received', 'received', 'received', 'active'],
    );

    const finalDetail = await (await call('GET', `/api/v1/orders/${placed.id}`)).json();
    // The delivery hop is also 10 units at a capacity of 6, so it has two parts.
    const deliveryLegs = finalDetail.shipments.filter((leg) => leg.kind === 'delivery');
    assert.equal(deliveryLegs.length, 2);
    for (const leg of deliveryLegs) {
      for (const status of ['in_transit', 'delivered']) {
        assert.equal(
          (await call('POST', `/api/v1/shipments/${leg.id}/status`, { status })).status,
          200,
        );
      }
    }

    const delivered = (await (await call('GET', `/api/v1/orders/${placed.id}/route-plan`)).json())
      .routePlan;
    assert.deepEqual(
      delivered.hops.map((hop) => hop.status),
      ['received', 'received', 'received', 'delivered'],
    );

    const journey = await (await call('GET', `/api/v1/orders/${placed.id}/journey`)).json();
    assert.equal(journey.stage, 'delivered');
    assert.equal(journey.progressPercent, 100);
    assert.equal(journey.legs.filter((leg) => leg.kind === 'transfer').length, 6);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
