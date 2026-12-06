import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { createShipmentStore } from '../../src/store/shipments.js';
import { createOutboxRelay } from '../../src/outbox/relay.js';
import { testDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

async function setup(label) {
  const { uri, name } = testDatabase(MONGODB_URI, label);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  const db = client.db();
  await db.dropDatabase();
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const org = await auth.createOrganization('Northwind Logistics');
  const user = await auth.createUser({ email: 'ops@nw.test', passwordHash: 'x' });
  await auth.createMembership({ organizationId: org._id, userId: user._id, role: 'dispatcher' });

  const shipments = createShipmentStore(db);
  return { client, db, org, user, shipments };
}

function shipmentInput(reference) {
  return {
    reference,
    mode: 'live',
    origin: { point: KOLKATA, label: 'Kolkata hub' },
    destination: { point: MUMBAI, label: 'Mumbai hub' },
  };
}

test(
  'an operator mutation writes exactly one event and one outbox row',
  { skip: SKIP },
  async () => {
    const { client, db, org, user, shipments } = await setup('outboxpair');

    try {
      const created = await shipments.create({
        organizationId: org._id,
        input: shipmentInput('PAIR-1'),
        actorId: user._id,
      });

      const events = await db
        .collection('trackingEvents')
        .find({ organizationId: org._id, shipmentId: created._id })
        .toArray();
      const outbox = await db.collection('outbox').find({ organizationId: org._id }).toArray();

      assert.equal(events.length, 1, 'exactly one event');
      assert.equal(outbox.length, 1, 'exactly one outbox row');
      assert.equal(outbox[0].eventId, events[0].eventId);
      assert.equal(outbox[0].status, 'pending');
      assert.equal(events[0].eventType, 'shipment.created');
      assert.ok(events[0].effectiveAt instanceof Date, 'effectiveAt is persisted (ADR 0013)');
      assert.ok(events[0].idempotencyKey, 'idempotencyKey is persisted');
    } finally {
      await client.close();
    }
  },
);

test(
  'a transaction failure leaves neither the event nor the outbox row',
  { skip: SKIP },
  async () => {
    const { client, db, org, user } = await setup('outboxatomic');

    try {
      // Force a failure inside the same transaction by making the unique
      // shipment reference collide mid-transaction; the whole unit must roll back.
      const shipments = createShipmentStore(db);
      await shipments.create({
        organizationId: org._id,
        input: shipmentInput('ATOMIC-1'),
        actorId: user._id,
      });

      let threw = false;
      try {
        await shipments.create({
          organizationId: org._id,
          input: shipmentInput('ATOMIC-1'),
          actorId: user._id,
        });
      } catch {
        threw = true;
      }

      assert.equal(threw, true, 'duplicate reference must fail');

      const events = await db
        .collection('trackingEvents')
        .countDocuments({ organizationId: org._id });
      const outbox = await db.collection('outbox').countDocuments({ organizationId: org._id });
      assert.equal(events, 1, 'no orphan event from the failed write');
      assert.equal(outbox, 1, 'no orphan outbox row from the failed write');
    } finally {
      await client.close();
    }
  },
);

test(
  'the relay claims a pending row once, publishes once, and marks it published',
  { skip: SKIP },
  async () => {
    const { client, db, org, user, shipments } = await setup('relayonce');

    try {
      await shipments.create({
        organizationId: org._id,
        input: shipmentInput('RELAY-1'),
        actorId: user._id,
      });

      const published = [];
      const relay = createOutboxRelay({
        db,
        publish: async (event) => published.push(event.eventId),
        logger: { warn() {}, error() {} },
      });

      const first = await relay.runOnce();
      const second = await relay.runOnce();

      assert.equal(first.processed, 1, 'the pending row is processed');
      assert.equal(second.processed, 0, 'a published row is not processed again');
      assert.equal(published.length, 1, 'publish called exactly once');

      const row = await db.collection('outbox').findOne({ organizationId: org._id });
      assert.equal(row.status, 'published');
      assert.ok(row.publishedAt instanceof Date);
    } finally {
      await client.close();
    }
  },
);

test('a stale claim is reclaimed and retried', { skip: SKIP }, async () => {
  const { client, db, org, user, shipments } = await setup('relayreclaim');

  try {
    await shipments.create({
      organizationId: org._id,
      input: shipmentInput('RECLAIM-1'),
      actorId: user._id,
    });

    // Simulate a relay that claimed the row and then crashed.
    const past = new Date(Date.now() - 10 * 60 * 1000);
    await db.collection('outbox').updateOne(
      { organizationId: org._id },
      {
        $set: {
          status: 'claimed',
          claimedBy: 'crashed-relay',
          claimedAt: past,
          nextAttemptAt: past,
        },
      },
    );

    const published = [];
    const relay = createOutboxRelay({
      db,
      publish: async (event) => published.push(event.eventId),
      logger: { warn() {}, error() {} },
    });

    const result = await relay.runOnce();

    assert.equal(result.processed, 1, 'the reclaimed row is processed');
    assert.equal(published.length, 1);
    const row = await db.collection('outbox').findOne({ organizationId: org._id });
    assert.equal(row.status, 'published');
  } finally {
    await client.close();
  }
});

test(
  'a permanent failure lands in deadLetter after maxAttempts and stops retrying',
  { skip: SKIP },
  async () => {
    const { client, db, org, user, shipments } = await setup('relaydead');

    try {
      await shipments.create({
        organizationId: org._id,
        input: shipmentInput('DEAD-1'),
        actorId: user._id,
      });

      const relay = createOutboxRelay({
        db,
        publish: async () => {
          throw new Error('publish is permanently broken');
        },
        logger: { warn() {}, error() {} },
        config: { maxAttempts: 3 },
      });

      for (let attempt = 0; attempt < 5; attempt += 1) {
        // Clear the backoff so each attempt is immediately eligible.
        await db
          .collection('outbox')
          .updateOne({ organizationId: org._id }, { $set: { nextAttemptAt: new Date(0) } });
        await relay.runOnce();
      }

      const row = await db.collection('outbox').findOne({ organizationId: org._id });
      assert.equal(row.status, 'deadLetter');
      assert.equal(row.attempts, 3, 'attempts stop at maxAttempts');
      assert.equal(row.lastErrorCode, 'MAX_ATTEMPTS_EXCEEDED');

      const after = await relay.runOnce();
      assert.equal(after.processed, 0, 'a dead-letter row is never claimed again');
    } finally {
      await client.close();
    }
  },
);

test('two relays racing for one row deliver it only once', { skip: SKIP }, async () => {
  const { client, db, org, user, shipments } = await setup('relayrace');

  try {
    await shipments.create({
      organizationId: org._id,
      input: shipmentInput('RACE-1'),
      actorId: user._id,
    });

    const published = [];
    const makeRelay = () =>
      createOutboxRelay({
        db,
        publish: async (event) => published.push(event.eventId),
        logger: { warn() {}, error() {} },
      });

    const [a, b] = await Promise.all([makeRelay().runOnce(), makeRelay().runOnce()]);

    assert.equal(published.length, 1, 'the row is published exactly once across both relays');
    assert.equal(a.processed + b.processed, 1, 'only one relay claims it');
  } finally {
    await client.close();
  }
});
