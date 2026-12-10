import test from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { ensureIndexes } from '../../src/db/indexes.js';
import { createInventoryStore } from '../../src/store/inventory.js';
import { testDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';

const ORG = '65f1a2b3c4d5e6f708192a3e';
const HUB = '65f1a2b3c4d5e6f708192a3b';
const PRODUCT = '65f1a2b3c4d5e6f708192a3c';
const BATCH = '65f1a2b3c4d5e6f708192a3d';
const ZONE = '65f1a2b3c4d5e6f708192a40';

async function setup(label) {
  const { uri, name } = testDatabase(MONGODB_URI, label);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  const db = client.db();
  await db.dropDatabase();
  await ensureIndexes(db);

  return { client, db, inventory: createInventoryStore(db) };
}

function base(type, quantity, extra = {}) {
  return {
    organizationId: ORG,
    mode: 'live',
    hubId: HUB,
    storageAreaId: ZONE,
    productId: PRODUCT,
    batchId: BATCH,
    type,
    quantity,
    ...extra,
  };
}

test('movements append and fold through the store', { skip: SKIP }, async () => {
  const { client, inventory } = await setup('invfold');

  try {
    await inventory.appendMovement({ movement: base('receipt', 100) });
    await inventory.appendMovement({ movement: base('reservation', 30) });
    await inventory.appendMovement({ movement: base('allocation', 30) });

    const fold = await inventory.foldBatch({ organizationId: ORG, batchId: BATCH });

    assert.equal(fold.onHand, 100);
    assert.equal(fold.allocated, 30);
    assert.equal(fold.available, 70, 'the allocated 30 must not be promiseable again');
  } finally {
    await client.close();
  }
});

test('zone occupancy sums physical stock across batches', { skip: SKIP }, async () => {
  const { client, inventory } = await setup('invzone');

  try {
    const otherBatch = '65f1a2b3c4d5e6f708192a3f';
    await inventory.appendMovement({ movement: base('receipt', 10) });
    await inventory.appendMovement({ movement: base('receipt', 25, { batchId: otherBatch }) });
    // A reservation must not change pooled occupancy: the goods are still there.
    await inventory.appendMovement({ movement: base('reservation', 5) });

    const occupancy = await inventory.storageAreaOccupancy({
      organizationId: ORG,
      hubId: HUB,
      storageAreaId: ZONE,
    });

    assert.equal(occupancy, 35);
  } finally {
    await client.close();
  }
});

test('simulation and live stock fold separately', { skip: SKIP }, async () => {
  const { client, inventory } = await setup('invmode');

  try {
    await inventory.appendMovement({ movement: base('receipt', 10) });
    await inventory.appendMovement({ movement: base('receipt', 99, { mode: 'simulation' }) });

    const live = await inventory.foldBatch({ organizationId: ORG, batchId: BATCH, mode: 'live' });
    const sim = await inventory.foldBatch({
      organizationId: ORG,
      batchId: BATCH,
      mode: 'simulation',
    });

    assert.equal(live.onHand, 10);
    assert.equal(sim.onHand, 99);
  } finally {
    await client.close();
  }
});

test(
  'a write-off without a reason is rejected before it reaches the ledger',
  { skip: SKIP },
  async () => {
    const { client, inventory } = await setup('invwo');

    try {
      await assert.rejects(
        () => inventory.appendMovement({ movement: base('write_off', 5) }),
        /reason/,
      );
    } finally {
      await client.close();
    }
  },
);
