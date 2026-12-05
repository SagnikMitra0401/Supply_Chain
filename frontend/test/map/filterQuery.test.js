import { describe, expect, test } from 'vitest';
import {
  DEFAULT_MODE,
  EMPTY_FILTERS,
  FRESHNESS_OPTIONS,
  TIME_WINDOWS,
  activeFilterCount,
  addViewport,
  bboxFromBounds,
  buildShipmentQuery,
  matchesShipmentFilters,
  normalizeReference,
} from '../../src/map/filterQuery.js';

const NOW = new Date('2026-12-04T12:00:00.000Z').getTime();

test('defaults to live so simulation is excluded until selected', () => {
  expect(DEFAULT_MODE).toBe('live');
  expect(EMPTY_FILTERS.mode).toBe('live');

  const params = new URLSearchParams(buildShipmentQuery(EMPTY_FILTERS, NOW));
  expect(params.get('mode')).toBe('live');
  expect(params.has('status')).toBe(false);
  expect(params.has('updatedAfter')).toBe(false);
});

test('allows the operator to widen the mode explicitly', () => {
  const simulation = new URLSearchParams(
    buildShipmentQuery({ ...EMPTY_FILTERS, mode: 'simulation' }, NOW),
  );
  expect(simulation.get('mode')).toBe('simulation');

  const all = new URLSearchParams(buildShipmentQuery({ ...EMPTY_FILTERS, mode: '' }, NOW));
  expect(all.has('mode')).toBe(false);
});

test('encodes status, carrier, mode and reference search', () => {
  const query = buildShipmentQuery(
    {
      ...EMPTY_FILTERS,
      status: 'in_transit',
      carrierId: '507f1f77bcf86cd799439011',
      mode: 'live',
      search: ' ab-1 ',
    },
    NOW,
  );
  const params = new URLSearchParams(query);

  expect(params.get('status')).toBe('in_transit');
  expect(params.get('carrierId')).toBe('507f1f77bcf86cd799439011');
  expect(params.get('mode')).toBe('live');
  expect(params.get('search')).toBe('ab-1');
  expect(params.has('updatedAfter')).toBe(false);
});

test('translates time windows into an updatedAfter bound', () => {
  const windows = [
    ['hour', 60 * 60 * 1000],
    ['day', 24 * 60 * 60 * 1000],
    ['week', 7 * 24 * 60 * 60 * 1000],
  ];

  for (const [window, span] of windows) {
    const params = new URLSearchParams(buildShipmentQuery({ ...EMPTY_FILTERS, window }, NOW));
    expect(params.get('updatedAfter')).toBe(new Date(NOW - span).toISOString());
  }

  expect(TIME_WINDOWS.map((option) => option.value)).toEqual(['all', 'hour', 'day', 'week']);
});

test('adds a formatted viewport box without dropping filters', () => {
  const query = addViewport('status=delayed', [88.36391, 22.57261, 88.37, 22.58]);
  const params = new URLSearchParams(query);

  expect(params.get('status')).toBe('delayed');
  expect(params.get('bbox')).toBe('88.36391,22.57261,88.37000,22.58000');
  expect(addViewport('status=delayed', null)).toBe('status=delayed');
});

test('counts only filters that differ from the live default', () => {
  expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  expect(activeFilterCount({ ...EMPTY_FILTERS, search: '   ' })).toBe(0);
  expect(activeFilterCount({ ...EMPTY_FILTERS, status: 'delayed', window: 'day' })).toBe(2);
  expect(activeFilterCount({ ...EMPTY_FILTERS, mode: 'simulation' })).toBe(1);
  expect(activeFilterCount({ ...EMPTY_FILTERS, mode: '' })).toBe(1);
  expect(activeFilterCount({ ...EMPTY_FILTERS, freshness: 'stale' })).toBe(1);
});

describe('freshness filter (FR-MAP-05 / gap 34)', () => {
  const observed = (minutes) => new Date(NOW - minutes * 60000).toISOString();

  test('sends the freshness parameter only when selected', () => {
    expect(new URLSearchParams(buildShipmentQuery(EMPTY_FILTERS, NOW)).has('freshness')).toBe(
      false,
    );
    expect(
      new URLSearchParams(buildShipmentQuery({ ...EMPTY_FILTERS, freshness: 'aging' }, NOW)).get(
        'freshness',
      ),
    ).toBe('aging');
  });

  test('lists the four documented buckets plus the default', () => {
    expect(FRESHNESS_OPTIONS.map((option) => option.value)).toEqual([
      '',
      'fresh',
      'aging',
      'stale',
      'unknown',
    ]);
  });

  test('matches the same buckets the list and markers use', () => {
    const live = { ...EMPTY_FILTERS };
    const shipment = (observedAt) => ({
      id: 'shp-f',
      reference: 'F-1',
      status: 'in_transit',
      mode: 'live',
      carrierId: null,
      updatedAt: new Date(NOW).toISOString(),
      currentLocation: { point: [88.36, 22.57], type: 'gps', observedAt },
    });

    const fresh = shipment(observed(5));
    const aging = shipment(observed(60));
    const stale = shipment(observed(180));

    const match = (freshness, row) => matchesShipmentFilters({ ...live, freshness }, row, NOW);

    expect(match('', fresh)).toBe(true);
    expect(match('fresh', fresh)).toBe(true);
    expect(match('aging', fresh)).toBe(false);
    expect(match('aging', aging)).toBe(true);
    expect(match('stale', stale)).toBe(true);
    expect(match('fresh', stale)).toBe(false);
    expect(match('unknown', shipment(null))).toBe(true);
    expect(match('unknown', shipment(undefined))).toBe(true);
    expect(match('unknown', { ...fresh, currentLocation: undefined })).toBe(true);
  });
});

test('normalizes references the way the server indexes them', () => {
  expect(normalizeReference('  ab-1  ')).toBe('AB-1');
  expect(normalizeReference('ab  12')).toBe('AB 12');
  expect(normalizeReference(null)).toBe('');
});

test('reads a bbox from Leaflet-like bounds', () => {
  const bounds = {
    getWest: () => 88.363912,
    getSouth: () => 22.572611,
    getEast: () => 88.37,
    getNorth: () => 22.58,
  };

  expect(bboxFromBounds(bounds)).toEqual([88.36391, 22.57261, 88.37, 22.58]);
});

describe('optimistic insert must satisfy the active filters', () => {
  const created = {
    id: 'shp-new',
    reference: 'NEW-1',
    mode: 'simulation',
    status: 'created',
    carrierId: null,
    updatedAt: new Date(NOW).toISOString(),
  };

  test('excludes a simulation shipment from the live default', () => {
    expect(matchesShipmentFilters(EMPTY_FILTERS, created, NOW)).toBe(false);
  });

  test('includes it once simulation or all modes is selected', () => {
    expect(matchesShipmentFilters({ ...EMPTY_FILTERS, mode: 'simulation' }, created, NOW)).toBe(
      true,
    );
    expect(matchesShipmentFilters({ ...EMPTY_FILTERS, mode: '' }, created, NOW)).toBe(true);
  });

  test('includes an equivalent live shipment', () => {
    expect(matchesShipmentFilters(EMPTY_FILTERS, { ...created, mode: 'live' }, NOW)).toBe(true);
  });

  test('rejects status, carrier and search mismatches', () => {
    const live = { ...created, mode: 'live' };

    expect(matchesShipmentFilters({ ...EMPTY_FILTERS, status: 'delayed' }, live, NOW)).toBe(false);
    expect(
      matchesShipmentFilters(
        { ...EMPTY_FILTERS, carrierId: '507f1f77bcf86cd799439011' },
        live,
        NOW,
      ),
    ).toBe(false);
    expect(matchesShipmentFilters({ ...EMPTY_FILTERS, search: 'other' }, live, NOW)).toBe(false);
    expect(matchesShipmentFilters({ ...EMPTY_FILTERS, search: ' new ' }, live, NOW)).toBe(true);
  });

  test('applies the time window against updatedAt', () => {
    const live = { ...created, mode: 'live' };

    expect(matchesShipmentFilters({ ...EMPTY_FILTERS, window: 'hour' }, live, NOW)).toBe(true);
    expect(
      matchesShipmentFilters(
        { ...EMPTY_FILTERS, window: 'hour' },
        { ...live, updatedAt: new Date(NOW - 2 * 60 * 60 * 1000).toISOString() },
        NOW,
      ),
    ).toBe(false);
    expect(
      matchesShipmentFilters(
        { ...EMPTY_FILTERS, window: 'hour' },
        { ...live, updatedAt: null },
        NOW,
      ),
    ).toBe(false);
  });
});
