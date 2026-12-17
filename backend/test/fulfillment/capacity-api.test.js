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
const PUNE = point(73.8567, 18.5204);
const KOLKATA = point(88.3639, 22.5726);

test('capacity split: a service carries only what it can, and the parts sum to the hop', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Capacity Logistics');
  const admin = await auth.createUser({ email: 'capacity@nw.test', passwordHash });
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
    body: JSON.stringify({ email: 'capacity@nw.test', password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  const cookie = login.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const call = (method, path, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        cookie,
        origin: CLIENT_ORIGIN,
        'x-csrf-token': loginBody.csrfToken,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  try {
    const west = await (await call('POST', '/api/v1/network-zones', {
      name: 'West',
      maxDeliveryRadiusKm: 300,
    })).json();
    const east = await (await call('POST', '/api/v1/network-zones', {
      name: 'East',
      maxDeliveryRadiusKm: 300,
    })).json();

    const pune = await (await call('POST', '/api/v1/hubs', { name: 'Pune Major', location: PUNE })).json();
    const kolkata = await (await call('POST', '/api/v1/hubs', {
      name: 'Kolkata Major',
      location: KOLKATA,
    })).json();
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
        await call('PATCH', `/api/v1/hubs/${kolkata.id}/network`, {
          role: 'major',
          networkZoneId: east.id,
        })
      ).status,
      200,
    );

    const storeWest = await (await call('POST', '/api/v1/storage-areas', {
      name: 'Pune Store',
      capacityUnits: 200,
    })).json();
    const storeEast = await (await call('POST', '/api/v1/storage-areas', {
      name: 'Kolkata Store',
      capacityUnits: 200,
    })).json();
    assert.equal((await call('POST', `/api/v1/storage-areas/${storeWest.id}/hubs`, { hubId: pune.id })).status, 200);
    assert.equal(
      (await call('POST', `/api/v1/storage-areas/${storeEast.id}/hubs`, { hubId: kolkata.id })).status,
      200,
    );

    const product = await (await call('POST', '/api/v1/products', {
      sku: 'CAP-1',
      name: 'Capacity Product',
      unit: 'each',
      shelfLifeDays: 30,
    })).json();
    const small = await (await call('POST', '/api/v1/transport-services', {
      code: 'VAN-4',
      name: 'Van 4 units',
      mode: 'road',
      serviceLevel: 'standard',
      transitHours: 12,
      capacityUnits: 4,
    })).json();
    const bulk = await (await call('POST', '/api/v1/transport-services', {
      code: 'BULK-0',
      name: 'Bulk, unconstrained',
      mode: 'road',
      serviceLevel: 'standard',
      transitHours: 12,
    })).json();

    assert.equal(
      (
        await call('POST', '/api/v1/inventory/receipts', {
          hubId: pune.id,
          storageAreaId: storeWest.id,
          productId: product.id,
          quantity: 40,
          mode: 'live',
        })
      ).status,
      201,
    );

    const placeOrder = async (reference, quantity, serviceId, destination) => {
      const placed = await call('POST', '/api/v1/orders', {
        reference,
        mode: 'live',
        serviceLevel: 'standard',
        transportServiceId: serviceId,
        destination: { point: destination, label: 'Customer' },
        lines: [{ productId: product.id, quantity }],
      });
      assert.equal(placed.status, 201);
      const order = await placed.json();
      assert.equal((await call('POST', `/api/v1/orders/${order.id}/allocate`)).status, 200);
      return order;
    };

    // Case A: a local customer leg of 10 units on a 4-unit service is 3 parts.
    const localOrder = await placeOrder('ORD-CAP-LOCAL', 10, small.id, PUNE);
    const localDispatched = await (
      await call('POST', `/api/v1/orders/${localOrder.id}/dispatch`)
    ).json();
    assert.equal(localDispatched.shipments.length, 3, 'capacity 4 splits 10 units into 3 parts');
    assert.deepEqual(
      localDispatched.shipments.map((leg) => leg.quantity),
      [4, 4, 2],
      'full loads first, remainder on the last part',
    );
    assert.equal(
      localDispatched.shipments.reduce((total, leg) => total + leg.quantity, 0),
      10,
      'the parts sum to the hop quantity',
    );
    assert.deepEqual(
      localDispatched.shipments.map((leg) => leg.partIndex),
      [1, 2, 3],
    );
    assert.ok(
      localDispatched.shipments.every((leg) => leg.partCount === 3),
      'every part knows how many parts the hop has',
    );
    assert.equal(
      new Set(localDispatched.shipments.map((leg) => leg.reference)).size,
      3,
      'each part has its own reference',
    );

    const localMovements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(localOrder.id), type: 'dispatch' })
      .toArray();
    assert.deepEqual(
      localMovements.map((movement) => movement.quantity).sort((a, b) => b - a),
      [4, 4, 2],
      'the ledger records one dispatch per part',
    );

    const localJourney = await (
      await call('GET', `/api/v1/orders/${localOrder.id}/journey`)
    ).json();
    assert.equal(localJourney.legs.length, 3);
    assert.deepEqual(
      localJourney.legs.map((leg) => [leg.partIndex, leg.partCount, leg.quantity]),
      [
        [1, 3, 4],
        [2, 3, 4],
        [3, 3, 2],
      ],
    );

    // Delivered only when the last part arrives.
    for (const leg of localJourney.legs.slice(0, 2)) {
      for (const status of ['in_transit', 'delivered']) {
        assert.equal(
          (await call('POST', `/api/v1/shipments/${leg.id}/status`, { status })).status,
          200,
        );
      }
    }
    const partial = await (
      await call('GET', `/api/v1/orders/${localOrder.id}/journey`)
    ).json();
    assert.notEqual(partial.stage, 'delivered', 'one part is still on the road');

    for (const status of ['in_transit', 'delivered']) {
      assert.equal(
        (await call('POST', `/api/v1/shipments/${localJourney.legs[2].id}/status`, { status }))
          .status,
        200,
      );
    }
    const delivered = await (
      await call('GET', `/api/v1/orders/${localOrder.id}/journey`)
    ).json();
    assert.equal(delivered.stage, 'delivered');
    assert.equal(delivered.progressPercent, 100);

    // Case B: a cross-zone transfer of 10 units also leaves as 3 parts, and the
    // next hop waits for every part.
    const crossOrder = await placeOrder('ORD-CAP-CROSS', 10, small.id, KOLKATA);
    const crossDispatched = await (
      await call('POST', `/api/v1/orders/${crossOrder.id}/dispatch`)
    ).json();
    assert.equal(crossDispatched.shipments.length, 3);
    assert.ok(crossDispatched.shipments.every((leg) => leg.kind === 'transfer'));
    assert.deepEqual(
      crossDispatched.shipments.map((leg) => leg.quantity),
      [4, 4, 2],
    );

    const [first, second, third] = crossDispatched.shipments;

    // A transfer is completed only by the receive gate: a status change would put
    // the order at a hub with no stock booked in, which is exactly the
    // shipment/hub desync the gate exists to prevent.
    assert.equal(
      (await call('POST', `/api/v1/shipments/${first.id}/status`, { status: 'in_transit' })).status,
      200,
    );
    const bypass = await call('POST', `/api/v1/shipments/${first.id}/status`, {
      status: 'delivered',
    });
    assert.equal(bypass.status, 409);
    assert.equal((await bypass.json()).error.code, 'TRANSFER_REQUIRES_RECEIPT');
    const cancelTransfer = await call('POST', `/api/v1/shipments/${first.id}/status`, {
      status: 'cancelled',
    });
    assert.equal(cancelTransfer.status, 409);
    assert.equal((await cancelTransfer.json()).error.code, 'TRANSFER_CANNOT_BE_CANCELLED');

    assert.equal((await call('POST', `/api/v1/shipments/${first.id}/receive`)).status, 200);

    let crossDetail = await (await call('GET', `/api/v1/orders/${crossOrder.id}`)).json();
    assert.equal(
      crossDetail.shipments.filter((shipment) => shipment.kind === 'delivery').length,
      0,
      'a partial hop must not release the customer leg',
    );
    const planAfterFirst = await db
      .collection('orderLegPlans')
      .find({ orderId: new ObjectId(crossOrder.id) })
      .sort({ sequence: 1 })
      .toArray();
    assert.equal(planAfterFirst[0].status, 'created', 'the hop is not received while a part is missing');
    assert.equal(planAfterFirst[1].status, 'planned');

    const stockAfterFirst = await (await call('GET', `/api/v1/hubs/${kolkata.id}/stock`)).json();
    assert.equal(
      stockAfterFirst.stock.reduce((total, row) => total + row.onHand, 0),
      4,
      'only the arrived part is booked in',
    );

    const secondReceive = await call('POST', `/api/v1/shipments/${second.id}/receive`);
    assert.equal(secondReceive.status, 200, `second part: ${await secondReceive.text()}`);
    const thirdReceive = await call('POST', `/api/v1/shipments/${third.id}/receive`);
    assert.equal(thirdReceive.status, 200, `third part: ${await thirdReceive.text()}`);

    crossDetail = await (await call('GET', `/api/v1/orders/${crossOrder.id}`)).json();
    const crossDeliveries = crossDetail.shipments.filter(
      (shipment) => shipment.kind === 'delivery',
    );
    assert.equal(crossDeliveries.length, 3, 'the customer hop is split by the same capacity');
    assert.deepEqual(
      crossDeliveries.map((leg) => leg.quantity).sort((a, b) => b - a),
      [4, 4, 2],
    );

    const planAfterAll = await db
      .collection('orderLegPlans')
      .find({ orderId: new ObjectId(crossOrder.id) })
      .sort({ sequence: 1 })
      .toArray();
    assert.equal(planAfterAll[0].status, 'received');
    assert.equal(planAfterAll[1].status, 'created');
    assert.equal(
      planAfterAll[0].shipmentIds.length,
      3,
      'the plan row links every part of its hop',
    );

    // The customer hop leaves from the batches it arrived in, and a hand-off
    // that is never stored nets to zero at the destination hub.
    const crossDispatch = await db
      .collection('inventoryMovements')
      .find({
        organizationId: org._id,
        refId: new ObjectId(crossOrder.id),
        type: 'dispatch',
      })
      .toArray();
    assert.deepEqual(
      crossDispatch.map((movement) => movement.quantity).sort((a, b) => b - a),
      [4, 4, 2],
      'every arrived part leaves on its own customer leg',
    );
    assert.equal(
      new Set(crossDispatch.map((movement) => String(movement.batchId))).size,
      3,
      'each leg leaves from the batch its transfer part arrived in',
    );
    const stockAfterAll = await (await call('GET', `/api/v1/hubs/${kolkata.id}/stock`)).json();
    assert.equal(
      stockAfterAll.stock.reduce((total, row) => total + row.onHand, 0),
      0,
      'the cross-dock leaves nothing behind at the destination hub',
    );

    // Case C: a service with no capacity stays one leg per hop.
    const bulkOrder = await placeOrder('ORD-CAP-BULK', 10, bulk.id, KOLKATA);
    const bulkDispatched = await (
      await call('POST', `/api/v1/orders/${bulkOrder.id}/dispatch`)
    ).json();
    assert.equal(bulkDispatched.shipments.length, 1);
    assert.equal(bulkDispatched.shipments[0].quantity, 10);
    assert.equal(bulkDispatched.shipments[0].partCount, 1);
    assert.equal(bulkDispatched.shipments[0].partIndex, 1);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
