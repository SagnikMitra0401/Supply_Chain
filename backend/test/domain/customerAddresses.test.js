import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ADDRESSES, validateAddressInput } from '../../src/domain/customerAddresses.js';

const POINT = { type: 'Point', coordinates: [87.31, 23.52] };

test('a delivery address needs a name and a real point', () => {
  const fields = validateAddressInput({
    label: '  Gate 2  ',
    point: POINT,
    contactName: ' Site manager ',
  });

  assert.deepEqual(fields, {
    label: 'Gate 2',
    point: POINT,
    contactName: 'Site manager',
    contactPhone: null,
  });
});

test('a label is required and the point is validated', () => {
  assert.throws(() => validateAddressInput({ point: POINT }), /label must be a string/);
  assert.throws(() => validateAddressInput({ label: '   ', point: POINT }), /label is required/);
  assert.throws(
    () => validateAddressInput({ label: 'Site', point: { type: 'Point', coordinates: [200, 0] } }),
    /longitude must be between -180 and 180/,
  );
  assert.throws(
    () => validateAddressInput({ label: 'Site', point: { type: 'Polygon' } }),
    /must be a GeoJSON Point/,
  );
});

test('an account keeps a bounded number of sites', () => {
  assert.equal(MAX_ADDRESSES > 0, true);
  assert.equal(Number.isInteger(MAX_ADDRESSES), true);
});
