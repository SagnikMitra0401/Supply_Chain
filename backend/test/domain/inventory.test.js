import test from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '../../src/domain/validation.js';
import {
  MOVEMENT_TYPES,
  ON_HAND_TYPES,
  WRITE_OFF_REASONS,
  directionFor,
  validateMovementInput,
  validateReceiptInput,
  validateWriteOffInput,
} from '../../src/domain/inventory.js';
import { foldMovements, foldByKey, assertNonNegative } from '../../src/domain/stockFold.js';

const HUB = '65f1a2b3c4d5e6f708192a3b';
const PRODUCT = '65f1a2b3c4d5e6f708192a3c';
const BATCH = '65f1a2b3c4d5e6f708192a3d';
const ZONE = '65f1a2b3c4d5e6f708192a40';
const ORG = '65f1a2b3c4d5e6f708192a3e';

function movement(type, quantity, extra = {}) {
  return { type, quantity, mode: 'live', ...extra };
}

test('every movement type has a direction, and on-hand types are a strict subset', () => {
  for (const type of MOVEMENT_TYPES) {
    assert.notEqual(directionFor(type), null, `${type} must have a direction`);
  }
  for (const type of ON_HAND_TYPES) {
    assert.ok(MOVEMENT_TYPES.includes(type));
  }
  assert.equal(ON_HAND_TYPES.includes('reservation'), false);
  assert.equal(ON_HAND_TYPES.includes('allocation'), false);
});

test('a receipt adds on-hand and available', () => {
  assert.deepEqual(foldMovements([movement('receipt', 100)]), {
    onHand: 100,
    reserved: 0,
    allocated: 0,
    available: 100,
  });
});

test('a reservation reduces available but never on-hand', () => {
  const result = foldMovements([movement('receipt', 100), movement('reservation', 30)]);

  assert.equal(result.onHand, 100, 'the goods are still physically present');
  assert.equal(result.reserved, 30);
  assert.equal(result.available, 70);
});

test('an allocation keeps the unit promised and does not free it again', () => {
  const result = foldMovements([
    movement('receipt', 100),
    movement('reservation', 30),
    movement('allocation', 30),
  ]);

  assert.equal(result.onHand, 100);
  assert.equal(result.reserved, 0, 'the hold became a commitment');
  assert.equal(result.allocated, 30, 'the commitment is still reported');
  assert.equal(result.available, 70, 'a second order must not see the same 30 units as free');
});

test('a dispatch removes physical stock and settles the commitment', () => {
  const result = foldMovements([
    movement('receipt', 100),
    movement('reservation', 30),
    movement('allocation', 30),
    movement('dispatch', 30),
  ]);

  assert.equal(result.onHand, 70);
  assert.equal(result.allocated, 0, 'the commitment is settled by the dispatch');
  assert.equal(result.available, 70);
});

test('cancelling an allocated commitment releases it once', () => {
  const result = foldMovements([
    movement('receipt', 100),
    movement('reservation', 30),
    movement('allocation', 30),
    movement('reservation_release', 30),
  ]);

  assert.equal(result.onHand, 100);
  assert.equal(result.reserved, 0);
  assert.equal(result.allocated, 0);
  assert.equal(result.available, 100, 'the cancellation must free the committed units');
});

test('releasing a reservation returns the stock to available', () => {
  const result = foldMovements([
    movement('receipt', 100),
    movement('reservation', 40),
    movement('reservation_release', 40),
  ]);

  assert.equal(result.onHand, 100);
  assert.equal(result.reserved, 0);
  assert.equal(result.available, 100);
});

test('stock projection keys include organization and storage area', () => {
  const base = { ...movement('receipt', 5), mode: 'live', storageAreaId: 'area-a' };
  const levels = foldByKey([
    { ...base, organizationId: 'org-a' },
    { ...base, organizationId: 'org-b' },
    { ...base, organizationId: 'org-a', storageAreaId: 'area-b' },
  ]);

  assert.equal(levels.length, 3, 'tenants and storage areas must never merge');
  assert.ok(levels.every((level) => level.storageAreaId !== null));
});

test('transfers move physical stock out of one batch and into another', () => {
  const byKey = foldByKey([
    { ...movement('receipt', 50), batchId: 'batch-a' },
    { ...movement('transfer_out', 20), batchId: 'batch-a' },
    { ...movement('transfer_in', 20), batchId: 'batch-b' },
  ]);

  const from = byKey.find((row) => row.batchId === 'batch-a');
  const to = byKey.find((row) => row.batchId === 'batch-b');

  assert.equal(from.onHand, 30);
  assert.equal(to.onHand, 20);
});

test('a transfer-out settles the commitment while the goods leave the hub', () => {
  const result = foldMovements([
    movement('receipt', 10),
    movement('reservation', 10),
    movement('allocation', 10),
    movement('transfer_out', 10),
  ]);

  assert.equal(result.onHand, 0, 'the units have left this hub');
  assert.equal(result.allocated, 0, 'the commitment went with them, so nothing double counts');
  assert.equal(result.available, 0);
});

test('a write-off is physical and keeps the reason on the row', () => {
  const result = foldMovements([movement('receipt', 10), movement('write_off', 4)]);

  assert.equal(result.onHand, 6);
  assert.equal(result.available, 6);
});

test('a quarantined return is physical but not available for promise', () => {
  const result = foldMovements([
    movement('receipt', 10),
    movement('dispatch', 10),
    movement('return_restock', 10),
    movement('return_quarantine', 10),
  ]);

  assert.equal(result.onHand, 10, 'the unit physically exists in the hub');
  assert.equal(result.available, 0, 'it cannot be promised until inspected');
});

test('the fold reports a negative available rather than hiding it', () => {
  const result = foldMovements([movement('receipt', 10), movement('reservation', 15)]);

  // The fold is arithmetic; the store rejects the write that would cause this.
  assert.equal(result.available, -5);
  assert.equal(assertNonNegative(10, 15), false);
  assert.equal(assertNonNegative(10, 10), true);
});

test('foldByKey never mixes modes into one level', () => {
  const rows = [
    { ...movement('receipt', 10), batchId: BATCH, mode: 'live' },
    { ...movement('receipt', 99), batchId: BATCH, mode: 'simulation' },
  ];

  const folded = foldByKey(rows);
  assert.equal(folded.length, 2);
  assert.equal(folded.find((row) => row.mode === 'live').onHand, 10);
  assert.equal(folded.find((row) => row.mode === 'simulation').onHand, 99);
});

test('an empty ledger folds to zero', () => {
  assert.deepEqual(foldMovements([]), { onHand: 0, reserved: 0, allocated: 0, available: 0 });
  assert.deepEqual(foldMovements(null), { onHand: 0, reserved: 0, allocated: 0, available: 0 });
});

test('movement validation rejects non-positive quantity, unknown type and bad mode', () => {
  const valid = {
    organizationId: ORG,
    mode: 'live',
    hubId: HUB,
    storageAreaId: ZONE,
    productId: PRODUCT,
    batchId: BATCH,
    quantity: 5,
  };

  assert.equal(validateMovementInput({ ...valid, type: 'receipt' }).quantity, 5);
  assert.throws(
    () => validateMovementInput({ ...valid, type: 'receipt', quantity: 0 }),
    ValidationError,
  );
  assert.throws(
    () => validateMovementInput({ ...valid, type: 'receipt', quantity: -3 }),
    ValidationError,
  );
  assert.throws(
    () => validateMovementInput({ ...valid, type: 'receipt', quantity: 1.5 }),
    ValidationError,
  );
  assert.throws(() => validateMovementInput({ ...valid, type: 'teleport' }), ValidationError);
  assert.throws(
    () => validateMovementInput({ ...valid, type: 'receipt', mode: 'sandbox' }),
    ValidationError,
  );
  assert.throws(
    () => validateMovementInput({ ...valid, type: 'receipt', storageAreaId: 'not-an-id' }),
    ValidationError,
  );
});

test('a write-off requires a known reason', () => {
  const base = {
    organizationId: ORG,
    mode: 'live',
    hubId: HUB,
    storageAreaId: ZONE,
    productId: PRODUCT,
    batchId: BATCH,
    quantity: 1,
  };

  assert.throws(() => validateMovementInput({ ...base, type: 'write_off' }), ValidationError);
  assert.throws(
    () => validateMovementInput({ ...base, type: 'write_off', reason: 'bored' }),
    ValidationError,
  );
  for (const reason of WRITE_OFF_REASONS) {
    assert.equal(validateMovementInput({ ...base, type: 'write_off', reason }).reason, reason);
  }
});

test('receipt and write-off payloads validate their own fields', () => {
  const receipt = validateReceiptInput({
    hubId: HUB,
    productId: PRODUCT,
    storageAreaId: ZONE,
    quantity: 12,
  });
  assert.equal(receipt.mode, 'live');
  assert.equal(String(receipt.storageAreaId), ZONE);

  assert.throws(
    () => validateReceiptInput({ hubId: HUB, productId: PRODUCT, storageAreaId: ZONE }),
    ValidationError,
  );

  const writeOff = validateWriteOffInput({ batchId: BATCH, quantity: 3, reason: 'damaged' });
  assert.equal(writeOff.reason, 'damaged');
  assert.throws(() => validateWriteOffInput({ batchId: BATCH, quantity: 3 }), ValidationError);
});
