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
const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

test('catalogue, receipts, split allocation and release', { skip: SKIP }, async () => {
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
  const admin = await auth.createUser({ email: 'admin@nw.test', passwordHash });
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

  const signIn = async () => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email: 'admin@nw.test', password: PASSWORD }),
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

  const session = await signIn();
  const call = (method, path, body) =>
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

  try {
    const hubA = await (
      await call('POST', '/api/v1/hubs', { name: 'Kolkata Major', location: KOLKATA, tier: 'major' })
    ).json();
    const hubB = await (
      await call('POST', '/api/v1/hubs', { name: 'Mumbai Local', location: MUMBAI, tier: 'local' })
    ).json();
    const areaA = await (
      await call('POST', '/api/v1/storage-areas', { name: 'Kolkata Ambient', capacityUnits: 100 })
    ).json();
    const areaB = await (
      await call('POST', '/api/v1/storage-areas', { name: 'Mumbai Ambient', capacityUnits: 100 })
    ).json();
    assert.equal((await call('POST', `/api/v1/storage-areas/${areaA.id}/hubs`, { hubId: hubA.id })).status, 200);
    assert.equal((await call('POST', `/api/v1/storage-areas/${areaB.id}/hubs`, { hubId: hubB.id })).status, 200);

    const productResponse = await call('POST', '/api/v1/products', {
      sku: 'TEST-1',
      name: 'Test Product',
      unit: 'each',
      shelfLifeDays: 30,
    });
    assert.equal(productResponse.status, 201);
    const product = await productResponse.json();

    const serviceResponse = await call('POST', '/api/v1/transport-services', {
      code: 'AIR-EXPRESS',
      name: 'Air express',
      mode: 'air',
      serviceLevel: 'express',
      transitHours: 6,
      capacityUnits: 10,
    });
    assert.equal(serviceResponse.status, 201);
    const service = await serviceResponse.json();

    const receiptA = await call('POST', '/api/v1/inventory/receipts', {
      hubId: hubA.id,
      storageAreaId: areaA.id,
      productId: product.id,
      quantity: 5,
      mode: 'live',
    });
    assert.equal(receiptA.status, 201);
    const receiptB = await call('POST', '/api/v1/inventory/receipts', {
      hubId: hubB.id,
      storageAreaId: areaB.id,
      productId: product.id,
      quantity: 10,
      mode: 'live',
    });
    assert.equal(receiptB.status, 201);

    const stock = await (await call('GET', `/api/v1/hubs/${hubA.id}/stock`)).json();
    assert.equal(stock.stock.length, 1);
    assert.equal(stock.stock[0].onHand, 5);
    assert.equal(stock.stock[0].available, 5);

    const orderResponse = await call('POST', '/api/v1/orders', {
      reference: 'ORD-1',
      mode: 'live',
      destination: { point: KOLKATA, label: 'Kolkata customer' },
      lines: [{ productId: product.id, quantity: 12 }],
    });
    assert.equal(orderResponse.status, 201);
    const order = await orderResponse.json();
    assert.equal(order.status, 'placed');

    const allocatedResponse = await call('POST', `/api/v1/orders/${order.id}/allocate`);
    assert.equal(allocatedResponse.status, 200);
    const allocated = await allocatedResponse.json();
    assert.equal(allocated.status, 'allocated');
    assert.equal(allocated.allocations.length, 2, 'the order must split across both hubs');
    assert.equal(
      allocated.allocations.reduce((total, allocation) => total + allocation.quantity, 0),
      12,
    );
    assert.ok(allocated.allocations.every((allocation) => allocation.reason.includes('km')));
    assert.ok(allocated.allocations.some((allocation) => allocation.hubId === hubA.id));
    assert.ok(allocated.allocations.some((allocation) => allocation.hubId === hubB.id));

    const stockAfter = await (await call('GET', `/api/v1/hubs/${hubA.id}/stock`)).json();
    assert.equal(stockAfter.stock[0].available, 0, 'the reservation must reduce available');

    const cancelledResponse = await call('POST', `/api/v1/orders/${order.id}/cancel`);
    assert.equal(cancelledResponse.status, 200);
    const cancelled = await cancelledResponse.json();
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.allocations.every((allocation) => allocation.status === 'cancelled'), true);

    const restored = await (await call('GET', `/api/v1/hubs/${hubA.id}/stock`)).json();
    assert.equal(restored.stock[0].available, 5, 'cancelling must release the reservation');

    const tooLarge = await call('POST', '/api/v1/orders', {
      reference: 'ORD-2',
      mode: 'live',
      serviceLevel: 'express',
      transportServiceId: service.id,
      destination: { point: KOLKATA, label: 'Kolkata customer' },
      lines: [{ productId: product.id, quantity: 100 }],
    });
    const tooLargeOrder = await tooLarge.json();
    const partialResponse = await call('POST', `/api/v1/orders/${tooLargeOrder.id}/allocate`);
    assert.equal(partialResponse.status, 200, 'partial fill is allowed, not silently clamped');
    const partial = await partialResponse.json();
    assert.equal(partial.status, 'partially_allocated');
    assert.equal(
      partial.allocations.reduce((total, allocation) => total + allocation.quantity, 0),
      15,
      'all available stock is allocated, and no more',
    );

    const dispatchedResponse = await call('POST', `/api/v1/orders/${partial.id}/dispatch`);
    assert.equal(dispatchedResponse.status, 200);
    const dispatched = await dispatchedResponse.json();
    assert.equal(dispatched.status, 'partially_allocated');
    assert.equal(dispatched.shipments.length, 2, 'each hub allocation becomes its own delivery leg');
    assert.equal(dispatched.serviceLevel, 'express');
    assert.ok(
      dispatched.shipments.every((leg) => leg.serviceLevel === 'express'),
      'the service level is copied onto every leg',
    );
    assert.ok(
      dispatched.shipments.every((leg) => leg.expectedDeliveryAt),
      'a pinned service gives each leg a promised time',
    );
    assert.equal(
      dispatched.allocations.every((allocation) => allocation.status === 'dispatched'),
      true,
    );
    assert.equal(
      await db.collection('shipments').countDocuments({ orderId: new ObjectId(partial.id) }),
      2,
    );

    // A leg must be plottable the moment it is dispatched: the hub's own
    // coordinates are an observed operator-reported position, not an estimate.
    const legRows = await db
      .collection('shipments')
      .find({ orderId: new ObjectId(partial.id) })
      .toArray();
    for (const leg of legRows) {
      assert.equal(leg.currentLocation?.type, 'Point', 'each leg starts at a known point');
      assert.equal(leg.currentLocation.coordinates.length, 2);
      assert.equal(leg.locationType, 'operator_reported');
      assert.ok(leg.locationObservedAt, 'the leg records when it left the hub');
    }
    const pricedLegs = await db
      .collection('trackingEvents')
      .find({ organizationId: org._id, shipmentId: { $ne: null }, eventType: 'shipment.created' })
      .toArray();
    assert.ok(pricedLegs.length >= 2, 'each leg publishes a created event');
    assert.ok(
      pricedLegs.every(
        (event) => event.location?.type === 'Point' && event.location.coordinates.length === 2,
      ),
      'the event carries the hub position',
    );

    // ADR 0022: the journey is derived from the legs, so it reports the
    // dispatched stage without any order.stage counter existing.
    const journeyResponse = await call('GET', `/api/v1/orders/${partial.id}/journey`);
    assert.equal(journeyResponse.status, 200);
    const journey = await journeyResponse.json();
    assert.equal(journey.stage, 'dispatched');
    assert.equal(journey.progressPercent, 60);
    assert.equal(journey.legs.length, 2);
    assert.equal(journey.eta.basis, 'service');
    assert.ok(journey.eta.expectedAt);
    assert.ok(journey.route.sources.length >= 1);

    const stockDispatched = await (await call('GET', `/api/v1/hubs/${hubA.id}/stock`)).json();
    assert.equal(stockDispatched.stock[0].onHand, 0, 'dispatch removes physical stock');
    assert.equal(stockDispatched.stock[0].available, 0);

    const events = await db
      .collection('trackingEvents')
      .countDocuments({ organizationId: org._id, shipmentId: null });
    const outbox = await db
      .collection('outbox')
      .countDocuments({ organizationId: org._id });
    assert.ok(events >= 5, 'order and inventory events must be persisted');
    assert.ok(outbox >= 1, 'fulfillment events must reach the outbox');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
