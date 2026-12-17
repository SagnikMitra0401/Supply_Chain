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

const point = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
const PUNE = point(73.8567, 18.5204);
const NASHIK = point(73.7898, 19.9975);
const GOA = point(73.8278, 15.4909);

test('inventory overview and movement ledger are derived, scoped and mode-safe', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Northwind Logistics');
  const admin = await auth.createUser({ email: 'overview@nw.test', passwordHash });
  await auth.createMembership({ organizationId: org._id, userId: admin._id, role: 'org_admin' });
  const otherOrg = await auth.createOrganization('Other Company');
  const otherAdmin = await auth.createUser({ email: 'other@oc.test', passwordHash });
  await auth.createMembership({
    organizationId: otherOrg._id,
    userId: otherAdmin._id,
    role: 'org_admin',
  });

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

  const login = async (email) => {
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
  const callFor = (session) => (method, path, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        cookie: session.cookie,
        origin: CLIENT_ORIGIN,
        'x-csrf-token': session.csrfToken,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const call = callFor(await login('overview@nw.test'));
  const otherCall = callFor(await login('other@oc.test'));

  try {
    const west = await (
      await call('POST', '/api/v1/network-zones', { name: 'West', maxDeliveryRadiusKm: 200 })
    ).json();
    const pune = await (
      await call('POST', '/api/v1/hubs', { name: 'Pune Major', location: PUNE })
    ).json();
    const nashik = await (
      await call('POST', '/api/v1/hubs', { name: 'Nashik Minor', location: NASHIK })
    ).json();
    const goa = await (
      await call('POST', '/api/v1/hubs', { name: 'Goa Depot', location: GOA })
    ).json();
    assert.equal(
      (
        await call('PATCH', `/api/v1/hubs/${pune.id}/network`, {
          role: 'major',
          networkZoneId: west.id,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await call('PATCH', `/api/v1/hubs/${nashik.id}/network`, {
          role: 'minor',
          networkZoneId: west.id,
          coverageRadiusKm: 120,
        })
      ).status,
      200,
    );

    const puneStore = await (
      await call('POST', '/api/v1/storage-areas', { name: 'Pune Store', capacityUnits: 200 })
    ).json();
    const nashikStore = await (
      await call('POST', '/api/v1/storage-areas', { name: 'Nashik Store', capacityUnits: 200 })
    ).json();
    for (const [area, hub] of [
      [puneStore, pune],
      [nashikStore, nashik],
    ]) {
      assert.equal(
        (await call('POST', `/api/v1/storage-areas/${area.id}/hubs`, { hubId: hub.id })).status,
        200,
      );
    }

    const valve = await (
      await call('POST', '/api/v1/products', {
        sku: 'OV-VALVE',
        name: 'Valve',
        unit: 'each',
        reorderPointUnits: 10,
      })
    ).json();
    const gasket = await (
      await call('POST', '/api/v1/products', { sku: 'OV-GASKET', name: 'Gasket', unit: 'each' })
    ).json();
    const bolt = await (
      await call('POST', '/api/v1/products', {
        sku: 'OV-BOLT',
        name: 'Bolt',
        unit: 'each',
        reorderPointUnits: 10,
        shelfLifeDays: 30,
      })
    ).json();
    const service = await (
      await call('POST', '/api/v1/transport-services', {
        code: 'OV-ROAD',
        name: 'Road 12h',
        mode: 'road',
        serviceLevel: 'standard',
        transitHours: 12,
        capacityUnits: 100,
      })
    ).json();

    const receive = (hub, area, product, quantity, mode = 'live', lotCode = null) =>
      call('POST', '/api/v1/inventory/receipts', {
        hubId: hub.id,
        storageAreaId: area.id,
        productId: product.id,
        quantity,
        mode,
        ...(lotCode ? { lotCode } : {}),
      });

    // Valve: 30 at the major, sold 6 to a Nashik customer so 6 are in transit.
    assert.equal((await receive(pune, puneStore, valve, 30, 'live', 'LOT-V1')).status, 201);
    // Gasket: no reorder point, so 5 at the major is never "low".
    assert.equal((await receive(pune, puneStore, gasket, 5)).status, 201);
    // Bolt: 4 at the minor against a reorder point of 10 is the one low line.
    assert.equal((await receive(nashik, nashikStore, bolt, 4, 'live', 'LOT-B1')).status, 201);
    // Simulated stock must never fold into the live view.
    assert.equal((await receive(pune, puneStore, valve, 100, 'simulation')).status, 201);

    const orderResponse = await call('POST', '/api/v1/orders', {
      reference: 'OV-ORDER-1',
      mode: 'live',
      serviceLevel: 'standard',
      transportServiceId: service.id,
      destination: { point: NASHIK, label: 'Nashik customer' },
      lines: [{ productId: valve.id, quantity: 6 }],
    });
    assert.equal(orderResponse.status, 201);
    const order = await orderResponse.json();
    assert.equal((await call('POST', `/api/v1/orders/${order.id}/allocate`)).status, 200);
    const dispatched = await call('POST', `/api/v1/orders/${order.id}/dispatch`);
    assert.equal(dispatched.status, 200);
    const dispatchedBody = await dispatched.json();
    assert.equal(dispatchedBody.shipments[0].kind, 'transfer');
    assert.equal(dispatchedBody.shipments[0].toHubId, nashik.id);

    const overviewResponse = await call('GET', '/api/v1/inventory/overview');
    assert.equal(overviewResponse.status, 200);
    const overview = await overviewResponse.json();
    assert.equal(overview.mode, 'live');
    assert.ok(overview.asOf);
    assert.deepEqual(overview.totals, {
      hubs: 3,
      zones: 1,
      products: 3,
      onHand: 33,
      available: 33,
      lowStock: 1,
      inTransitUnits: 6,
    });

    assert.equal(overview.zones.length, 1);
    assert.equal(overview.zones[0].name, 'West');
    const [puneSummary, nashikSummary] = overview.zones[0].hubs;
    assert.equal(puneSummary.name, 'Pune Major');
    assert.equal(puneSummary.role, 'major');
    assert.equal(puneSummary.onHand, 29);
    assert.equal(puneSummary.available, 29);
    assert.equal(puneSummary.lowStockCount, 0);
    assert.equal(puneSummary.inTransitUnits, 0);
    assert.equal(nashikSummary.name, 'Nashik Minor');
    assert.equal(nashikSummary.zoneName, 'West');
    assert.equal(nashikSummary.onHand, 4);
    assert.equal(nashikSummary.lowStockCount, 1);
    assert.equal(nashikSummary.inTransitUnits, 6);

    // The unassigned hub is listed once, outside every zone.
    assert.deepEqual(
      overview.unassigned.map((hub) => [hub.id, hub.zoneName]),
      [[goa.id, null]],
    );

    const valveRow = overview.products.find((row) => row.id === valve.id);
    assert.equal(valveRow.reorderPointUnits, 10);
    assert.equal(valveRow.totalOnHand, 24);
    const valveAtPune = valveRow.hubs.find((cell) => cell.hubId === pune.id);
    const valveAtNashik = valveRow.hubs.find((cell) => cell.hubId === nashik.id);
    assert.equal(valveAtPune.stocked, true);
    assert.equal(valveAtPune.available, 24);
    assert.equal(valveAtPune.low, false);
    assert.equal(valveAtNashik.stocked, false);
    assert.equal(valveAtNashik.available, 0);
    assert.equal(valveAtNashik.low, false, 'inbound stock alone does not make a held line');
    assert.equal(valveAtNashik.inTransitUnits, 6);

    const gasketRow = overview.products.find((row) => row.id === gasket.id);
    assert.equal(gasketRow.reorderPointUnits, null);
    assert.equal(gasketRow.hubs.length, 1);
    assert.equal(gasketRow.hubs[0].low, false);

    const boltRow = overview.products.find((row) => row.id === bolt.id);
    assert.equal(boltRow.hubs.length, 1);
    assert.equal(boltRow.hubs[0].hubId, nashik.id);
    assert.equal(boltRow.hubs[0].available, 4);
    assert.equal(boltRow.hubs[0].low, true);

    // Simulation stock is read only when asked for, and is separate from live.
    const simulated = await (await call('GET', '/api/v1/inventory/overview?mode=simulation')).json();
    assert.equal(simulated.mode, 'simulation');
    assert.equal(simulated.totals.onHand, 100);
    assert.equal(simulated.totals.inTransitUnits, 0);
    assert.equal(simulated.totals.lowStock, 0);

    // The ledger behind one hub, newest first, with product, area and batch names.
    const movementsResponse = await call('GET', `/api/v1/hubs/${pune.id}/movements?limit=3`);
    assert.equal(movementsResponse.status, 200);
    const ledger = await movementsResponse.json();
    assert.equal(ledger.hubId, pune.id);
    assert.equal(ledger.hubName, 'Pune Major');
    assert.equal(ledger.mode, 'live');
    assert.equal(ledger.total, 5);
    assert.equal(ledger.movements.length, 3);
    assert.deepEqual(
      ledger.movements.map((movement) => [movement.type, movement.quantity, movement.direction]),
      [
        ['transfer_out', 6, -1],
        ['allocation', 6, -1],
        ['reservation', 6, -1],
      ],
    );
    assert.equal(ledger.movements[0].sku, 'OV-VALVE');
    assert.equal(ledger.movements[0].productName, 'Valve');
    assert.equal(ledger.movements[0].storageAreaName, 'Pune Store');
    assert.equal(ledger.movements[0].lotCode, 'LOT-V1');
    assert.equal(ledger.movements[0].refType, 'order');
    assert.equal(ledger.movements[0].refId, order.id);
    assert.ok(ledger.movements[0].occurredAt);

    const simulatedLedger = await (
      await call('GET', `/api/v1/hubs/${pune.id}/movements?mode=simulation`)
    ).json();
    assert.equal(simulatedLedger.movements.length, 1);
    assert.equal(simulatedLedger.movements[0].type, 'receipt');
    assert.equal(simulatedLedger.movements[0].quantity, 100);

    // Another organization sees none of this and cannot read the hub ledger.
    const otherOverview = await (await otherCall('GET', '/api/v1/inventory/overview')).json();
    assert.equal(otherOverview.totals.hubs, 0);
    assert.equal(otherOverview.totals.onHand, 0);
    assert.deepEqual(otherOverview.products, []);
    const foreignLedger = await otherCall('GET', `/api/v1/hubs/${pune.id}/movements`);
    assert.equal(foreignLedger.status, 404);
    assert.equal((await foreignLedger.json()).error.code, 'HUB_NOT_FOUND');
  } finally {
    server.close();
    await client.close();
  }
});
