import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';
import { allocateOrderNumber, backfillOrderNumbers } from '../../src/store/orderNumbers.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';

test('order numbers increase per organization and year', { skip: SKIP }, async () => {
  const { uri } = testDatabase(MONGODB_URI);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();

  try {
    await resetTestDatabase(db);
    const orgA = new ObjectId();
    const orgB = new ObjectId();

    // Two first orders in the same year must not share a number.
    const [first, second] = await Promise.all([
      allocateOrderNumber(db, { organizationId: orgA, year: 2026 }),
      allocateOrderNumber(db, { organizationId: orgA, year: 2026 }),
    ]);
    assert.match(first, /^ORD-2026-\d{6}$/);
    assert.match(second, /^ORD-2026-\d{6}$/);
    assert.notEqual(first, second);

    assert.equal(
      await allocateOrderNumber(db, { organizationId: orgB, year: 2026 }),
      'ORD-2026-000001',
    );
    // A new year starts its own sequence.
    assert.equal(
      await allocateOrderNumber(db, { organizationId: orgA, year: 2027 }),
      'ORD-2027-000001',
    );
  } finally {
    await client.close();
  }
});

test('the backfill numbers old orders oldest first and runs once', { skip: SKIP }, async () => {
  const { uri } = testDatabase(MONGODB_URI);
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();

  try {
    await resetTestDatabase(db);
    const org = new ObjectId();
    const orders = db.collection('customerOrders');
    const late = await orders.insertOne({
      organizationId: org,
      reference: 'LATE',
      createdAt: new Date('2025-05-01T00:00:00.000Z'),
    });
    const early = await orders.insertOne({
      organizationId: org,
      reference: 'EARLY',
      createdAt: new Date('2025-01-01T00:00:00.000Z'),
    });
    const thisYear = await orders.insertOne({
      organizationId: org,
      reference: 'THIS-YEAR',
      createdAt: new Date('2026-02-01T00:00:00.000Z'),
    });

    assert.deepEqual(await backfillOrderNumbers(db), { assigned: 3 });

    const number = async (id) => (await orders.findOne({ _id: id })).orderNumber;
    assert.equal(await number(early.insertedId), 'ORD-2025-000001');
    assert.equal(await number(late.insertedId), 'ORD-2025-000002');
    assert.equal(await number(thisYear.insertedId), 'ORD-2026-000001');

    assert.deepEqual(await backfillOrderNumbers(db), { assigned: 0 });
  } finally {
    await client.close();
  }
});
