import { expect, test } from 'vitest';
import {
  ANALYTICS_RANGES,
  analyticsMode,
  barHeight,
  buildAnalyticsQuery,
  dayLabel,
  isStale,
  modeLabel,
  shareLabel,
  statusCount,
  statusRows,
  throughputPeak,
  updatedLabel,
  windowLabel,
} from '../../src/analytics/analytics.js';

const overview = {
  total: 5,
  byStatus: [
    { status: 'delayed', count: 3 },
    { status: 'in_transit', count: 2 },
  ],
};

test('builds the chart query with range, mode, zone and carrier', () => {
  const query = buildAnalyticsQuery({
    days: 14,
    mode: 'simulation',
    carrierId: ' 6b12b0690730cde7e3c68210 ',
    timeZone: 'Asia/Kolkata',
  });

  expect(query).toBe(
    'days=14&mode=simulation&timezone=Asia%2FKolkata&carrierId=6b12b0690730cde7e3c68210',
  );
  expect(buildAnalyticsQuery({ days: 7, mode: '', carrierId: '', timeZone: 'UTC' })).toBe(
    'days=7&mode=live&timezone=UTC',
  );
  expect(ANALYTICS_RANGES.map((option) => option.days)).toEqual([7, 14, 30]);
});

test('keeps charts live unless simulation is selected', () => {
  expect(analyticsMode('simulation')).toBe('simulation');
  expect(analyticsMode('live')).toBe('live');
  expect(analyticsMode('')).toBe('live');
  expect(analyticsMode(undefined)).toBe('live');
});

test('maps status counts onto labels, tones and shares', () => {
  const rows = statusRows(overview);

  expect(rows).toEqual([
    { status: 'delayed', count: 3, label: 'Delayed', tone: 'delayed', share: 3 / 5 },
    { status: 'in_transit', count: 2, label: 'In transit', tone: 'in-transit', share: 2 / 5 },
  ]);
  expect(statusCount(overview, 'delayed')).toBe(3);
  expect(statusCount(overview, 'exception')).toBe(0);
  expect(statusCount(null, 'delayed')).toBe(0);
  expect(statusRows({ total: 0, byStatus: [] })).toEqual([]);
});

test('formats shares without inventing precision', () => {
  expect(shareLabel(0.6)).toBe('60%');
  expect(shareLabel(1)).toBe('100%');
  expect(shareLabel(undefined)).toBe('0%');
});

test('scales throughput bars against the busiest day', () => {
  const throughput = {
    days: [
      { date: '2026-12-01', count: 2 },
      { date: '2026-12-02', count: 0 },
      { date: '2026-12-03', count: 5 },
    ],
  };

  expect(throughputPeak(throughput)).toBe(5);
  expect(barHeight(5, 5)).toBe(100);
  expect(barHeight(2, 5)).toBe(40);
  expect(barHeight(0, 5)).toBe(0);
  expect(barHeight(1, 100)).toBe(4);
  expect(barHeight(2, 0)).toBe(0);
  expect(throughputPeak(null)).toBe(0);
});

test('labels chart days and windows in the requested zone', () => {
  expect(dayLabel('2026-12-04')).toBe('04 Dec');
  expect(dayLabel('not-a-day')).toBe('not-a-day');
  expect(
    windowLabel({ from: '2026-11-28T00:00:00.000Z', to: '2026-12-04T10:00:00.000Z' }, 'UTC'),
  ).toBe('28 Nov – 04 Dec');
  expect(windowLabel(null, 'UTC')).toBe('Range unavailable');
  expect(
    windowLabel({ from: '2026-11-28T00:00:00.000Z', to: '2026-12-04T10:00:00.000Z' }, 'Not/AZone'),
  ).toBe('28 Nov – 04 Dec');
});

test('reports chart freshness and stagnation', () => {
  const now = Date.parse('2026-12-04T10:00:00.000Z');

  expect(updatedLabel('2026-12-04T09:59:30.000Z', now)).toBe('Updated just now');
  expect(updatedLabel('2026-12-04T09:58:00.000Z', now)).toBe('Updated 2 min ago');
  expect(updatedLabel('2026-12-04T09:00:00.000Z', now)).toBe('Updated 60 min ago');
  expect(updatedLabel('nope', now)).toBe('Update time unknown');

  expect(isStale('2026-12-04T09:50:00.000Z', now)).toBe(true);
  expect(isStale('2026-12-04T09:57:00.000Z', now)).toBe(false);
  expect(isStale('nope', now)).toBe(false);

  expect(modeLabel('simulation')).toBe('Simulated');
  expect(modeLabel('live')).toBe('Live');
});
