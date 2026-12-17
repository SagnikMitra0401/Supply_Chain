import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isLegalTransferEdge,
  planStockTransferHops,
  validateStockTransferInput,
} from '../../src/domain/stockTransfers.js';

const major = (id, zoneId) => ({ _id: id, networkRole: 'major', networkZoneId: zoneId, name: id });
const minor = (id, zoneId) => ({ _id: id, networkRole: 'minor', networkZoneId: zoneId, name: id });
const satellite = (id, parentHubId) => ({
  _id: id,
  networkRole: 'satellite',
  parentHubId,
  name: id,
});

const HUBS = new Map(
  [
    major('major-west', 'west'),
    major('major-east', 'east'),
    minor('minor-west', 'west'),
    minor('minor-west-2', 'west'),
    minor('minor-east', 'east'),
    satellite('sat-west', 'major-west'),
    satellite('sat-east', 'major-east'),
    { _id: 'free', name: 'Free', tier: 'local' },
    { _id: 'legacy-major', name: 'Legacy Major', tier: 'major' },
  ].map((hub) => [hub._id, hub]),
);

const edge = (from, to) =>
  isLegalTransferEdge(HUBS.get(from), HUBS.get(to), HUBS);

test('legal edges are only the ADR 0020 hierarchy edges', () => {
  // major -> own-zone minor and its own satellites
  assert.equal(edge('major-west', 'minor-west'), true);
  assert.equal(edge('major-west', 'sat-west'), true);
  assert.equal(edge('major-west', 'minor-east'), false);
  assert.equal(edge('major-west', 'sat-east'), false);

  // major <-> major across zones only
  assert.equal(edge('major-west', 'major-east'), true);
  assert.equal(edge('major-east', 'major-west'), true);
  assert.equal(edge('major-west', 'major-west'), false);

  // minor/satellite -> their own/parent major only (surplus return)
  assert.equal(edge('minor-west', 'major-west'), true);
  assert.equal(edge('minor-west', 'major-east'), false);
  assert.equal(edge('sat-west', 'major-west'), true);
  assert.equal(edge('sat-west', 'major-east'), false);

  // never minor <-> minor, satellite <-> minor, or unassigned hubs
  assert.equal(edge('minor-west', 'minor-west-2'), false);
  assert.equal(edge('minor-west', 'sat-west'), false);
  assert.equal(edge('sat-west', 'minor-west'), false);
  assert.equal(edge('free', 'major-west'), false);
  assert.equal(edge('major-west', 'free'), false);
  assert.equal(edge('legacy-major', 'minor-west'), false);
});

test('a legal direct edge plans one hop', () => {
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('major-west'),
      toHub: HUBS.get('minor-west'),
      hubsById: HUBS,
    }),
    { ok: true, hops: [{ fromHubId: 'major-west', toHubId: 'minor-west' }] },
  );
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('minor-west'),
      toHub: HUBS.get('major-west'),
      hubsById: HUBS,
    }),
    { ok: true, hops: [{ fromHubId: 'minor-west', toHubId: 'major-west' }] },
  );
});

test('a route that needs the majors is planned as an ordered hop chain', () => {
  // minor -> own major -> foreign major -> foreign minor
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('minor-west'),
      toHub: HUBS.get('minor-east'),
      hubsById: HUBS,
    }),
    {
      ok: true,
      hops: [
        { fromHubId: 'minor-west', toHubId: 'major-west' },
        { fromHubId: 'major-west', toHubId: 'major-east' },
        { fromHubId: 'major-east', toHubId: 'minor-east' },
      ],
    },
  );

  // two minors in one zone go through their own major
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('minor-west'),
      toHub: HUBS.get('minor-west-2'),
      hubsById: HUBS,
    }),
    {
      ok: true,
      hops: [
        { fromHubId: 'minor-west', toHubId: 'major-west' },
        { fromHubId: 'major-west', toHubId: 'minor-west-2' },
      ],
    },
  );

  // a satellite routes through its parent major; a major reaches a foreign
  // satellite through the foreign major.
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('sat-west'),
      toHub: HUBS.get('minor-west'),
      hubsById: HUBS,
    }),
    {
      ok: true,
      hops: [
        { fromHubId: 'sat-west', toHubId: 'major-west' },
        { fromHubId: 'major-west', toHubId: 'minor-west' },
      ],
    },
  );
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('major-west'),
      toHub: HUBS.get('sat-east'),
      hubsById: HUBS,
    }),
    {
      ok: true,
      hops: [
        { fromHubId: 'major-west', toHubId: 'major-east' },
        { fromHubId: 'major-east', toHubId: 'sat-east' },
      ],
    },
  );
});

test('the same hub or a hub outside the hierarchy has no transfer route', () => {
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('major-west'),
      toHub: HUBS.get('major-west'),
      hubsById: HUBS,
    }),
    { ok: false, reason: 'SAME_HUB' },
  );
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('major-west'),
      toHub: HUBS.get('free'),
      hubsById: HUBS,
    }),
    { ok: false, reason: 'NO_TRANSFER_ROUTE' },
  );
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('free'),
      toHub: HUBS.get('major-west'),
      hubsById: HUBS,
    }),
    { ok: false, reason: 'NO_TRANSFER_ROUTE' },
  );
  assert.deepEqual(
    planStockTransferHops({
      fromHub: HUBS.get('legacy-major'),
      toHub: HUBS.get('minor-west'),
      hubsById: HUBS,
    }),
    { ok: false, reason: 'NO_TRANSFER_ROUTE' },
  );
});

test('input validation requires ids, a positive integer quantity and a known mode', () => {
  const parsed = validateStockTransferInput({
    productId: 'a'.repeat(24),
    fromHubId: 'b'.repeat(24),
    toHubId: 'c'.repeat(24),
    quantity: 6,
    suggestionBasis: 'BELOW_REORDER_POINT',
  });
  assert.equal(parsed.mode, 'live');
  assert.equal(parsed.quantity, 6);
  assert.equal(parsed.suggestionBasis, 'BELOW_REORDER_POINT');
  assert.equal(parsed.transportServiceId, null);

  assert.throws(
    () =>
      validateStockTransferInput({
        productId: 'a'.repeat(24),
        fromHubId: 'b'.repeat(24),
        toHubId: 'c'.repeat(24),
        quantity: 0,
      }),
    /quantity must be a positive integer/,
  );
  assert.throws(
    () =>
      validateStockTransferInput({
        productId: 'a'.repeat(24),
        fromHubId: 'b'.repeat(24),
        toHubId: 'c'.repeat(24),
        quantity: 2,
        mode: 'test',
      }),
    /mode must be one of/,
  );
});
