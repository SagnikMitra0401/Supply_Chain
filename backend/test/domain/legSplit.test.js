import test from 'node:test';
import assert from 'node:assert/strict';
import { splitLegQuantities } from '../../src/domain/legSplit.js';

test('capacity split: a hop leaves as parts that sum to the hop quantity', () => {
  // Workstream N4 proof case: capacity 4, quantity 10 → 4 + 4 + 2.
  assert.deepEqual(splitLegQuantities(10, 4), [4, 4, 2]);
  assert.equal(
    splitLegQuantities(10, 4).reduce((total, part) => total + part, 0),
    10,
  );

  // An exact multiple leaves no empty part.
  assert.deepEqual(splitLegQuantities(8, 4), [4, 4]);
  // A hop smaller than one vehicle is still a single part.
  assert.deepEqual(splitLegQuantities(3, 4), [3]);
});

test('capacity split: no usable capacity means one leg, as before', () => {
  assert.deepEqual(splitLegQuantities(10, null), [10]);
  assert.deepEqual(splitLegQuantities(10, undefined), [10]);
  assert.deepEqual(splitLegQuantities(10, 0), [10]);
  assert.deepEqual(splitLegQuantities(10, -4), [10]);
  assert.deepEqual(splitLegQuantities(10, 'not a number'), [10]);
});

test('capacity split: an empty or invalid quantity has no legs', () => {
  assert.deepEqual(splitLegQuantities(0, 4), []);
  assert.deepEqual(splitLegQuantities(-2, 4), []);
  assert.deepEqual(splitLegQuantities(null, 4), []);
});
