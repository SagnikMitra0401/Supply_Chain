import test from 'node:test';
import assert from 'node:assert/strict';
import { formatOrderNumber } from '../../src/domain/orderNumber.js';

test('an order number is a year and a six-digit sequence', () => {
  assert.equal(formatOrderNumber({ year: 2026, sequence: 1 }), 'ORD-2026-000001');
  assert.equal(formatOrderNumber({ year: 2026, sequence: 123456 }), 'ORD-2026-123456');
});

test('a part outside the range is refused', () => {
  assert.throws(() => formatOrderNumber({ year: 1999, sequence: 1 }), /year/);
  assert.throws(() => formatOrderNumber({ year: 2026, sequence: 0 }), /sequence/);
  assert.throws(() => formatOrderNumber({ year: 2026, sequence: 1_000_000 }), /sequence/);
  assert.throws(() => formatOrderNumber({ year: 2026, sequence: 1.5 }), /sequence/);
});
