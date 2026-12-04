import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePoint } from '../../src/domain/geo.js';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };

test('accepts a longitude/latitude GeoJSON point unchanged', () => {
  assert.deepEqual(parsePoint(KOLKATA, 'origin.point'), KOLKATA);
});

test('accepts boundary coordinates', () => {
  assert.deepEqual(
    parsePoint({ type: 'Point', coordinates: [-180, -90] }, 'p').coordinates,
    [-180, -90],
  );
  assert.deepEqual(
    parsePoint({ type: 'Point', coordinates: [180, 90] }, 'p').coordinates,
    [180, 90],
  );
});

test('rejects values that are not GeoJSON points', () => {
  const invalid = [null, undefined, 'Point', 42, [], {}, { type: 'Polygon', coordinates: [0, 0] }];

  for (const value of invalid) {
    assert.throws(() => parsePoint(value, 'origin.point'), /GeoJSON Point/);
  }
});

test('rejects a coordinate pair with the wrong arity or types', () => {
  assert.throws(() => parsePoint({ type: 'Point', coordinates: [1] }, 'p'), /exactly two/);
  assert.throws(() => parsePoint({ type: 'Point', coordinates: [1, 2, 3] }, 'p'), /exactly two/);
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: ['88.36', 22.57] }, 'p'),
    /longitude must be a number/,
  );
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: [88.36, '22.57'] }, 'p'),
    /latitude must be a number/,
  );
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: [Number.NaN, 22.57] }, 'p'),
    /longitude must be a number/,
  );
});

test('rejects out-of-range longitude and latitude', () => {
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: [180.1, 0] }, 'p'),
    /longitude must be between/,
  );
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: [-180.1, 0] }, 'p'),
    /longitude must be between/,
  );
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: [0, 90.1] }, 'p'),
    /latitude must be between/,
  );
  assert.throws(
    () => parsePoint({ type: 'Point', coordinates: [0, -90.1] }, 'p'),
    /latitude must be between/,
  );
});

test('reports a client-safe 400 validation error', () => {
  assert.throws(
    () => parsePoint(null, 'origin.point'),
    (error) => error.status === 400 && error.code === 'INVALID_INPUT' && error.expose === true,
  );
});
