import test from 'node:test';
import assert from 'node:assert/strict';
import { IndexSetupError, requireIndexes } from '../../src/db/startup.js';

test('a failing index build is turned into a fatal startup error', async () => {
  const failure = Object.assign(new Error('duplicate key'), { code: 11000 });
  const db = {
    collection: () => ({
      createIndex: async () => {
        throw failure;
      },
    }),
  };

  await assert.rejects(requireIndexes(db), (error) => {
    assert.ok(error instanceof IndexSetupError);
    assert.equal(error.code, 11000);
    assert.equal(error.cause, failure);
    assert.match(error.message, /refusing to start/);
    return true;
  });
});

test('a successful index build resolves without throwing', async () => {
  const created = [];
  const db = {
    collection: (name) => ({
      createIndex: async (keys) => {
        created.push([name, keys]);
      },
    }),
  };

  await assert.doesNotReject(requireIndexes(db));
  assert.equal(created.length > 0, true);
});
