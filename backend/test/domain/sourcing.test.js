import test from 'node:test';
import assert from 'node:assert/strict';
import { availabilityBand, rankSourcing } from '../../src/domain/sourcing.js';

const near = {
  hubId: 'hub-near',
  productId: 'p1',
  role: 'minor',
  distanceKm: 4.2,
  available: 2,
};
const far = {
  hubId: 'hub-far',
  productId: 'p1',
  role: 'major',
  distanceKm: 40,
  available: 10,
};

test('the nearest hub covers first, then the next one', () => {
  const result = rankSourcing({
    lines: [{ productId: 'p1', quantity: 5 }],
    candidates: [far, near],
  });

  assert.equal(result.fullyCovered, true);
  assert.equal(result.basis, 'coverage');
  assert.deepEqual(
    result.lines[0].hubs.map((hub) => hub.hubId),
    ['hub-near', 'hub-far'],
  );
  assert.equal(result.lines[0].hubs[0].quantity, 2);
  assert.equal(result.lines[0].hubs[1].quantity, 3);
  assert.equal(result.lines[0].covered, 5);
});

test('a short line reports what is missing instead of rounding up', () => {
  const result = rankSourcing({
    lines: [{ productId: 'p1', quantity: 8 }],
    candidates: [near],
  });

  assert.equal(result.fullyCovered, false);
  assert.equal(result.lines[0].covered, 2);
  assert.equal(result.lines[0].missing, 6);
  // No promise is made when the network cannot cover the line.
  assert.equal(result.promise, null);
});

test('two batches in one hub are one sourcing option', () => {
  const result = rankSourcing({
    lines: [{ productId: 'p1', quantity: 3 }],
    candidates: [near, { ...near, distanceKm: 4.1, available: 1 }],
  });

  assert.equal(result.lines[0].hubs.length, 1);
  assert.equal(result.lines[0].hubs[0].available, 3);
});

test('no candidate is an honest empty answer with the nearest-major basis', () => {
  const result = rankSourcing({ lines: [{ productId: 'p1', quantity: 1 }], candidates: [] });

  assert.equal(result.basis, 'nearestMajor');
  assert.equal(result.fullyCovered, false);
  assert.deepEqual(result.lines[0].hubs, []);
});

test('the promise is kept only when every line is covered', () => {
  const promise = { estimateAt: '2026-12-20T10:00:00.000Z', basis: 'service' };
  const covered = rankSourcing({
    lines: [{ productId: 'p1', quantity: 2 }],
    candidates: [near],
    promise,
  });
  const short = rankSourcing({
    lines: [{ productId: 'p1', quantity: 9 }],
    candidates: [near],
    promise,
  });

  assert.equal(covered.promise, promise);
  assert.equal(short.promise, null);
});

test('the catalogue band follows the same coverage rule', () => {
  assert.equal(availabilityBand({ line: { covered: 0 } }), 'out_of_stock');
  assert.equal(availabilityBand({ line: { covered: 1 }, requested: 3 }), 'low');
  assert.equal(availabilityBand({ line: { covered: 3 }, requested: 3 }), 'in_stock');
  assert.equal(availabilityBand({ line: null }), 'unknown');
});
