import test from 'node:test';
import assert from 'node:assert/strict';
import { ValidationError } from '../../src/domain/validation.js';
import { EVENT_TYPES, isKnownEventType } from '../../src/events/types.js';
import { buildEnvelope, parseEnvelope } from '../../src/events/envelope.js';
import { shouldApplyStatusChange, isTerminalShipmentStatus } from '../../src/events/ordering.js';
import { backoffMs } from '../../src/outbox/relay.js';

const ORG = '65f1a2b3c4d5e6f708192a3b';
const SHIPMENT = '65f1a2b3c4d5e6f708192a3c';
const AT = '2026-12-06T10:00:00.000Z';

function valid(overrides = {}) {
  return {
    organizationId: ORG,
    shipmentId: SHIPMENT,
    eventType: 'shipment.created',
    sourceType: 'operator',
    mode: 'live',
    occurredAt: AT,
    effectiveAt: AT,
    sequence: 1,
    eventId: '11111111-1111-4111-8111-111111111111',
    idempotencyKey: 'org:operator:1111',
    ...overrides,
  };
}

test('the vocabulary covers every namespaced family from EVENT_PIPELINE §1a', () => {
  for (const prefix of [
    'shipment.',
    'order.',
    'inventory.',
    'batch.',
    'transfer.',
    'return.',
    'replenishment.',
    'production.',
    'capacity.',
  ]) {
    assert.ok(
      EVENT_TYPES.some((type) => type.startsWith(prefix)),
      `missing a ${prefix} event`,
    );
  }

  assert.equal(EVENT_TYPES.length, new Set(EVENT_TYPES).size, 'types must be unique');
  assert.equal(isKnownEventType('shipment.created'), true);
  assert.equal(isKnownEventType('shipment.exploded'), false);
  assert.equal(isKnownEventType(42), false);
});

test('a valid operator shipment event builds with generated ids', () => {
  const event = buildEnvelope({
    organizationId: ORG,
    shipmentId: SHIPMENT,
    eventType: 'shipment.created',
    sourceType: 'operator',
    mode: 'live',
    occurredAt: AT,
    effectiveAt: AT,
    sequence: 1,
  });

  assert.equal(event.eventType, 'shipment.created');
  assert.equal(event.sourceType, 'operator');
  assert.equal(event.mode, 'live');
  assert.match(event.eventId, /^[0-9a-f-]{36}$/);
  assert.equal(event.idempotencyKey, `${ORG}:operator:${event.eventId}`);
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.actorType, 'system');
  assert.deepEqual(event.payload, {});
});

test('an unknown event type is rejected', () => {
  assert.throws(() => parseEnvelope(valid({ eventType: 'shipment.invented' })), ValidationError);
});

test('effectiveAt is required (ADR 0013 clock)', () => {
  assert.throws(() => parseEnvelope(valid({ effectiveAt: undefined })), /effectiveAt is required/);
});

test('mode and sourceType are constrained to the documented enums', () => {
  assert.throws(() => parseEnvelope(valid({ mode: 'sandbox' })), ValidationError);
  assert.throws(() => parseEnvelope(valid({ sourceType: 'pigeon' })), ValidationError);
});

test('coordinates are stored as [longitude, latitude] and out-of-range values rejected', () => {
  const withLocation = parseEnvelope(
    valid({ location: { type: 'Point', coordinates: [88.36, 22.57] } }),
  );
  assert.deepEqual(withLocation.location.coordinates, [88.36, 22.57]);

  assert.throws(
    () => parseEnvelope(valid({ location: { type: 'Point', coordinates: [200, 22] } })),
    /longitude/,
  );
  assert.throws(
    () => parseEnvelope(valid({ location: { type: 'Point', coordinates: [88, 120] } })),
    /latitude/,
  );
  assert.throws(
    () => parseEnvelope(valid({ location: { type: 'LineString', coordinates: [] } })),
    ValidationError,
  );
});

test('sequence and schemaVersion are validated', () => {
  assert.throws(() => parseEnvelope(valid({ sequence: -1 })), /non-negative integer/);
  assert.throws(() => parseEnvelope(valid({ sequence: 'one' })), /non-negative integer/);
  assert.throws(() => parseEnvelope(valid({ schemaVersion: 0 })), /positive integer/);
});

test('an unknown organization id is rejected', () => {
  assert.throws(() => parseEnvelope(valid({ organizationId: 'nope' })), /organizationId/);
});

test('stale ordering never regresses a delivered shipment', () => {
  const result = shouldApplyStatusChange({
    currentStatus: 'delivered',
    incomingStatus: 'in_transit',
    incomingOccurredAt: AT,
  });

  assert.equal(result.apply, false);
  assert.equal(result.reason, 'terminal_state');
  assert.equal(isTerminalShipmentStatus('delivered'), true);
  assert.equal(isTerminalShipmentStatus('cancelled'), true);
  assert.equal(isTerminalShipmentStatus('in_transit'), false);
});

test('an event older than the last applied occurrence is skipped as stale', () => {
  const result = shouldApplyStatusChange({
    currentStatus: 'in_transit',
    incomingStatus: 'delayed',
    incomingOccurredAt: '2026-12-06T09:00:00.000Z',
    lastAppliedOccurredAt: '2026-12-06T10:00:00.000Z',
  });

  assert.equal(result.apply, false);
  assert.equal(result.reason, 'stale_event');
});

test('a newer event is applied', () => {
  const result = shouldApplyStatusChange({
    currentStatus: 'in_transit',
    incomingStatus: 'delayed',
    incomingOccurredAt: '2026-12-06T11:00:00.000Z',
    lastAppliedOccurredAt: '2026-12-06T10:00:00.000Z',
  });

  assert.equal(result.apply, true);
});

test('an invalid incoming status is a validation error, not a silent skip', () => {
  assert.throws(
    () =>
      shouldApplyStatusChange({
        currentStatus: 'in_transit',
        incomingStatus: 'teleported',
        incomingOccurredAt: AT,
      }),
    ValidationError,
  );
});

test('backoff grows exponentially and is capped with jitter inside bounds', () => {
  const low = () => 0;
  const high = () => 0.999999;

  assert.ok(backoffMs(1, low) >= 500);
  assert.ok(backoffMs(1, high) <= 1000);
  assert.ok(backoffMs(20, high) <= 60_000, 'must never exceed the cap');
  assert.ok(backoffMs(2, low) >= backoffMs(1, low), 'must grow with attempts');
});
