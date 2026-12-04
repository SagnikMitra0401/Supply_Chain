import test from 'node:test';
import assert from 'node:assert/strict';
import { validateShipmentInput } from '../../src/domain/shipments.js';

const VALID = {
  reference: ' ab-12 ',
  mode: 'live',
  origin: {
    point: { type: 'Point', coordinates: [88.3639, 22.5726] },
    label: 'Kolkata DC',
  },
  destination: {
    point: { type: 'Point', coordinates: [72.8777, 19.076] },
  },
  expectedDeliveryAt: '2026-12-20T10:00:00.000Z',
};

test('validates and normalizes a complete shipment payload', () => {
  const parsed = validateShipmentInput(VALID);

  assert.equal(parsed.reference, 'ab-12');
  assert.equal(parsed.referenceNormalized, 'AB-12');
  assert.equal(parsed.mode, 'live');
  assert.deepEqual(parsed.origin, VALID.origin);
  assert.equal(parsed.destination.label, null);
  assert.equal(parsed.carrierId, null);
  assert.equal(parsed.expectedDeliveryAt.toISOString(), '2026-12-20T10:00:00.000Z');
});

test('accepts a simulation shipment and a carrier identifier', () => {
  const parsed = validateShipmentInput({
    ...VALID,
    mode: 'simulation',
    carrierId: '507f1f77bcf86cd799439011',
  });

  assert.equal(parsed.mode, 'simulation');
  assert.equal(String(parsed.carrierId), '507f1f77bcf86cd799439011');
});

test('rejects an unsupported mode', () => {
  assert.throws(() => validateShipmentInput({ ...VALID, mode: 'sandbox' }), /mode must be one of/);
  assert.throws(() => validateShipmentInput({ ...VALID, mode: undefined }), /mode must be one of/);
});

test('requires both places with a point', () => {
  const withoutOrigin = { ...VALID };
  delete withoutOrigin.origin;
  assert.throws(() => validateShipmentInput(withoutOrigin), /origin is required/);
  assert.throws(
    () => validateShipmentInput({ ...VALID, origin: { label: 'Nowhere' } }),
    /origin.point/,
  );
  assert.throws(
    () =>
      validateShipmentInput({
        ...VALID,
        destination: { point: { type: 'Point', coordinates: [0, 0] }, label: 7 },
      }),
    /destination.label must be a string/,
  );
});

test('rejects invalid optional fields instead of ignoring them', () => {
  assert.throws(
    () => validateShipmentInput({ ...VALID, carrierId: 'not-an-id' }),
    /carrierId must be a valid identifier/,
  );
  assert.throws(
    () => validateShipmentInput({ ...VALID, expectedDeliveryAt: '2026-13-40' }),
    /expectedDeliveryAt must be a valid date/,
  );
  assert.throws(
    () => validateShipmentInput({ ...VALID, expectedDeliveryAt: 20261220 }),
    /expectedDeliveryAt must be an ISO 8601 string/,
  );
});

test('rejects a payload that is not an object or has no reference', () => {
  assert.throws(() => validateShipmentInput([]), /Shipment payload must be an object/);
  assert.throws(() => validateShipmentInput(), /reference is required/);
});
