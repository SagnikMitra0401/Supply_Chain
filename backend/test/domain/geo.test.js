import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePoint, parsePolygon, pointInRing, polygonsIntersect } from '../../src/domain/geo.js';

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

// N7a: a zone boundary is one closed ring in longitude/latitude order.

const SQUARE = {
  type: 'Polygon',
  coordinates: [
    [
      [73, 19],
      [74, 19],
      [74, 21],
      [73, 21],
      [73, 19],
    ],
  ],
};

test('accepts a closed ring with four or more positions', () => {
  assert.deepEqual(parsePolygon(SQUARE, 'boundary'), SQUARE);
  assert.deepEqual(
    parsePolygon(
      {
        type: 'Polygon',
        coordinates: [
          [
            [-180, -90],
            [180, -90],
            [180, 90],
            [-180, 90],
            [-180, -90],
          ],
        ],
      },
      'b',
    ).coordinates[0].length,
    5,
  );
});

test('rejects a boundary that is not one closed ring', () => {
  assert.throws(() => parsePolygon(null, 'b'), /GeoJSON Polygon/);
  assert.throws(() => parsePolygon({ type: 'Point', coordinates: [0, 0] }, 'b'), /Polygon/);
  assert.throws(
    () => parsePolygon({ type: 'Polygon', coordinates: [] }, 'b'),
    /exactly one ring/,
  );
  assert.throws(
    () =>
      parsePolygon(
        { type: 'Polygon', coordinates: [SQUARE.coordinates[0], SQUARE.coordinates[0]] },
        'b',
      ),
    /exactly one ring/,
  );
  assert.throws(
    () => parsePolygon({ type: 'Polygon', coordinates: [[[73, 19], [74, 19], [73, 19]]] }, 'b'),
    /at least four positions/,
  );
  assert.throws(
    () =>
      parsePolygon(
        { type: 'Polygon', coordinates: [[[73, 19], [74, 19], [74, 21], [73, 21]]] },
        'b',
      ),
    /closed ring/,
  );
});

test('rejects a ring that crosses itself or holds a bad position', () => {
  const crossed = {
    type: 'Polygon',
    coordinates: [
      [
        [73, 19],
        [74, 21],
        [74, 19],
        [73, 21],
        [73, 19],
      ],
    ],
  };
  assert.throws(() => parsePolygon(crossed, 'b'), /cross itself/);

  assert.throws(
    () => parsePolygon({ type: 'Polygon', coordinates: [[[181, 0], [0, 0], [0, 1], [181, 0]]] }, 'b'),
    /longitude must be between/,
  );
  assert.throws(
    () =>
      parsePolygon(
        { type: 'Polygon', coordinates: [[[0, 0], [1, 0, 2], [1, 1], [0, 0]]] },
        'b',
      ),
    /exactly two coordinates/,
  );
});

test('point in ring counts the boundary as inside', () => {
  const ring = SQUARE.coordinates[0];
  assert.equal(pointInRing({ type: 'Point', coordinates: [73.5, 20] }, ring), true);
  assert.equal(pointInRing({ type: 'Point', coordinates: [75, 20] }, ring), false);
  assert.equal(pointInRing({ type: 'Point', coordinates: [73, 20] }, ring), true);
  assert.equal(pointInRing({ type: 'Point', coordinates: [74, 21] }, ring), true);
  assert.equal(pointInRing({ type: 'Point', coordinates: [73, 19] }, null), false);
});

test('two boundaries overlap, touch or stay apart', () => {
  const overlapping = {
    type: 'Polygon',
    coordinates: [
      [
        [73.5, 19.5],
        [74.5, 19.5],
        [74.5, 20.5],
        [73.5, 20.5],
        [73.5, 19.5],
      ],
    ],
  };
  const touching = {
    type: 'Polygon',
    coordinates: [
      [
        [74, 19],
        [75, 19],
        [75, 21],
        [74, 21],
        [74, 19],
      ],
    ],
  };
  const apart = {
    type: 'Polygon',
    coordinates: [
      [
        [80, 19],
        [81, 19],
        [81, 20],
        [80, 20],
        [80, 19],
      ],
    ],
  };
  const inside = {
    type: 'Polygon',
    coordinates: [
      [
        [73.4, 19.4],
        [73.6, 19.4],
        [73.6, 19.6],
        [73.4, 19.6],
        [73.4, 19.4],
      ],
    ],
  };

  assert.equal(polygonsIntersect(SQUARE, overlapping), true);
  assert.equal(polygonsIntersect(SQUARE, touching), true, 'a shared edge is still ambiguous');
  assert.equal(polygonsIntersect(SQUARE, inside), true);
  assert.equal(polygonsIntersect(SQUARE, apart), false);
  assert.equal(polygonsIntersect(SQUARE, null), false);
});
