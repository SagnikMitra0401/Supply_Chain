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
const NASHIK = point(73.7898, 19.9975);
const KOLKATA = point(88.3639, 22.5726);

test('hub-to-hub transfers: plan, receive gate and ledger truth', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Linehaul Logistics');
  const admin = await auth.createUser({ email: 'transfer@nw.test', passwordHash });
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
    body: JSON.stringify({ email: 'transfer@nw.test', password: PASSWORD }),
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

    const pune = await (await call('POST', '/api/v1/hubs', {
      name: 'Pune Major',
      location: PUNE,
    })).json();
    const nashik = await (await call('POST', '/api/v1/hubs', {
      name: 'Nashik Minor',
      location: NASHIK,
    })).json();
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
        await call('PATCH', `/api/v1/hubs/${nashik.id}/network`, {
          role: 'minor',
          networkZoneId: west.id,
          coverageRadiusKm: 120,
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
      capacityUnits: 100,
    })).json();
    const storeNashik = await (await call('POST', '/api/v1/storage-areas', {
      name: 'Nashik Store',
      capacityUnits: 100,
    })).json();
    const storeEast = await (await call('POST', '/api/v1/storage-areas', {
      name: 'Kolkata Store',
      capacityUnits: 100,
    })).json();
    for (const [storageArea, hub] of [
      [storeWest, pune],
      [storeNashik, nashik],
      [storeEast, kolkata],
    ]) {
      assert.equal(
        (await call('POST', `/api/v1/storage-areas/${storageArea.id}/hubs`, { hubId: hub.id })).status,
        200,
      );
    }

    const product = await (await call('POST', '/api/v1/products', {
      sku: 'TRANSFER-1',
      name: 'Transfer Product',
      unit: 'each',
      shelfLifeDays: 30,
    })).json();
    const service = await (await call('POST', '/api/v1/transport-services', {
      code: 'ROAD-12',
      name: 'Road 12h',
      mode: 'road',
      serviceLevel: 'standard',
      transitHours: 12,
      capacityUnits: 100,
    })).json();

    // Stock exists only at the major hub of that area.
    const receipt = await call('POST', '/api/v1/inventory/receipts', {
      hubId: pune.id,
      storageAreaId: storeWest.id,
      productId: product.id,
      quantity: 8,
      mode: 'live',
    });
    assert.equal(receipt.status, 201);

    const placed = await call('POST', '/api/v1/orders', {
      reference: 'ORD-TRANSFER',
      mode: 'live',
      serviceLevel: 'standard',
      transportServiceId: service.id,
      destination: { point: NASHIK, label: 'Nashik customer' },
      lines: [{ productId: product.id, quantity: 4 }],
    });
    assert.equal(placed.status, 201);
    const order = await placed.json();

    assert.equal(
      (await call('POST', `/api/v1/orders/${order.id}/allocate`)).status,
      200,
    );
    const dispatchedResponse = await call('POST', `/api/v1/orders/${order.id}/dispatch`);
    assert.equal(dispatchedResponse.status, 200);
    const dispatched = await dispatchedResponse.json();

    // The plan is transfer major → serving minor, then the customer delivery.
    assert.equal(dispatched.shipments.length, 1, 'only the first hop is dispatched');
    const transferLeg = dispatched.shipments[0];
    assert.equal(transferLeg.kind, 'transfer');
    assert.equal(transferLeg.fromHubId, pune.id);
    assert.equal(transferLeg.toHubId, nashik.id);
    assert.ok(transferLeg.expectedDeliveryAt, 'the transfer carries its own promise');

    const planned = await db
      .collection('orderLegPlans')
      .find({ orderId: new ObjectId(order.id) })
      .sort({ sequence: 1 })
      .toArray();
    assert.deepEqual(
      planned.map((hop) => [hop.sequence, hop.kind, hop.status]),
      [
        [1, 'transfer', 'created'],
        [2, 'delivery', 'planned'],
      ],
    );
    assert.equal(String(planned[1].fromHubId), nashik.id);

    const stockAtMajor = await (await call('GET', `/api/v1/hubs/${pune.id}/stock`)).json();
    assert.equal(stockAtMajor.stock[0].onHand, 4, 'transfer_out removed the units from the major');
    const stockAtMinor = await (await call('GET', `/api/v1/hubs/${nashik.id}/stock`)).json();
    assert.equal(
      stockAtMinor.stock.reduce((total, row) => total + row.onHand, 0),
      0,
      'nothing has arrived at the minor before the receive gate',
    );

    const beforeReceive = await (await call('GET', `/api/v1/orders/${order.id}/journey`)).json();
    assert.equal(beforeReceive.stage, 'dispatched');
    assert.equal(beforeReceive.legs.length, 1);
    const atHubStage = beforeReceive.stages.find((stage) => stage.key === 'at_hub');
    assert.equal(atHubStage.status, 'pending');
    assert.equal(beforeReceive.legPlans.length, 2);

    const receivedResponse = await call('POST', `/api/v1/shipments/${transferLeg.id}/receive`);
    const received = await receivedResponse.json();
    assert.equal(receivedResponse.status, 200, JSON.stringify(received));
    assert.equal(received.shipment.status, 'delivered');
    assert.equal(received.orderId, order.id);

    const movements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(order.id) })
      .toArray();
    const byType = (type) => movements.filter((movement) => movement.type === type);
    assert.equal(byType('transfer_out').length, 1);
    assert.equal(byType('transfer_out')[0].quantity, 4);
    assert.equal(String(byType('transfer_out')[0].hubId), pune.id);
    assert.equal(byType('transfer_in').length, 1, 'the arrival is a ledger movement');
    assert.equal(byType('transfer_in')[0].quantity, 4);
    assert.equal(String(byType('transfer_in')[0].hubId), nashik.id);
    assert.equal(String(byType('transfer_in')[0].storageAreaId), storeNashik.id);
    assert.equal(byType('dispatch').length, 1, 'the local customer leg leaves the minor');

    const afterReceive = await (await call('GET', `/api/v1/orders/${order.id}/journey`)).json();
    assert.equal(afterReceive.stage, 'at_hub');
    assert.equal(afterReceive.legs.length, 2);
    const deliveryLeg = afterReceive.legs.find((leg) => leg.kind === 'delivery');
    assert.equal(deliveryLeg.fromHub.id, nashik.id);
    assert.equal(deliveryLeg.toHub, null, 'the customer leg has no hub destination');
    assert.equal(
      afterReceive.stages.find((stage) => stage.key === 'at_hub').status,
      'done',
    );

    // Receiving twice must never repeat the movement.
    const secondReceive = await call('POST', `/api/v1/shipments/${transferLeg.id}/receive`);
    assert.equal(secondReceive.status, 409);
    assert.equal((await secondReceive.json()).error.code, 'TRANSFER_ALREADY_RECEIVED');

    // Cross-zone: the same major linehauls to the destination zone's major.
    const crossPlaced = await call('POST', '/api/v1/orders', {
      reference: 'ORD-CROSS',
      mode: 'live',
      serviceLevel: 'standard',
      transportServiceId: service.id,
      destination: { point: KOLKATA, label: 'Kolkata customer' },
      lines: [{ productId: product.id, quantity: 2 }],
    });
    const crossOrder = await crossPlaced.json();
    assert.equal((await call('POST', `/api/v1/orders/${crossOrder.id}/allocate`)).status, 200);
    const crossDispatched = await (
      await call('POST', `/api/v1/orders/${crossOrder.id}/dispatch`)
    ).json();
    assert.equal(crossDispatched.shipments.length, 1);
    assert.equal(crossDispatched.shipments[0].kind, 'transfer');
    assert.equal(crossDispatched.shipments[0].fromHubId, pune.id);
    assert.equal(crossDispatched.shipments[0].toHubId, kolkata.id);

    assert.equal(
      (await call('POST', `/api/v1/shipments/${crossDispatched.shipments[0].id}/receive`)).status,
      200,
    );
    const crossJourney = await (
      await call('GET', `/api/v1/orders/${crossOrder.id}/journey`)
    ).json();
    assert.equal(crossJourney.stage, 'at_hub');
    assert.equal(
      crossJourney.legs.find((leg) => leg.kind === 'delivery').fromHub.id,
      kolkata.id,
    );

    // Complete both customer legs; delivered requires every delivery leg.
    for (const orderId of [order.id, crossOrder.id]) {
      const detail = await (await call('GET', `/api/v1/orders/${orderId}`)).json();
      for (const leg of detail.shipments.filter((shipment) => shipment.kind === 'delivery')) {
        for (const status of ['in_transit', 'delivered']) {
          const statusResponse = await call('POST', `/api/v1/shipments/${leg.id}/status`, { status });
          const statusBody = await statusResponse.json();
          assert.equal(statusResponse.status, 200, `${status} ${JSON.stringify(statusBody)}`);
        }
      }
      const journey = await (await call('GET', `/api/v1/orders/${orderId}/journey`)).json();
      assert.equal(journey.stage, 'delivered');
      assert.equal(journey.progressPercent, 100);
    }
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
