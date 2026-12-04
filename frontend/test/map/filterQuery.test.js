import { expect, test } from 'vitest';
import {
  EMPTY_FILTERS,
  TIME_WINDOWS,
  activeFilterCount,
  addViewport,
  bboxFromBounds,
  buildShipmentQuery,
} from '../../src/map/filterQuery.js';

const NOW = new Date('2026-12-04T12:00:00.000Z').getTime();

test('builds an empty query without filters', () => {
  expect(buildShipmentQuery(EMPTY_FILTERS, NOW)).toBe('');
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

test('counts only active filters', () => {
  expect(activeFilterCount(EMPTY_FILTERS)).toBe(0);
  expect(activeFilterCount({ ...EMPTY_FILTERS, search: '   ' })).toBe(0);
  expect(activeFilterCount({ ...EMPTY_FILTERS, status: 'delayed', window: 'day' })).toBe(2);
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
