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
const SATARA = point(74.0, 17.7);
const KOLKATA = point(88.3639, 22.5726);
const DURGAPUR = point(87.3119, 23.5204);
const FREE = point(75.5, 16.5);

test('stock transfers: hierarchy routes, immediate departure, receive gate, capacity and modes', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await auth.createOrganization('Stock Transfer Co');
  const admin = await auth.createUser({ email: 'stocktransfer@nw.test', passwordHash });
  await auth.createMembership({ organizationId: org._id, userId: admin._id, role: 'org_admin' });
  const viewer = await auth.createUser({ email: 'viewer-st@nw.test', passwordHash });
  await auth.createMembership({ organizationId: org._id, userId: viewer._id, role: 'viewer' });
  const otherOrg = await auth.createOrganization('Other Transfer Co');
  const otherAdmin = await auth.createUser({ email: 'other-st@nw.test', passwordHash });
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

  const call = callFor(await login('stocktransfer@nw.test'));
  const viewerCall = callFor(await login('viewer-st@nw.test'));
  const otherCall = callFor(await login('other-st@nw.test'));

  const json = async (response) => response.json();
  const receiveStock = (hub, area, product, quantity, options = {}) =>
    call('POST', '/api/v1/inventory/receipts', {
      hubId: hub.id,
      storageAreaId: area.id,
      productId: product.id,
      quantity,
      mode: options.mode ?? 'live',
      ...(options.lotCode ? { lotCode: options.lotCode } : {}),
      ...(options.expiryAt ? { expiryAt: options.expiryAt } : {}),
    });
  const hubStock = async (hub) => {
    const body = await json(await call('GET', `/api/v1/hubs/${hub.id}/stock`));
    return body.stock.reduce((total, row) => total + row.onHand, 0);
  };
  const overview = async (mode) =>
    json(await call('GET', `/api/v1/inventory/overview${mode ? `?mode=${mode}` : ''}`));
  const listTransfers = async (query = '') =>
    json(await call('GET', `/api/v1/inventory/transfers${query ? `?${query}` : ''}`));
  const createTransfer = (body) => call('POST', '/api/v1/inventory/transfers', body);

  try {
    const west = await json(
      await call('POST', '/api/v1/network-zones', { name: 'West', maxDeliveryRadiusKm: 300 }),
    );
    const east = await json(
      await call('POST', '/api/v1/network-zones', { name: 'East', maxDeliveryRadiusKm: 300 }),
    );

    const pune = await json(await call('POST', '/api/v1/hubs', { name: 'Pune Major', location: PUNE }));
    const nashik = await json(await call('POST', '/api/v1/hubs', { name: 'Nashik Minor', location: NASHIK }));
    const satara = await json(await call('POST', '/api/v1/hubs', { name: 'Satara Satellite', location: SATARA }));
    const kolkata = await json(await call('POST', '/api/v1/hubs', { name: 'Kolkata Major', location: KOLKATA }));
    const durgapur = await json(await call('POST', '/api/v1/hubs', { name: 'Durgapur Minor', location: DURGAPUR }));
    const free = await json(await call('POST', '/api/v1/hubs', { name: 'Free Hub', location: FREE }));

    for (const [hub, payload] of [
      [pune, { role: 'major', networkZoneId: west.id }],
      [nashik, { role: 'minor', networkZoneId: west.id, coverageRadiusKm: 150 }],
      [satara, { role: 'satellite', parentHubId: pune.id, coverageRadiusKm: 100 }],
      [kolkata, { role: 'major', networkZoneId: east.id }],
      [durgapur, { role: 'minor', networkZoneId: east.id, coverageRadiusKm: 120 }],
    ]) {
      assert.equal((await call('PATCH', `/api/v1/hubs/${hub.id}/network`, payload)).status, 200);
    }

    const areaSpecs = [
      ['Pune Store', 500, pune],
      ['Nashik Store', 500, nashik],
      ['Satara Store', 5, satara],
      ['Kolkata Store', 500, kolkata],
      ['Durgapur Store', 500, durgapur],
      ['Free Store', 500, free],
    ];
    const areas = {};
    for (const [areaName, capacityUnits, hub] of areaSpecs) {
      const area = await json(
        await call('POST', '/api/v1/storage-areas', { name: areaName, capacityUnits }),
      );
      assert.equal((await call('POST', `/api/v1/storage-areas/${area.id}/hubs`, { hubId: hub.id })).status, 200);
      areas[areaName] = area;
    }

    const valve = await json(
      await call('POST', '/api/v1/products', {
        sku: 'ST-VALVE',
        name: 'Transfer valve',
        unit: 'each',
        reorderPointUnits: 20,
      }),
    );
    const service = await json(
      await call('POST', '/api/v1/transport-services', {
        code: 'VAN-6',
        name: 'Van 6 units',
        mode: 'road',
        serviceLevel: 'standard',
        transitHours: 12,
        capacityUnits: 6,
      }),
    );

    // Two batches at the major: the early-expiry batch must leave first (FEFO).
    assert.equal(
      (await receiveStock(pune, areas['Pune Store'], valve, 10, {
        lotCode: 'EARLY',
        expiryAt: '2027-01-01T00:00:00.000Z',
      })).status,
      201,
    );
    assert.equal(
      (await receiveStock(pune, areas['Pune Store'], valve, 50, { lotCode: 'LATE' })).status,
      201,
    );
    const earlyBatch = await db
      .collection('stockBatches')
      .findOne({ organizationId: org._id, lotCode: 'EARLY' });
    assert.ok(earlyBatch);

    // The read-only suggestion names the major as the source; I2 can now act on it.
    const suggestion = await json(
      await call('GET', `/api/v1/inventory/replenishment-suggestions?hubId=${nashik.id}`),
    );
    assert.equal(suggestion.sourceHubId, pune.id);
    assert.equal(suggestion.suggestions[0].productId, valve.id);
    assert.equal(suggestion.suggestions[0].quantity, 20);
    assert.equal(suggestion.suggestions[0].fromHubId, pune.id);
    assert.equal(suggestion.suggestions[0].toHubId, nashik.id);

    // 1. FEFO transfer from the suggestion: the earliest batch leaves first.
    const firstResponse = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: nashik.id,
      quantity: 4,
      mode: 'live',
      suggestionBasis: 'BELOW_REORDER_POINT',
    });
    assert.equal(firstResponse.status, 201);
    const first = await json(firstResponse);
    assert.match(first.reference, /^ST-\d{4}-\d{6}$/);
    assert.equal(first.status, 'in_transit');
    assert.equal(first.quantity, 4);
    assert.equal(first.suggestionBasis, 'BELOW_REORDER_POINT');
    assert.equal(first.hops.length, 1);
    assert.equal(first.hops[0].fromHubId, pune.id);
    assert.equal(first.hops[0].toHubId, nashik.id);
    assert.equal(first.hops[0].status, 'in_transit');
    assert.equal(first.legs.length, 1);
    const firstLeg = first.legs[0];
    assert.equal(firstLeg.reference, `${first.reference}-H1`);
    assert.equal(firstLeg.partCount, 1);
    assert.equal(firstLeg.partIndex, 1);
    assert.equal(firstLeg.quantity, 4);
    assert.equal(firstLeg.fromHubId, pune.id);
    assert.equal(firstLeg.toHubId, nashik.id);

    const firstLegRow = await db
      .collection('shipments')
      .findOne({ _id: new ObjectId(firstLeg.id) });
    assert.equal(firstLegRow.kind, 'transfer');
    assert.equal(firstLegRow.orderId, null);
    assert.equal(String(firstLegRow.stockTransferId), first.id);
    assert.equal(String(firstLegRow.sourceBatchId), String(earlyBatch._id));
    assert.equal(firstLegRow.status, 'created');

    const firstMovements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(first.id) })
      .toArray();
    assert.equal(firstMovements.length, 1);
    assert.equal(firstMovements[0].type, 'transfer_out');
    assert.equal(firstMovements[0].quantity, 4);
    assert.equal(String(firstMovements[0].hubId), pune.id);
    assert.equal(String(firstMovements[0].batchId), String(earlyBatch._id));
    assert.equal(firstMovements[0].refType, 'stock_transfer');

    // The units left the source at creation; the destination has nothing yet.
    assert.equal(await hubStock(pune), 56);
    assert.equal(await hubStock(nashik), 0);

    const afterFirstCreate = await overview();
    assert.equal(afterFirstCreate.totals.inTransitUnits, 4);
    const nashikSummary = afterFirstCreate.zones
      .flatMap((zone) => zone.hubs)
      .find((hub) => hub.id === nashik.id);
    assert.equal(nashikSummary.inTransitUnits, 4);
    const valveRow = afterFirstCreate.products.find((row) => row.id === valve.id);
    const nashikCell = valveRow.hubs.find((cell) => cell.hubId === nashik.id);
    assert.equal(nashikCell.stocked, false);
    assert.equal(nashikCell.inTransitUnits, 4);

    // The same leg is on the Shipments list and on the map query.
    const shipmentsList = await json(await call('GET', '/api/v1/shipments'));
    const listedLeg = shipmentsList.shipments.find((shipment) => shipment.id === firstLeg.id);
    assert.ok(listedLeg, 'the stock transfer leg appears on the Shipments list');
    assert.equal(listedLeg.stockTransferId, first.id);
    assert.equal(listedLeg.hopIndex, 0);
    const mapList = await json(
      await call('GET', '/api/v1/map/shipments?bbox=72.5,17.5,75.0,20.5'),
    );
    assert.ok(
      mapList.shipments.some((shipment) => shipment.id === firstLeg.id),
      'the stock transfer leg appears on the Shipments map query',
    );

    // The transfer list is scoped to the hub asked for.
    const nashikTransfers = await listTransfers(`hubId=${nashik.id}`);
    assert.equal(nashikTransfers.transfers.length, 1);
    assert.equal(nashikTransfers.transfers[0].id, first.id);
    assert.equal(nashikTransfers.transfers[0].legs.length, 1);
    assert.equal((await listTransfers(`hubId=${durgapur.id}`)).transfers.length, 0);

    // A status change can mark the leg on the road but cannot complete a
    // transfer; only the receive gate can.
    assert.equal(
      (await call('POST', `/api/v1/shipments/${firstLeg.id}/status`, { status: 'in_transit' }))
        .status,
      200,
    );
    const bypass = await call('POST', `/api/v1/shipments/${firstLeg.id}/status`, {
      status: 'delivered',
    });
    assert.equal(bypass.status, 409);
    assert.equal((await json(bypass)).error.code, 'TRANSFER_REQUIRES_RECEIPT');

    const firstReceiveResponse = await call('POST', `/api/v1/shipments/${firstLeg.id}/receive`);
    assert.equal(firstReceiveResponse.status, 200);
    const firstReceive = await json(firstReceiveResponse);
    assert.equal(firstReceive.shipment.status, 'delivered');
    assert.equal(firstReceive.orderId, null);
    assert.equal(firstReceive.stockTransferId, first.id);
    assert.equal(firstReceive.hopComplete, true);
    assert.equal(firstReceive.remainingParts, 0);

    assert.equal(await hubStock(nashik), 4);
    const nashikLedger = await json(await call('GET', `/api/v1/hubs/${nashik.id}/movements`));
    const transferIn = nashikLedger.movements.find((movement) => movement.type === 'transfer_in');
    assert.equal(transferIn.quantity, 4);
    assert.equal(transferIn.storageAreaName, 'Nashik Store');
    assert.equal(transferIn.lotCode, 'EARLY');
    assert.equal(transferIn.refType, 'stock_transfer');
    assert.equal(transferIn.refId, first.id);
    assert.equal((await listTransfers(`hubId=${nashik.id}`)).transfers[0].status, 'received');
    assert.equal((await overview()).totals.inTransitUnits, 0);

    // Receiving twice never repeats the movement.
    const secondReceive = await call('POST', `/api/v1/shipments/${firstLeg.id}/receive`);
    assert.equal(secondReceive.status, 409);
    assert.equal((await json(secondReceive)).error.code, 'TRANSFER_ALREADY_RECEIVED');

    // 2. A split transfer follows the service capacity, part by part.
    const splitResponse = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: nashik.id,
      quantity: 10,
      mode: 'live',
      transportServiceId: service.id,
    });
    assert.equal(splitResponse.status, 201);
    const split = await json(splitResponse);
    assert.equal(split.legs.length, 2, 'capacity 6 splits 10 units into 2 parts');
    assert.deepEqual(split.legs.map((leg) => leg.quantity), [6, 4]);
    assert.deepEqual(split.legs.map((leg) => leg.partIndex), [1, 2]);
    assert.ok(split.legs.every((leg) => leg.partCount === 2));
    assert.ok(split.legs.every((leg) => leg.expectedDeliveryAt));
    assert.equal(split.legs[0].reference, `${split.reference}-H1-P1`);
    assert.equal(split.legs[1].reference, `${split.reference}-H1-P2`);
    assert.equal(await hubStock(pune), 46);

    const splitMovements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(split.id), type: 'transfer_out' })
      .toArray();
    assert.deepEqual(
      splitMovements.map((movement) => movement.quantity).sort((a, b) => b - a),
      [6, 4],
    );

    const splitOverview = await overview();
    assert.equal(splitOverview.totals.inTransitUnits, 10);
    const splitCell = splitOverview.products
      .find((row) => row.id === valve.id)
      .hubs.find((cell) => cell.hubId === nashik.id);
    assert.equal(splitCell.inTransitUnits, 10);

    const partOneReceive = await call('POST', `/api/v1/shipments/${split.legs[0].id}/receive`);
    assert.equal(partOneReceive.status, 200);
    const partOne = await json(partOneReceive);
    assert.equal(partOne.hopComplete, false);
    assert.equal(partOne.remainingParts, 1);
    assert.equal(await hubStock(nashik), 10);
    assert.equal((await listTransfers(`hubId=${nashik.id}`)).transfers[0].status, 'in_transit');
    assert.equal((await overview()).totals.inTransitUnits, 4);

    const partTwoReceive = await call('POST', `/api/v1/shipments/${split.legs[1].id}/receive`);
    assert.equal(partTwoReceive.status, 200);
    const partTwo = await json(partTwoReceive);
    assert.equal(partTwo.hopComplete, true);
    assert.equal(partTwo.remainingParts, 0);
    assert.equal(await hubStock(nashik), 14);
    assert.equal((await listTransfers(`hubId=${nashik.id}`)).transfers[0].status, 'received');
    assert.equal((await overview()).totals.inTransitUnits, 0);

    // The destination held only the second part until the first arrived; the
    // last part completes the hop and releases nothing for a one-hop transfer.
    const splitInMovements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(split.id), type: 'transfer_in' })
      .toArray();
    assert.deepEqual(
      splitInMovements.map((movement) => movement.quantity).sort((a, b) => a - b),
      [4, 6],
    );
    const doublePart = await call('POST', `/api/v1/shipments/${split.legs[1].id}/receive`);
    assert.equal(doublePart.status, 409);
    assert.equal((await json(doublePart)).error.code, 'TRANSFER_ALREADY_RECEIVED');

    // 3. Cross-zone: major -> foreign major -> foreign minor, released hop by hop.
    const chainResponse = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: durgapur.id,
      quantity: 3,
      mode: 'live',
    });
    assert.equal(chainResponse.status, 201);
    const chain = await json(chainResponse);
    assert.equal(chain.hops.length, 2);
    assert.deepEqual(
      chain.hops.map((hop) => [hop.fromHubId, hop.toHubId, hop.status]),
      [
        [pune.id, kolkata.id, 'in_transit'],
        [kolkata.id, durgapur.id, 'planned'],
      ],
    );
    assert.equal(chain.legs.length, 1, 'only the first hop left at creation');
    assert.equal(chain.legs[0].hopIndex, 0);
    assert.equal(chain.legs[0].fromHubId, pune.id);
    assert.equal(chain.legs[0].toHubId, kolkata.id);
    assert.equal(await hubStock(pune), 43);

    const chainHopOne = await call('POST', `/api/v1/shipments/${chain.legs[0].id}/receive`);
    assert.equal(chainHopOne.status, 200);
    const hopOne = await json(chainHopOne);
    assert.equal(hopOne.hopComplete, true);
    assert.equal(hopOne.shipment.status, 'delivered');

    const chainAfterHopOne = await listTransfers(`hubId=${durgapur.id}`);
    assert.equal(chainAfterHopOne.transfers.length, 1);
    const released = chainAfterHopOne.transfers[0];
    assert.equal(released.id, chain.id);
    assert.equal(released.status, 'in_transit');
    assert.equal(released.currentHopIndex, 1);
    assert.equal(released.hops[0].status, 'received');
    assert.equal(released.hops[1].status, 'in_transit');
    assert.equal(released.legs.length, 2);
    const hopTwoLeg = released.legs.find((leg) => leg.hopIndex === 1);
    assert.ok(hopTwoLeg, 'receiving the first hop releases the second hop');
    assert.equal(hopTwoLeg.fromHubId, kolkata.id);
    assert.equal(hopTwoLeg.toHubId, durgapur.id);
    assert.equal(hopTwoLeg.reference, `${chain.reference}-H2`);

    // The intermediate major cross-docks: transfer_in and transfer_out net to zero.
    assert.equal(await hubStock(kolkata), 0);
    const kolkataMovements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(chain.id), hubId: new ObjectId(kolkata.id) })
      .toArray();
    assert.deepEqual(
      kolkataMovements.map((movement) => [movement.type, movement.quantity]).sort(),
      [
        ['transfer_in', 3],
        ['transfer_out', 3],
      ],
    );
    const chainOverview = await overview();
    assert.equal(chainOverview.totals.inTransitUnits, 3);
    assert.equal(
      chainOverview.products
        .find((row) => row.id === valve.id)
        .hubs.find((cell) => cell.hubId === durgapur.id).inTransitUnits,
      3,
    );

    const chainHopTwo = await call('POST', `/api/v1/shipments/${hopTwoLeg.id}/receive`);
    assert.equal(chainHopTwo.status, 200);
    assert.equal(await hubStock(durgapur), 3);
    const chainDone = (await listTransfers(`hubId=${durgapur.id}`)).transfers[0];
    assert.equal(chainDone.status, 'received');
    assert.equal(chainDone.hops.every((hop) => hop.status === 'received'), true);
    assert.equal((await overview()).totals.inTransitUnits, 0);

    // 4. Surplus return: a minor sends stock back to its own major.
    const returnResponse = await createTransfer({
      productId: valve.id,
      fromHubId: nashik.id,
      toHubId: pune.id,
      quantity: 2,
      mode: 'live',
    });
    assert.equal(returnResponse.status, 201);
    const surplus = await json(returnResponse);
    assert.equal(surplus.hops.length, 1);
    assert.equal(surplus.hops[0].fromHubId, nashik.id);
    assert.equal(surplus.hops[0].toHubId, pune.id);
    assert.equal(
      (await call('POST', `/api/v1/shipments/${surplus.legs[0].id}/receive`)).status,
      200,
    );
    assert.equal(await hubStock(nashik), 12);
    assert.equal(await hubStock(pune), 45);

    // 5. Illegal routes are refused: the same hub and a hub outside the hierarchy.
    const sameHub = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: pune.id,
      quantity: 1,
      mode: 'live',
    });
    assert.equal(sameHub.status, 409);
    assert.equal((await json(sameHub)).error.code, 'SAME_HUB');
    const noRoute = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: free.id,
      quantity: 1,
      mode: 'live',
    });
    assert.equal(noRoute.status, 409);
    assert.equal((await json(noRoute)).error.code, 'NO_TRANSFER_ROUTE');
    const noSourceRoute = await createTransfer({
      productId: valve.id,
      fromHubId: free.id,
      toHubId: pune.id,
      quantity: 1,
      mode: 'live',
    });
    assert.equal(noSourceRoute.status, 409);
    assert.equal((await json(noSourceRoute)).error.code, 'NO_TRANSFER_ROUTE');

    // 6. Destination capacity is refused at receipt and leaves the other part
    // open. Two FEFO batches (2 returned + 4 late) leave as two parts; the
    // 2-unit part fits a 5-unit area, the 4-unit part does not.
    const tooBig = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: satara.id,
      quantity: 6,
      mode: 'live',
    });
    assert.equal(tooBig.status, 201);
    const tooBigTransfer = await json(tooBig);
    assert.equal(tooBigTransfer.legs.length, 2, 'two source batches leave as two parts');
    assert.deepEqual(tooBigTransfer.legs.map((leg) => leg.quantity), [2, 4]);
    assert.equal(await hubStock(pune), 39);
    const firstSataraPart = await call(
      'POST',
      `/api/v1/shipments/${tooBigTransfer.legs[0].id}/receive`,
    );
    assert.equal(firstSataraPart.status, 200);
    assert.equal(await hubStock(satara), 2);
    const capacityRefusal = await call(
      'POST',
      `/api/v1/shipments/${tooBigTransfer.legs[1].id}/receive`,
    );
    assert.equal(capacityRefusal.status, 409);
    assert.equal((await json(capacityRefusal)).error.code, 'ZONE_CAPACITY_EXCEEDED');
    assert.equal(await hubStock(satara), 2);
    const tooBigAfter = (await listTransfers(`hubId=${satara.id}`)).transfers[0];
    assert.equal(tooBigAfter.status, 'in_transit');
    assert.equal(
      tooBigAfter.legs.find((leg) => leg.id === tooBigTransfer.legs[0].id).status,
      'delivered',
    );
    assert.equal(
      tooBigAfter.legs.find((leg) => leg.id === tooBigTransfer.legs[1].id).status,
      'created',
    );
    const sataraIn = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, refId: new ObjectId(tooBigTransfer.id), type: 'transfer_in' })
      .toArray();
    assert.deepEqual(
      sataraIn.map((movement) => movement.quantity),
      [2],
      'no transfer_in is written when capacity refuses',
    );

    // 7. Simulation stock and transfers never touch the live ledger or live view.
    assert.equal(
      (await receiveStock(pune, areas['Pune Store'], valve, 100, { mode: 'simulation' })).status,
      201,
    );
    const liveBeforeSim = await overview();
    const livePuneBefore = await hubStock(pune);
    const simResponse = await createTransfer({
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: nashik.id,
      quantity: 20,
      mode: 'simulation',
    });
    assert.equal(simResponse.status, 201);
    const simulated = await json(simResponse);
    assert.equal(simulated.mode, 'simulation');

    const liveAfterSimCreate = await overview();
    assert.equal(liveAfterSimCreate.totals.inTransitUnits, liveBeforeSim.totals.inTransitUnits);
    assert.equal(liveAfterSimCreate.totals.onHand, liveBeforeSim.totals.onHand);
    assert.equal(await hubStock(pune), livePuneBefore);
    assert.equal(await hubStock(nashik), 12);

    const simulationOverview = await overview('simulation');
    assert.equal(simulationOverview.totals.inTransitUnits, 20);
    assert.equal(
      simulationOverview.products
        .find((row) => row.id === valve.id)
        .hubs.find((cell) => cell.hubId === nashik.id).inTransitUnits,
      20,
    );
    assert.equal(
      (await listTransfers()).transfers.some((transfer) => transfer.id === simulated.id),
      false,
      'the live transfer list excludes simulated transfers',
    );
    assert.equal(
      (await listTransfers('mode=simulation')).transfers.some(
        (transfer) => transfer.id === simulated.id,
      ),
      true,
    );
    const simReceive = await call('POST', `/api/v1/shipments/${simulated.legs[0].id}/receive`);
    assert.equal(simReceive.status, 200);
    assert.equal(await hubStock(nashik), 12, 'live stock is untouched by the simulated receipt');
    const simNashik = await json(await call('GET', `/api/v1/hubs/${nashik.id}/stock?mode=simulation`));
    assert.equal(
      simNashik.stock.reduce((total, row) => total + row.onHand, 0),
      20,
    );
    assert.equal((await overview()).totals.inTransitUnits, liveBeforeSim.totals.inTransitUnits);
    const liveSimMovements = await db
      .collection('inventoryMovements')
      .find({ organizationId: org._id, mode: 'live', refId: new ObjectId(simulated.id) })
      .toArray();
    assert.equal(liveSimMovements.length, 0);

    // 8. Two concurrent transfers cannot oversell the source hub.
    assert.equal(await hubStock(nashik), 12);
    const concurrent = await Promise.all([
      createTransfer({
        productId: valve.id,
        fromHubId: nashik.id,
        toHubId: pune.id,
        quantity: 8,
        mode: 'live',
      }),
      createTransfer({
        productId: valve.id,
        fromHubId: nashik.id,
        toHubId: pune.id,
        quantity: 8,
        mode: 'live',
      }),
    ]);
    const statuses = concurrent.map((response) => response.status).sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409], 'one transfer wins and the other is refused');
    const refused = concurrent.find((response) => response.status === 409);
    assert.equal((await json(refused)).error.code, 'INSUFFICIENT_SOURCE_STOCK');
    assert.equal(await hubStock(nashik), 4, 'only the winning transfer left the source');
    const createdTransfers = await db
      .collection('stockTransfers')
      .countDocuments({
        organizationId: org._id,
        mode: 'live',
        fromHubId: new ObjectId(nashik.id),
        toHubId: new ObjectId(pune.id),
        quantity: 8,
      });
    assert.equal(createdTransfers, 1);

    // 9. Permissions and tenant scope.
    const viewerCreate = await viewerCall('POST', '/api/v1/inventory/transfers', {
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: nashik.id,
      quantity: 1,
      mode: 'live',
    });
    assert.equal(viewerCreate.status, 403);
    assert.equal((await viewerCall('GET', '/api/v1/inventory/transfers')).status, 200);

    assert.deepEqual((await json(await otherCall('GET', '/api/v1/inventory/transfers'))).transfers, []);
    const foreignCreate = await otherCall('POST', '/api/v1/inventory/transfers', {
      productId: valve.id,
      fromHubId: pune.id,
      toHubId: nashik.id,
      quantity: 1,
      mode: 'live',
    });
    assert.equal(foreignCreate.status, 404);
    const foreignReceive = await otherCall(
      'POST',
      `/api/v1/shipments/${firstLeg.id}/receive`,
    );
    assert.equal(foreignReceive.status, 404);
    assert.equal((await json(foreignReceive)).error.code, 'SHIPMENT_NOT_FOUND');

    const foreignOverview = await json(await otherCall('GET', '/api/v1/inventory/overview'));
    assert.equal(foreignOverview.totals.hubs, 0);
    assert.equal(foreignOverview.totals.onHand, 0);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
