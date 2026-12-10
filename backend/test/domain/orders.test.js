import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESERVATION_TTL_MS,
  orderStatusAfterAllocation,
  validateOrderInput,
} from '../../src/domain/orders.js';
import {
  allocationReason,
  allocationScore,
  capacityPenalty,
  distanceKm,
  freshnessPenalty,
} from '../../src/domain/allocation.js';

const DESTINATION = { type: 'Point', coordinates: [88.3639, 22.5726] };
const NEARBY = { type: 'Point', coordinates: [88.3639, 22.5726] };
const FAR = { type: 'Point', coordinates: [72.8777, 19.076] };

test('an order needs a destination and at least one positive line', () => {
  assert.throws(
    () => validateOrderInput({ reference: 'ORD-1', lines: [] }),
    /destination is required/,
  );
  assert.throws(
    () =>
      validateOrderInput({
        reference: 'ORD-1',
        destination: { point: DESTINATION },
        lines: [{ productId: 'a'.repeat(24), quantity: 0 }],
      }),
    /positive integer/,
  );
});

test('an order normalizes its reference and defaults to live mode', () => {
  const parsed = validateOrderInput({
    reference: '  ord  42 ',
    destination: { point: DESTINATION, label: 'Customer' },
    lines: [{ productId: 'a'.repeat(24), quantity: 3 }],
  });

  assert.equal(parsed.referenceNormalized, 'ORD 42');
  assert.equal(parsed.mode, 'live');
  assert.equal(parsed.destination.label, 'Customer');
});

test('allocation status is order-wide, not line-wide', () => {
  assert.equal(orderStatusAfterAllocation({ requested: 12, allocated: 0 }), 'placed');
  assert.equal(orderStatusAfterAllocation({ requested: 12, allocated: 5 }), 'partially_allocated');
  assert.equal(orderStatusAfterAllocation({ requested: 12, allocated: 12 }), 'allocated');
  assert.equal(RESERVATION_TTL_MS, 900_000);
});

test('distance is zero at the same point and grows with separation', () => {
  assert.equal(distanceKm(NEARBY, DESTINATION), 0);
  const far = distanceKm(FAR, DESTINATION);
  assert.ok(far > 1500 && far < 1800, `expected roughly 1650 km, got ${far}`);
});

test('freshness and capacity are bounded, visible penalties', () => {
  assert.equal(freshnessPenalty(null), 0);
  assert.equal(freshnessPenalty('2026-01-01T00:00:00.000Z', new Date('2026-02-01T00:00:00.000Z')), Number.POSITIVE_INFINITY);
  assert.ok(freshnessPenalty('2026-01-10T00:00:00.000Z', new Date('2026-01-01T00:00:00.000Z')) > 0);

  assert.equal(capacityPenalty({ occupancy: 50, capacityUnits: null }), 0);
  assert.equal(capacityPenalty({ occupancy: 50, capacityUnits: 100 }), 1);
  assert.equal(capacityPenalty({ occupancy: 500, capacityUnits: 100 }), 2);
});

test('the score and reason expose every ranking input', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');
  const score = allocationScore({
    hubLocation: NEARBY,
    destination: DESTINATION,
    expiryAt: '2026-01-20T00:00:00.000Z',
    occupancy: 20,
    capacityUnits: 100,
    now,
  });
  assert.equal(score, freshnessPenalty('2026-01-20T00:00:00.000Z', now) + 0.4);

  const reason = allocationReason({
    distance: 0,
    available: 5,
    occupancy: 20,
    capacityUnits: 100,
    expiryAt: '2026-01-20T00:00:00.000Z',
    now,
  });
  assert.match(reason, /0\.0 km from destination/);
  assert.match(reason, /5 available/);
  assert.match(reason, /20\/100 units in storage area/);
  assert.match(reason, /expires in 19d/);
});
