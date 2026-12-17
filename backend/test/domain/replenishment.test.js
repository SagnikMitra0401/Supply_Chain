import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReplenishmentSuggestions,
  legalReplenishmentSource,
  replenishmentQuantity,
} from '../../src/domain/replenishment.js';

const major = (id, zoneId) => ({ _id: id, networkRole: 'major', networkZoneId: zoneId, name: id });
const minor = (id, zoneId) => ({ _id: id, networkRole: 'minor', networkZoneId: zoneId, name: id });
const satellite = (id, parentHubId) => ({ _id: id, networkRole: 'satellite', parentHubId, name: id });

const HUBS = new Map(
  [
    major('major-west', 'west'),
    minor('minor-west', 'west'),
    minor('minor-east', 'east'),
    major('major-east', 'east'),
    satellite('goa', 'major-west'),
    satellite('orphan', 'missing'),
    { _id: 'loose', name: 'Loose', tier: 'local' },
  ].map((hub) => [hub._id, hub]),
);

test('a minor may only receive from the major of its own zone', () => {
  assert.deepEqual(legalReplenishmentSource({ hub: HUBS.get('minor-west'), hubsById: HUBS }), {
    sourceHubId: 'major-west',
    reason: null,
  });
  assert.deepEqual(legalReplenishmentSource({ hub: HUBS.get('minor-east'), hubsById: HUBS }), {
    sourceHubId: 'major-east',
    reason: null,
  });
});

test('a satellite may only receive from its parent major', () => {
  assert.deepEqual(legalReplenishmentSource({ hub: HUBS.get('goa'), hubsById: HUBS }), {
    sourceHubId: 'major-west',
    reason: null,
  });
  assert.equal(
    legalReplenishmentSource({ hub: HUBS.get('orphan'), hubsById: HUBS }).reason,
    'NO_MAJOR_IN_ZONE',
  );
  assert.equal(
    legalReplenishmentSource({
      hub: satellite('bad-parent', 'minor-west'),
      hubsById: HUBS,
    }).reason,
    'NO_MAJOR_IN_ZONE',
  );
});

test('a major, an unassigned hub or a zone without a major has no legal source', () => {
  assert.equal(
    legalReplenishmentSource({ hub: HUBS.get('major-west'), hubsById: HUBS }).reason,
    'DESTINATION_IS_MAJOR',
  );
  assert.equal(
    legalReplenishmentSource({ hub: HUBS.get('loose'), hubsById: HUBS }).reason,
    'NO_MAJOR_IN_ZONE',
  );
  const withoutMajor = new Map([['minor-west', minor('minor-west', 'west')]]);
  assert.equal(
    legalReplenishmentSource({ hub: withoutMajor.get('minor-west'), hubsById: withoutMajor }).reason,
    'NO_MAJOR_IN_ZONE',
  );
});

test('the quantity is the shortfall, capped by source stock and one vehicle', () => {
  assert.equal(replenishmentQuantity({ reorderPointUnits: 10, onHand: 4, sourceOnHand: 20 }), 6);
  assert.equal(replenishmentQuantity({ reorderPointUnits: 10, onHand: 4, sourceOnHand: 2 }), 2);
  assert.equal(
    replenishmentQuantity({ reorderPointUnits: 10, onHand: 4, sourceOnHand: 20, capacityUnits: 4 }),
    4,
  );
  // At or above the point, no source, or no policy: no suggestion.
  assert.equal(replenishmentQuantity({ reorderPointUnits: 10, onHand: 10, sourceOnHand: 20 }), 0);
  assert.equal(replenishmentQuantity({ reorderPointUnits: 10, onHand: 4, sourceOnHand: 0 }), 0);
  assert.equal(replenishmentQuantity({ reorderPointUnits: null, onHand: 0, sourceOnHand: 20 }), 0);
  assert.equal(replenishmentQuantity({ reorderPointUnits: 10, onHand: -2, sourceOnHand: 20 }), 10);
});

test('suggestions count every product below its point, even when the source is empty', () => {
  const products = [
    { _id: 'p1', sku: 'A', name: 'Alpha', reorderPointUnits: 10 },
    { _id: 'p2', sku: 'B', name: 'Beta', reorderPointUnits: 5 },
    { _id: 'p3', sku: 'C', name: 'Gamma', reorderPointUnits: null },
    { _id: 'p4', sku: 'D', name: 'Delta', reorderPointUnits: 3 },
  ];
  const destinationAvailable = new Map([['p1', 4], ['p2', 5], ['p3', 0], ['p4', 0]]);
  const sourceAvailable = new Map([['p1', 20], ['p2', 20], ['p4', 0]]);

  const result = buildReplenishmentSuggestions({
    products,
    destinationAvailable,
    sourceAvailable,
  });

  assert.equal(result.belowPoint, 2, 'p1 and p4 are below their point');
  assert.deepEqual(
    result.suggestions.map((suggestion) => [
      suggestion.productId,
      suggestion.quantity,
      suggestion.reason,
    ]),
    [['p1', 6, 'BELOW_REORDER_POINT']],
  );
  assert.equal(result.suggestions[0].onHandAtSource, 20);
});

test('a vehicle capacity caps the quantity and says so', () => {
  const result = buildReplenishmentSuggestions({
    products: [{ _id: 'p1', sku: 'A', name: 'Alpha', reorderPointUnits: 10 }],
    destinationAvailable: new Map([['p1', 0]]),
    sourceAvailable: new Map([['p1', 50]]),
    capacityUnits: 4,
  });

  assert.equal(result.suggestions[0].quantity, 4);
  assert.equal(result.suggestions[0].cappedByCapacity, true);
});
