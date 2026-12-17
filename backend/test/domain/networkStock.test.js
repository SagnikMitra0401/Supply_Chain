import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetworkStockOverview, isLowStock } from '../../src/domain/networkStock.js';

const HUBS = [
  { _id: 'hub-major', name: 'Pune Major', networkRole: 'major', networkZoneId: 'zone-west' },
  { _id: 'hub-minor', name: 'Nashik Minor', networkRole: 'minor', networkZoneId: 'zone-west' },
  { _id: 'hub-sat', name: 'Goa Satellite', networkRole: 'satellite', parentHubId: 'hub-major' },
  { _id: 'hub-loose', name: 'Legacy Depot', tier: 'local' },
];
const ZONES = [
  { _id: 'zone-west', name: 'West' },
  { _id: 'zone-east', name: 'East' },
];
const PRODUCTS = [
  { _id: 'p1', sku: 'P1', name: 'Valve', unit: 'each', reorderPointUnits: 10 },
  { _id: 'p2', sku: 'P2', name: 'Gasket', unit: 'each', reorderPointUnits: null },
  { _id: 'p3', sku: 'P3', name: 'Bolt', unit: 'each', reorderPointUnits: 5 },
];
const LEVELS = [
  { hubId: 'hub-minor', productId: 'p1', onHand: 4, reserved: 0, allocated: 0, available: 4 },
  { hubId: 'hub-major', productId: 'p1', onHand: 30, reserved: 0, allocated: 0, available: 30 },
  { hubId: 'hub-major', productId: 'p2', onHand: 5, reserved: 0, allocated: 0, available: 5 },
  // A product the satellite once held: the level exists with zero on hand.
  { hubId: 'hub-sat', productId: 'p2', onHand: 0, reserved: 0, allocated: 0, available: 0 },
];
const TRANSFERS = [
  { toHubId: 'hub-minor', productId: 'p1', quantity: 6 },
  { toHubId: 'hub-sat', productId: 'p2', quantity: 3 },
  { toHubId: 'hub-sat', productId: 'p3', quantity: 2 },
];

const overview = buildNetworkStockOverview({
  hubs: HUBS,
  zones: ZONES,
  products: PRODUCTS,
  levels: LEVELS,
  transfers: TRANSFERS,
  asOf: new Date('2026-12-16T10:00:00.000Z'),
});

const zone = (id) => overview.zones.find((entry) => entry.id === id);
const product = (id) => overview.products.find((entry) => entry.id === id);
const hub = (id) => {
  const found = [...overview.zones.flatMap((entry) => entry.hubs), ...overview.unassigned].find(
    (entry) => entry.id === id,
  );
  assert.ok(found, `hub ${id} must be in the overview`);
  return found;
};
const cell = (productId, hubId) =>
  product(productId).hubs.find((entry) => entry.hubId === hubId);

test('low stock needs a held product and a reorder point', () => {
  assert.equal(isLowStock({ available: 4, reorderPointUnits: 10, stocked: true }), true);
  assert.equal(isLowStock({ available: 10, reorderPointUnits: 10, stocked: true }), false);
  assert.equal(isLowStock({ available: 4, reorderPointUnits: null, stocked: true }), false);
  assert.equal(isLowStock({ available: 0, reorderPointUnits: 10, stocked: false }), false);
});

test('zones group hubs in role order and a satellite belongs to its parent major zone', () => {
  assert.deepEqual(
    zone('zone-west').hubs.map((entry) => entry.name),
    ['Pune Major', 'Nashik Minor', 'Goa Satellite'],
  );
  assert.equal(zone('zone-west').totals.onHand, 39);
  assert.equal(zone('zone-west').totals.available, 39);
  assert.equal(zone('zone-west').totals.lowStockCount, 1);
  assert.equal(zone('zone-west').totals.inTransitUnits, 11);
  assert.equal(hub('hub-sat').zoneName, 'West');
  assert.equal(hub('hub-sat').role, 'satellite');
});

test('a zone with no hubs and an unassigned legacy hub are both returned', () => {
  assert.deepEqual(zone('zone-east').hubs, []);
  assert.deepEqual(overview.unassigned.map((entry) => entry.id), ['hub-loose']);
  assert.equal(hub('hub-loose').zoneName, null);
  assert.equal(hub('hub-loose').role, 'minor');
});

test('hub totals, low lines and in-transit units come from the folded levels and open transfers', () => {
  assert.equal(hub('hub-minor').onHand, 4);
  assert.equal(hub('hub-minor').available, 4);
  assert.equal(hub('hub-minor').lowStockCount, 1);
  assert.equal(hub('hub-minor').stockLines, 1);
  assert.equal(hub('hub-minor').inTransitUnits, 6);
  assert.equal(hub('hub-major').onHand, 35);
  assert.equal(hub('hub-major').lowStockCount, 0);
  assert.equal(hub('hub-major').stockLines, 2);
  assert.equal(hub('hub-major').inTransitUnits, 0);
});

test('each product lists only the hubs that hold it or have stock inbound', () => {
  assert.equal(cell('p1', 'hub-minor').low, true);
  assert.equal(cell('p1', 'hub-minor').available, 4);
  assert.equal(cell('p1', 'hub-minor').inTransitUnits, 6);
  assert.equal(cell('p1', 'hub-major').low, false);
  assert.equal(cell('p1', 'hub-major').available, 30);
  assert.equal(cell('p1', 'hub-sat'), undefined);
  assert.equal(product('p1').totalOnHand, 34);

  // Zero on hand at the satellite is still a held product, not a low one without a point.
  assert.equal(cell('p2', 'hub-sat').stocked, true);
  assert.equal(cell('p2', 'hub-sat').low, false);
  assert.equal(cell('p2', 'hub-sat').inTransitUnits, 3);
  assert.equal(cell('p2', 'hub-major').reorderPointUnits, null);

  // A transfer toward a hub that never stocked the product creates an inbound cell only.
  assert.equal(cell('p3', 'hub-sat').stocked, false);
  assert.equal(cell('p3', 'hub-sat').low, false);
  assert.equal(cell('p3', 'hub-sat').available, 0);
  assert.equal(cell('p3', 'hub-sat').inTransitUnits, 2);
});

test('totals count one low line, not one low hub', () => {
  assert.deepEqual(overview.totals, {
    hubs: 4,
    zones: 2,
    products: 3,
    onHand: 39,
    available: 39,
    lowStock: 1,
    inTransitUnits: 11,
  });
  assert.equal(overview.asOf.toISOString(), '2026-12-16T10:00:00.000Z');
});
