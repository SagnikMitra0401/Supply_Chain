import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { migrateStorageAreas } from '../../src/db/migrations/storageAreas.js';
import { foldByKey } from '../../src/domain/stockFold.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';

function totals(rows) {
  const sums = new Map();
  for (const row of foldByKey(rows)) {
    const key = `${row.hubId}:${row.productId}`;
    sums.set(key, (sums.get(key) ?? 0) + row.onHand);
  }
  return Object.fromEntries([...sums.entries()].sort());
}

test('N6 migration renames storage zones without changing the ledger', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);

  const org = new ObjectId();
  const hub = new ObjectId();
  const product = new ObjectId();
  const batch = new ObjectId();
  const zone = new ObjectId();
  const order = new ObjectId();

  await db.collection('zones').insertOne({ _id: zone, organizationId: org, name: 'Cold' });
  await db.collection('hubZones').insertOne({ organizationId: org, hubId: hub, zoneId: zone });
  await db.collection('stockBatches').insertOne({
    _id: batch,
    organizationId: org,
    hubId: hub,
    zoneId: zone,
    productId: product,
    status: 'available',
  });
  await db.collection('products').insertOne({
    _id: product,
    organizationId: org,
    sku: 'SKU-1',
    defaultZoneId: zone,
  });
  await db.collection('allocations').insertOne({
    organizationId: org,
    orderId: order,
    hubId: hub,
    zoneId: zone,
    productId: product,
    batchId: batch,
    quantity: 2,
    status: 'reserved',
  });
  await db.collection('orderLegPlans').insertOne({
    organizationId: org,
    orderId: order,
    sequence: 1,
    fromHubId: hub,
    toHubId: null,
    fromZoneId: zone,
    toZoneId: null,
  });
  await db.collection('inventoryMovements').insertMany([
    {
      organizationId: org,
      mode: 'live',
      hubId: hub,
      zoneId: zone,
      productId: product,
      batchId: batch,
      type: 'receipt',
      quantity: 10,
    },
    {
      organizationId: org,
      mode: 'live',
      hubId: hub,
      zoneId: zone,
      productId: product,
      batchId: batch,
      type: 'write_off',
      quantity: 3,
    },
  ]);

  const before = totals(await db.collection('inventoryMovements').find({}).toArray());
  assert.deepEqual(before, { [`${hub}:${product}`]: 7 });

  const dry = await migrateStorageAreas(db);
  assert.equal(dry.applied, false);
  assert.equal(dry.fields.find((step) => step.collection === 'inventoryMovements').count, 2);
  // A dry run changes nothing.
  assert.ok(await db.collection('zones').findOne({ _id: zone }));

  const result = await migrateStorageAreas(db, { apply: true });
  assert.equal(result.applied, true);

  const collections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name),
  );
  assert.ok(collections.has('storageAreas'));
  assert.ok(collections.has('hubStorageAreas'));
  assert.equal(collections.has('zones'), false);
  assert.equal(collections.has('hubZones'), false);

  const area = await db.collection('storageAreas').findOne({ _id: zone });
  assert.equal(area.name, 'Cold');
  assert.ok(await db.collection('hubStorageAreas').findOne({ hubId: hub, storageAreaId: zone }));
  assert.ok(await db.collection('stockBatches').findOne({ _id: batch, storageAreaId: zone }));
  assert.ok(await db.collection('products').findOne({ _id: product, defaultStorageAreaId: zone }));
  assert.ok(await db.collection('allocations').findOne({ zoneId: { $exists: false } }));
  const plan = await db.collection('orderLegPlans').findOne({ orderId: order });
  assert.equal(String(plan.fromStorageAreaId), String(zone));
  assert.equal(plan.fromZoneId, undefined);

  const moved = await db.collection('inventoryMovements').find({}).toArray();
  assert.equal(moved.every((row) => row.storageAreaId && row.zoneId === undefined), true);
  assert.deepEqual(totals(moved), before, 'the ledger folds to the same stock');

  // Running again is a no-op, not a failure.
  const again = await migrateStorageAreas(db, { apply: true });
  assert.equal(again.plan.length, 0);
  assert.equal(again.fields.length, 0);

  await resetTestDatabase(db);
  await client.close();
});

// The API creates `storageAreas` (and its indexes) when it starts, so the target
// exists before any migration runs. That case must merge, not strand the data.
test('N6 migration merges into target collections the app already created', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);

  const org = new ObjectId();
  const hub = new ObjectId();
  const product = new ObjectId();
  const batch = new ObjectId();
  const area = new ObjectId();

  // The app started first: both target collections exist and are empty.
  await db.createCollection('storageAreas');
  await db.createCollection('hubStorageAreas');

  await db.collection('zones').insertOne({ _id: area, organizationId: org, name: 'Frozen' });
  await db.collection('hubZones').insertOne({ organizationId: org, hubId: hub, zoneId: area });
  await db.collection('stockBatches').insertOne({
    _id: batch,
    organizationId: org,
    hubId: hub,
    zoneId: area,
    productId: product,
    status: 'available',
  });
  await db.collection('inventoryMovements').insertMany([
    {
      organizationId: org,
      mode: 'live',
      hubId: hub,
      zoneId: area,
      productId: product,
      batchId: batch,
      type: 'receipt',
      quantity: 4,
    },
  ]);

  const before = totals(await db.collection('inventoryMovements').find({}).toArray());

  const dry = await migrateStorageAreas(db);
  assert.equal(dry.applied, false);
  const mergeSteps = dry.plan.filter((step) => step.step === 'mergeCollections');
  assert.equal(mergeSteps.length, 2, 'both collections merge, not skip');
  assert.equal(mergeSteps.find((step) => step.to === 'storageAreas').sourceCount, 1);
  assert.equal(dry.fields.filter((step) => step.collection === 'inventoryMovements').length, 1);
  assert.ok(await db.collection('zones').findOne({ _id: area }), 'a dry run changes nothing');

  await migrateStorageAreas(db, { apply: true });

  const collections = new Set(
    (await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name),
  );
  assert.equal(collections.has('zones'), false, 'the legacy collection is dropped after merging');
  assert.equal(collections.has('hubZones'), false);

  const moved = await db.collection('storageAreas').findOne({ _id: area });
  assert.equal(moved.name, 'Frozen');
  assert.ok(
    await db.collection('hubStorageAreas').findOne({ hubId: hub, storageAreaId: area }),
    'membership survives the merge and the field rename',
  );
  assert.ok(await db.collection('stockBatches').findOne({ _id: batch, storageAreaId: area }));

  const after = totals(await db.collection('inventoryMovements').find({}).toArray());
  assert.deepEqual(after, before, 'the ledger folds to the same stock after a merge');

  const again = await migrateStorageAreas(db, { apply: true });
  assert.equal(again.plan.length, 0, 'a second run has nothing left to merge');

  await resetTestDatabase(db);
  await client.close();
});
