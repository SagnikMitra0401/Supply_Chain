import test from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '../../src/domain/validation.js';
import { HUB_TIERS, hubTier, validateHubInput } from '../../src/domain/hubs.js';
import { validateZoneInput } from '../../src/domain/hubZones.js';
import { DEFAULT_SHIPMENT_KIND, shipmentKind } from '../../src/domain/shipments.js';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };

test('a hub defaults to the local tier when none is given', () => {
  const hub = validateHubInput({ name: 'Kolkata DC', location: KOLKATA });

  assert.equal(hub.tier, 'local');
  assert.equal(hub.region, null);
  for (const tier of HUB_TIERS) {
    assert.equal(validateHubInput({ name: 'H', location: KOLKATA, tier }).tier, tier);
  }
});

test('an unknown hub tier is rejected, not silently accepted', () => {
  assert.throws(
    () => validateHubInput({ name: 'H', location: KOLKATA, tier: 'regional' }),
    ValidationError,
  );
});

test('a hub created before tiers existed reads as local', () => {
  assert.equal(hubTier({ tier: 'major' }), 'major');
  assert.equal(hubTier({}), 'local');
  assert.equal(hubTier({ tier: 'nonsense' }), 'local');
  assert.equal(hubTier(null), 'local');
});

test('a hub zone requires a name and a positive integer capacity', () => {
  const zone = validateZoneInput({ name: 'Cold', capacityUnits: 120 });

  assert.equal(zone.name, 'cold');
  assert.equal(zone.capacityUnits, 120);
  assert.throws(() => validateZoneInput({ name: 'cold', capacityUnits: 0 }), /positive integer/);
  assert.throws(() => validateZoneInput({ name: 'cold', capacityUnits: -5 }), /positive integer/);
  assert.throws(() => validateZoneInput({ name: 'cold', capacityUnits: 1.5 }), /positive integer/);
  assert.throws(() => validateZoneInput({ name: '', capacityUnits: 10 }), ValidationError);
});

test('a shipment without a kind reads as a delivery leg', () => {
  assert.equal(DEFAULT_SHIPMENT_KIND, 'delivery');
  assert.equal(shipmentKind({}), 'delivery');
  assert.equal(shipmentKind({ kind: 'transfer' }), 'transfer');
  assert.equal(shipmentKind({ kind: 'return' }), 'return');
  assert.equal(shipmentKind({ kind: 'bogus' }), 'delivery');
  assert.equal(shipmentKind(null), 'delivery');
});
