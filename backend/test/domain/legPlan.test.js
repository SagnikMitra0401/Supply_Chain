import test from 'node:test';
import assert from 'node:assert/strict';
import { planOrderLegs } from '../../src/domain/legPlan.js';

const point = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });

const PUNE = {
  _id: 'hub-pune',
  name: 'Pune Major',
  networkRole: 'major',
  networkZoneId: 'zone-west',
  location: point(73.8567, 18.5204),
};
const NASHIK = {
  _id: 'hub-nashik',
  name: 'Nashik Minor',
  networkRole: 'minor',
  networkZoneId: 'zone-west',
  coverageRadiusKm: 80,
  location: point(73.7898, 19.9975),
};
const KOLKATA = {
  _id: 'hub-kolkata',
  name: 'Kolkata Major',
  networkRole: 'major',
  networkZoneId: 'zone-east',
  location: point(88.3639, 22.5726),
};
const GOA = {
  _id: 'hub-goa',
  name: 'Goa Satellite',
  networkRole: 'satellite',
  parentHubId: 'hub-pune',
  coverageRadiusKm: 30,
  location: point(73.8278, 15.4909),
};

const HUBS = [PUNE, NASHIK, KOLKATA, GOA];
const NASHIK_CUSTOMER = { point: point(73.79, 19.99) };
const KOLKATA_CUSTOMER = { point: point(88.36, 22.57) };

const storage = (entries) => new Map(entries);

const allocation = (overrides = {}) => ({
  _id: 'alloc-1',
  orderLineId: 'line-1',
  hubId: 'hub-pune',
  zoneId: 'store-west',
  productId: 'product-1',
  quantity: 4,
  ...overrides,
});

test('stock at the zone major hands off to the minor that covers the destination', () => {
  const plan = planOrderLegs({
    destination: NASHIK_CUSTOMER,
    allocations: [allocation()],
    hubs: HUBS,
    storageZoneByHub: storage([
      ['hub-pune', 'store-west'],
      ['hub-nashik', 'store-nashik'],
      ['hub-kolkata', 'store-east'],
    ]),
  });

  assert.equal(plan.ok, true);
  assert.equal(plan.destinationZoneId, 'zone-west');
  assert.deepEqual(
    plan.plans.map((hop) => [hop.kind, hop.fromHubId, hop.toHubId]),
    [
      ['transfer', 'hub-pune', 'hub-nashik'],
      ['delivery', 'hub-nashik', null],
    ],
  );
  assert.equal(plan.plans[0].toStorageAreaId, 'store-nashik');
  assert.equal(plan.plans[1].fromStorageAreaId, 'store-nashik');
  assert.deepEqual(
    plan.plans.map((hop) => hop.sequence),
    [1, 2],
  );
  assert.ok(plan.plans.every((hop) => hop.quantity === 4 && hop.productId === 'product-1'));
});

test('a minor without a storage area is skipped and the major delivers', () => {
  const plan = planOrderLegs({
    destination: NASHIK_CUSTOMER,
    allocations: [allocation()],
    hubs: HUBS,
    storageZoneByHub: storage([
      ['hub-pune', 'store-west'],
      ['hub-kolkata', 'store-east'],
    ]),
  });

  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.plans.map((hop) => [hop.kind, hop.fromHubId, hop.toHubId]),
    [['delivery', 'hub-pune', null]],
  );
});

test('cross-zone demand is a major to major linehaul before the local delivery', () => {
  const plan = planOrderLegs({
    destination: KOLKATA_CUSTOMER,
    allocations: [allocation()],
    hubs: HUBS,
    storageZoneByHub: storage([
      ['hub-pune', 'store-west'],
      ['hub-nashik', 'store-nashik'],
      ['hub-kolkata', 'store-east'],
    ]),
  });

  assert.equal(plan.ok, true);
  assert.equal(plan.destinationZoneId, 'zone-east');
  assert.deepEqual(
    plan.plans.map((hop) => [hop.kind, hop.fromHubId, hop.toHubId]),
    [
      ['transfer', 'hub-pune', 'hub-kolkata'],
      ['delivery', 'hub-kolkata', null],
    ],
  );
});

test('a satellite consolidates at its parent major before any linehaul', () => {
  const plan = planOrderLegs({
    destination: KOLKATA_CUSTOMER,
    allocations: [allocation({ hubId: 'hub-goa' })],
    hubs: HUBS,
    storageZoneByHub: storage([
      ['hub-pune', 'store-west'],
      ['hub-nashik', 'store-nashik'],
      ['hub-kolkata', 'store-east'],
    ]),
  });

  assert.equal(plan.ok, true);
  assert.deepEqual(
    plan.plans.map((hop) => [hop.kind, hop.fromHubId, hop.toHubId]),
    [
      ['transfer', 'hub-goa', 'hub-pune'],
      ['transfer', 'hub-pune', 'hub-kolkata'],
      ['delivery', 'hub-kolkata', null],
    ],
  );
  assert.deepEqual(
    plan.plans.map((hop) => hop.hopCount),
    [3, 3, 3],
  );
});

test('an unconfigured hub keeps the legacy single delivery leg', () => {
  // Predates the hierarchy: no role, no zone and no coverage radius, which the
  // allocation rules treat as eligible everywhere.
  const legacy = {
    _id: 'hub-legacy',
    name: 'Legacy Local',
    tier: 'local',
    location: point(73.8567, 18.5204),
  };
  const plan = planOrderLegs({
    destination: KOLKATA_CUSTOMER,
    allocations: [allocation({ hubId: 'hub-legacy' })],
    hubs: [legacy],
    storageZoneByHub: storage([['hub-legacy', 'store-legacy']]),
  });

  assert.equal(plan.ok, true);
  assert.equal(plan.destinationZoneId, null);
  assert.deepEqual(
    plan.plans.map((hop) => [hop.kind, hop.fromHubId]),
    [['delivery', 'hub-legacy']],
  );
});

test('an uncovered minor with no reachable major refuses the route', () => {
  const plan = planOrderLegs({
    destination: KOLKATA_CUSTOMER,
    allocations: [allocation({ hubId: 'hub-nashik' })],
    hubs: HUBS,
    // No storage at either major, so no hand-off hub can receive the stock.
    storageZoneByHub: storage([['hub-nashik', 'store-nashik']]),
  });

  assert.equal(plan.ok, false);
  assert.equal(plan.reason, 'ROUTE_UNAVAILABLE');
});

test('the plan refuses a hub without a location', () => {
  const plan = planOrderLegs({
    destination: NASHIK_CUSTOMER,
    allocations: [allocation({ hubId: 'hub-pune' })],
    hubs: [{ ...PUNE, location: null }],
    storageZoneByHub: storage([['hub-pune', 'store-west']]),
  });

  assert.equal(plan.ok, false);
  assert.equal(plan.reason, 'HUB_LOCATION_MISSING');
});
