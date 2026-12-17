import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { createOrderStore } from '../../src/store/orders.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';
const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };

test('a portal order is scoped, pending, and accepted into the tower queue', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Portal Logistics');
  const admin = await auth.createUser({ email: 'portal-admin@nw.test', passwordHash });
  await auth.createMembership({
    organizationId: org._id,
    userId: admin._id,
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

  const signIn = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    return {
      body,
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
      csrfToken: body.csrfToken,
    };
  };
  const clientFor = (session) => (method, path, body) =>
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
    const adminSession = await signIn('portal-admin@nw.test');
    const call = clientFor(adminSession);

    const hub = await (
      await call('POST', '/api/v1/hubs', {
        name: 'Kolkata Major',
        location: KOLKATA,
        tier: 'major',
      })
    ).json();
    const area = await (
      await call('POST', '/api/v1/storage-areas', { name: 'Kolkata Ambient', capacityUnits: 100 })
    ).json();
    assert.equal(
      (await call('POST', `/api/v1/storage-areas/${area.id}/hubs`, { hubId: hub.id })).status,
      200,
    );
    const product = await (
      await call('POST', '/api/v1/products', {
        sku: 'PORTAL-1',
        name: 'Portal Product',
        unit: 'each',
        shelfLifeDays: 30,
      })
    ).json();
    assert.equal(
      (
        await call('POST', '/api/v1/inventory/receipts', {
          hubId: hub.id,
          storageAreaId: area.id,
          productId: product.id,
          quantity: 20,
          mode: 'live',
        })
      ).status,
      201,
    );

    const accountResponse = await call('POST', '/api/v1/customer-accounts', {
      code: 'ACME',
      name: 'Acme Retail',
      contacts: [{ name: 'Asha Rao', email: 'asha@acme.test' }],
      defaultDestination: { point: KOLKATA, label: 'Acme Kolkata store' },
    });
    assert.equal(accountResponse.status, 201);
    const account = await accountResponse.json();
    assert.equal(account.code, 'ACME');

    const otherAccount = await (
      await call('POST', '/api/v1/customer-accounts', {
        code: 'BETA',
        name: 'Beta Traders',
        defaultDestination: { point: KOLKATA, label: 'Beta Kolkata store' },
      })
    ).json();

    for (const [email, customerAccountId] of [
      ['acme@portal.test', account.id],
      ['beta@portal.test', otherAccount.id],
    ]) {
      const user = await auth.createUser({ email, passwordHash });
      await auth.createMembership({
        organizationId: org._id,
        userId: user._id,
        role: 'customer',
        customerAccountId,
      });
    }

    const acmeSession = await signIn('acme@portal.test');
    const acmeCall = clientFor(acmeSession);
    const acmeOrg = acmeSession.body.organizations[0];
    assert.equal(acmeOrg.role, 'customer');
    assert.equal(acmeOrg.customerAccountId, account.id);

    const catalogue = await (await acmeCall('GET', '/api/v1/portal/catalogue')).json();
    assert.equal(catalogue.products.length, 1);
    assert.equal(catalogue.products[0].availabilityBand, 'in_stock');

    // The portal identity cannot reach the tower.
    assert.equal((await acmeCall('GET', '/api/v1/orders')).status, 403);
    assert.equal((await acmeCall('GET', '/api/v1/hubs')).status, 403);

    const beforePreview = await db.collection('customerOrders').countDocuments();
    const previewResponse = await acmeCall('POST', '/api/v1/portal/sourcing-preview', {
      lines: [{ productId: product.id, quantity: 4 }],
    });
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json();
    assert.equal(preview.sourcing.fullyCovered, true);
    // No hub identity reaches the portal, and the preview writes nothing.
    assert.equal(JSON.stringify(preview).includes('hubId'), false);
    assert.equal(preview.sourcing.nearestDistanceKm, 0);
    assert.equal(await db.collection('customerOrders').countDocuments(), beforePreview);

    // C7: the cart is the draft. One save replaces every line at a version.
    const cartResponse = await acmeCall('PUT', '/api/v1/portal/cart', {
      version: 0,
      lines: [{ productId: product.id, quantity: 4 }],
    });
    assert.equal(cartResponse.status, 200);
    const cart = (await cartResponse.json()).cart;
    assert.equal(cart.version, 1);
    assert.equal(cart.lines[0].unit, 'each');

    // A stale save is refused and changes nothing.
    const stale = await acmeCall('PUT', '/api/v1/portal/cart', {
      version: 0,
      lines: [{ productId: product.id, quantity: 9 }],
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, 'CART_VERSION_CONFLICT');

    const placedResponse = await acmeCall('POST', '/api/v1/portal/orders', {
      version: 1,
      customerReference: 'PO-77',
    });
    assert.equal(placedResponse.status, 201);
    const placed = (await placedResponse.json()).order;
    // No payment step, so the order is confirmed at placement.
    assert.equal(placed.acceptance, 'accepted');
    assert.equal(placed.customerReference, 'PO-77');
    assert.match(placed.reference, /^ACME-/);
    // C11: every order carries the customer-facing number, together with the
    // operator reference it does not replace.
    assert.match(placed.orderNumber, /^ORD-\d{4}-\d{6}$/);
    assert.equal(placed.stage, 'received');
    assert.equal(placed.shipments.length, 0);

    const list = await (await acmeCall('GET', '/api/v1/portal/orders')).json();
    assert.equal(list.orders.length, 1);
    assert.equal(list.orders[0].id, placed.id);
    assert.equal(list.orders[0].orderNumber, placed.orderNumber);

    const detail = await (await acmeCall('GET', `/api/v1/portal/orders/${placed.id}`)).json();
    assert.equal(detail.order.orderNumber, placed.orderNumber);
    // C12: a fresh order has no estimate yet, one milestone and its placed time as the
    // latest update, with one sentence for what happens next.
    assert.deepEqual(detail.order.estimate, { at: null, basis: null });
    assert.equal(detail.order.latestAt, detail.order.placedAt);
    assert.deepEqual(
      detail.order.timeline.map((entry) => entry.label),
      ['Order received'],
    );
    assert.equal(detail.order.view.note, 'Waiting for a planner to confirm the delivery.');

    // Another customer's id is not found, not forbidden.
    const betaSession = await signIn('beta@portal.test');
    const betaCall = clientFor(betaSession);
    assert.equal((await betaCall('GET', `/api/v1/portal/orders/${placed.id}`)).status, 404);
    assert.equal((await (await betaCall('GET', '/api/v1/portal/orders')).json()).orders.length, 0);

    // The operator sees the same order in the tower queue with its acceptance.
    const tower = await (await call('GET', '/api/v1/orders')).json();
    const towerOrder = tower.orders.find((order) => order.id === placed.id);
    assert.equal(towerOrder.placedVia, 'portal');
    assert.equal(towerOrder.acceptance.state, 'accepted');
    assert.equal(towerOrder.customerAccountId, account.id);
    assert.equal(towerOrder.orderNumber, placed.orderNumber);

    const beforeOperatorPreview = await db.collection('customerOrders').countDocuments();
    const operatorPreview = await (
      await call('POST', '/api/v1/orders/sourcing-preview', {
        destination: { point: KOLKATA, label: 'Kolkata customer' },
        lines: [{ productId: product.id, quantity: 4 }],
      })
    ).json();
    assert.equal(operatorPreview.sourcing.fullyCovered, true);
    assert.equal(await db.collection('customerOrders').countDocuments(), beforeOperatorPreview);

    // The cart was cleared by checkout, so an immediate second order is empty.
    const empty = await acmeCall('POST', '/api/v1/portal/orders', { version: cart.version + 1 });
    assert.equal(empty.status, 409);
    assert.equal((await empty.json()).error.code, 'CART_EMPTY');

    // A confirmed order is not waiting for a decision.
    const decided = await call('POST', `/api/v1/orders/${placed.id}/acceptance`, {
      decision: 'accept',
    });
    assert.equal(decided.status, 409);
    assert.equal((await decided.json()).error.code, 'ORDER_NOT_PENDING');

    // C9: a saved site is scoped to one account, named without its point, and
    // copied onto the order at placement.
    const betaAddressResponse = await betaCall('POST', '/api/v1/portal/addresses', {
      label: 'Beta dock',
      point: { type: 'Point', coordinates: [88.34, 22.56] },
    });
    assert.equal(betaAddressResponse.status, 201);
    const betaAddress = (await betaAddressResponse.json()).address;

    const warehouseResponse = await acmeCall('POST', '/api/v1/portal/addresses', {
      label: 'Acme warehouse',
      point: { type: 'Point', coordinates: [88.3, 22.5] },
    });
    assert.equal(warehouseResponse.status, 201);
    const warehouse = (await warehouseResponse.json()).address;
    // The first saved site is the default, and its point never reaches the browser.
    assert.equal(warehouse.isDefault, true);
    assert.equal(JSON.stringify(warehouse).includes('coordinates'), false);

    const addressList = await (await acmeCall('GET', '/api/v1/portal/addresses')).json();
    assert.equal(addressList.addresses.length, 1);
    assert.equal(addressList.defaultAddressId, warehouse.id);
    // The first site is the default, so the account destination follows it.
    const accountAfterFirst = await (await acmeCall('GET', '/api/v1/portal/account')).json();
    assert.equal(accountAfterFirst.customer.defaultDestination.label, 'Acme warehouse');

    // Another customer's site is not found, not forbidden.
    const foreignDefault = await acmeCall(
      'PUT',
      `/api/v1/portal/addresses/${betaAddress.id}/default`,
      {},
    );
    assert.equal(foreignDefault.status, 404);
    assert.equal((await foreignDefault.json()).error.code, 'ADDRESS_NOT_FOUND');

    const secondResponse = await acmeCall('POST', '/api/v1/portal/addresses', {
      label: 'Acme second gate',
      point: { type: 'Point', coordinates: [88.31, 22.51] },
    });
    const secondAddress = (await secondResponse.json()).address;
    assert.equal(secondAddress.isDefault, false);

    const chosenDefault = await acmeCall(
      'PUT',
      `/api/v1/portal/addresses/${secondAddress.id}/default`,
      {},
    );
    assert.equal(chosenDefault.status, 200);
    assert.equal((await chosenDefault.json()).defaultAddressId, secondAddress.id);
    // One truth for the default site: the tower sees the customer's choice.
    const accountAfterDefault = await (await acmeCall('GET', '/api/v1/portal/account')).json();
    assert.equal(accountAfterDefault.customer.defaultDestination.label, 'Acme second gate');

    // The bands and the preview follow the chosen site, not a client point.
    const atWarehouse = await acmeCall(
      'GET',
      `/api/v1/portal/catalogue?addressId=${warehouse.id}`,
    );
    assert.equal(atWarehouse.status, 200);
    assert.equal((await atWarehouse.json()).destination.label, 'Acme warehouse');
    const foreignCatalogue = await acmeCall(
      'GET',
      `/api/v1/portal/catalogue?addressId=${betaAddress.id}`,
    );
    assert.equal(foreignCatalogue.status, 404);

    const previewAtAddress = await acmeCall('POST', '/api/v1/portal/sourcing-preview', {
      addressId: secondAddress.id,
      lines: [{ productId: product.id, quantity: 1 }],
    });
    assert.equal(previewAtAddress.status, 200);
    const rawPoint = await acmeCall('POST', '/api/v1/portal/sourcing-preview', {
      destination: { point: KOLKATA, label: 'Input point' },
      lines: [{ productId: product.id, quantity: 1 }],
    });
    assert.equal(rawPoint.status, 400);
    assert.equal((await rawPoint.json()).error.code, 'ADDRESS_SELECTION_REQUIRED');

    // Checkout with a saved site copies it onto the order; a foreign id is 404.
    const currentCart = (await (await acmeCall('GET', '/api/v1/portal/cart')).json()).cart;
    const saved = await acmeCall('PUT', '/api/v1/portal/cart', {
      version: currentCart.version,
      lines: [{ productId: product.id, quantity: 2 }],
    });
    assert.equal(saved.status, 200);
    const foreignCheckout = await acmeCall('POST', '/api/v1/portal/orders', {
      version: currentCart.version + 1,
      addressId: betaAddress.id,
    });
    assert.equal(foreignCheckout.status, 404);
    assert.equal((await foreignCheckout.json()).error.code, 'ADDRESS_NOT_FOUND');

    const addressedResponse = await acmeCall('POST', '/api/v1/portal/orders', {
      version: currentCart.version + 1,
      addressId: warehouse.id,
    });
    assert.equal(addressedResponse.status, 201);
    const addressed = (await addressedResponse.json()).order;
    assert.equal(addressed.deliveryAddress.label, 'Acme warehouse');

    const towerWithAddress = (await (await call('GET', '/api/v1/orders')).json()).orders.find(
      (order) => order.id === addressed.id,
    );
    assert.equal(towerWithAddress.customerAddressId, warehouse.id);
    assert.equal(towerWithAddress.deliveryAddress.label, 'Acme warehouse');

    // C8: the customer can cancel until the stock leaves a hub.
    const orderStore = createOrderStore(db);
    const makePortalOrder = async (reference, quantity) =>
      orderStore.create({
        organizationId: org._id,
        input: {
          reference,
          mode: 'live',
          destination: { point: KOLKATA, label: 'Acme Kolkata store' },
          lines: [{ productId: product.id, quantity }],
        },
        actorId: admin._id,
        customerAccountId: new ObjectId(account.id),
        placedVia: 'portal',
      });
    const idOf = (order) => String(order.id ?? order._id);

    const pendingOrder = await makePortalOrder('ACME-CANCEL-PENDING', 1);
    const pendingId = idOf(pendingOrder);

    const noReason = await acmeCall('POST', `/api/v1/portal/orders/${pendingId}/cancel`, {});
    assert.equal(noReason.status, 400);
    assert.equal((await noReason.json()).error.code, 'REASON_REQUIRED');

    // C14: only a code from the fixed list is accepted.
    const badCode = await acmeCall('POST', `/api/v1/portal/orders/${pendingId}/cancel`, {
      reasonCode: 'because',
    });
    assert.equal(badCode.status, 400);
    assert.equal((await badCode.json()).error.code, 'REASON_REQUIRED');

    const foreignCancel = await betaCall('POST', `/api/v1/portal/orders/${pendingId}/cancel`, {
      reasonCode: 'ordered_mistake',
    });
    assert.equal(foreignCancel.status, 404);

    const cancelledResponse = await acmeCall(
      'POST',
      `/api/v1/portal/orders/${pendingId}/cancel`,
      { reasonCode: 'duplicate', note: 'Ordered twice' },
    );
    assert.equal(cancelledResponse.status, 200);
    const cancelledDetail = (await cancelledResponse.json()).order;
    assert.equal(cancelledDetail.stage, 'cancelled');

    // C14: the reason is stored on the order and shown in the portal timeline.
    assert.equal(cancelledDetail.cancellation.reasonCode, 'duplicate');
    assert.equal(cancelledDetail.cancellation.reasonLabel, 'Duplicate order');
    assert.equal(cancelledDetail.cancellation.note, 'Ordered twice');
    assert.equal(typeof cancelledDetail.cancellation.at, 'string');
    const timelineEntry = cancelledDetail.timeline.at(-1);
    assert.equal(timelineEntry.label, 'Cancelled: Duplicate order');
    assert.equal(timelineEntry.note, 'Ordered twice');
    assert.equal(timelineEntry.at, cancelledDetail.cancellation.at);

    const stored = await db.collection('customerOrders').findOne({
      _id: new ObjectId(pendingId),
    });
    assert.equal(stored.cancellation.reasonCode, 'duplicate');
    assert.equal(stored.cancellation.note, 'Ordered twice');
    assert.ok(stored.cancellation.by instanceof ObjectId);
    assert.ok(stored.cancellation.at instanceof Date);

    // The tower reads the same reason from the order resource.
    const towerCancelled = (await (await call('GET', '/api/v1/orders')).json()).orders.find(
      (order) => order.id === pendingId,
    );
    assert.equal(towerCancelled.cancellation.reasonLabel, 'Duplicate order');
    assert.equal(towerCancelled.cancellation.note, 'Ordered twice');

    const auditEntry = await db.collection('auditLogs').findOne({
      organizationId: org._id,
      action: 'customer.order_cancelled',
      resourceId: pendingId,
    });
    assert.equal(auditEntry?.metadata?.reasonCode, 'duplicate');
    assert.equal(auditEntry?.metadata?.note, 'Ordered twice');
    assert.equal(stored.cancellation.by.toString(), String(auditEntry?.actorId));

    // An operator cancel stores the operator code and its optional note.
    const operatorOrder = await makePortalOrder('ACME-CANCEL-OPERATOR', 1);
    const operatorId = idOf(operatorOrder);
    const operatorCancelled = await call('POST', `/api/v1/orders/${operatorId}/cancel`, {
      reason: 'Customer called',
    });
    assert.equal(operatorCancelled.status, 200);
    const operatorBody = await operatorCancelled.json();
    assert.equal(operatorBody.cancellation.reasonCode, 'operator');
    assert.equal(operatorBody.cancellation.reasonLabel, 'Cancelled by the store team');
    assert.equal(operatorBody.cancellation.note, 'Customer called');

    // An allocated order releases its reservation.
    const allocatedOrder = await makePortalOrder('ACME-CANCEL-ALLOCATED', 2);
    const allocatedId = idOf(allocatedOrder);
    assert.equal((await call('POST', `/api/v1/orders/${allocatedId}/allocate`)).status, 200);
    const cancelledAllocated = await acmeCall(
      'POST',
      `/api/v1/portal/orders/${allocatedId}/cancel`,
      { reasonCode: 'no_longer_needed' },
    );
    assert.equal(cancelledAllocated.status, 200);
    const allocatedDetail = (await cancelledAllocated.json()).order;
    assert.equal(allocatedDetail.cancellation.reasonLabel, 'No longer needed');
    assert.equal(allocatedDetail.cancellation.note, null);
    assert.equal(allocatedDetail.timeline.at(-1).label, 'Cancelled: No longer needed');
    const releases = await db.collection('inventoryMovements').find({
      organizationId: org._id,
      type: 'reservation_release',
      refId: new ObjectId(allocatedId),
    }).toArray();
    assert.equal(releases.length, 1, 'the reserved units went back to the hub');
    assert.equal(releases[0].quantity, 2);

    // Once a leg exists the customer must ask for a return instead.
    const shippedOrder = await makePortalOrder('ACME-CANCEL-SHIPPED', 2);
    const shippedId = idOf(shippedOrder);
    assert.equal((await call('POST', `/api/v1/orders/${shippedId}/allocate`)).status, 200);
    assert.equal((await call('POST', `/api/v1/orders/${shippedId}/dispatch`)).status, 200);
    const refused = await acmeCall('POST', `/api/v1/portal/orders/${shippedId}/cancel`, {
      reasonCode: 'no_longer_needed',
    });
    assert.equal(refused.status, 409);
    assert.equal((await refused.json()).error.code, 'ORDER_ALREADY_SHIPPED');
    const shippedAfter = await db.collection('customerOrders').findOne({
      _id: new ObjectId(shippedId),
    });
    assert.equal(shippedAfter.cancellation, undefined);
  } finally {
    await client.close();
    server.close();
  }
});
