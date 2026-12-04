import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OVERVIEW_DAYS,
  parseAnalyticsQuery,
  parseTimeZone,
} from '../../src/domain/analyticsQuery.js';
import {
  analyticsWindow,
  countsByStatus,
  dayKey,
  fillThroughputDays,
  shiftKey,
  startOfKey,
  zoneOffsetMs,
} from '../../src/domain/analyticsWindow.js';
import {
  PIPELINES,
  RESULT_LIMITS,
  shipmentCountsByStatus,
  shipmentThroughputByDay,
} from '../../src/analytics/pipelines.js';
import { SHIPMENT_STATUSES } from '../../src/domain/shipments.js';

const ORG = '6b12b0690730cde7e3c6820f';

test('analytics query defaults to live data over the default range in UTC', () => {
  assert.deepEqual(parseAnalyticsQuery({}), {
    mode: 'live',
    days: DEFAULT_OVERVIEW_DAYS,
    timeZone: 'UTC',
    carrierId: null,
  });
});

test('analytics query accepts an explicit simulation mode and day range', () => {
  const parsed = parseAnalyticsQuery(
    { mode: 'simulation', days: '30', timezone: 'Asia/Kolkata' },
    { defaultDays: 14 },
  );

  assert.equal(parsed.mode, 'simulation');
  assert.equal(parsed.days, 30);
  assert.equal(parsed.timeZone, 'Asia/Kolkata');
});

test('analytics query rejects invalid day ranges, modes and time zones', () => {
  for (const days of ['0', '91', '1.5', 'soon']) {
    assert.throws(() => parseAnalyticsQuery({ days }), /days must be an integer/);
  }
  assert.throws(() => parseAnalyticsQuery({ mode: 'nearline' }), /mode must be one of/);
  assert.throws(() => parseTimeZone('Mars/Olympus'), /IANA time zone/);
  assert.throws(() => parseTimeZone('x'.repeat(80)), /IANA time zone/);
  assert.throws(
    () => parseAnalyticsQuery({ carrierId: 'not-an-id' }),
    /carrierId must be a valid identifier/,
  );
});

test('the day window ends today in the requested zone and shifts keys safely', () => {
  const now = new Date('2026-12-04T10:00:00.000Z');

  const window = analyticsWindow({ days: 3, timeZone: 'UTC', now });

  assert.deepEqual(window.dayKeys, ['2026-12-02', '2026-12-03', '2026-12-04']);
  assert.equal(window.start.toISOString(), '2026-12-02T00:00:00.000Z');
  assert.equal(window.end.toISOString(), now.toISOString());
  assert.equal(window.matchFrom.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(window.matchTo.toISOString(), '2026-12-05T10:00:00.000Z');

  assert.equal(shiftKey('2026-03-01', -1), '2026-02-28');
  assert.equal(shiftKey('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftKey('2028-02-28', 1), '2028-02-29');
});

test('the window follows the zone clock, not UTC', () => {
  // 2026-12-04T21:30Z is 2026-12-05T03:00 in Kolkata.
  const window = analyticsWindow({
    days: 2,
    timeZone: 'Asia/Kolkata',
    now: new Date('2026-12-04T21:30:00.000Z'),
  });

  assert.deepEqual(window.dayKeys, ['2026-12-04', '2026-12-05']);
  assert.equal(window.start.toISOString(), '2026-12-03T18:30:00.000Z');
});

test('day keys stay unique across a daylight-saving transition', () => {
  const timeZone = 'America/New_York';
  // US DST starts on 2026-03-08; local noon on 2026-03-09 is 16:00Z.
  const window = analyticsWindow({
    days: 3,
    timeZone,
    now: new Date('2026-03-09T16:00:00.000Z'),
  });

  assert.deepEqual(window.dayKeys, ['2026-03-07', '2026-03-08', '2026-03-09']);
  assert.equal(window.start.toISOString(), '2026-03-07T05:00:00.000Z');
  assert.equal(zoneOffsetMs(new Date('2026-03-09T16:00:00.000Z'), timeZone), -4 * 3600000);
  assert.equal(startOfKey('2026-03-09', timeZone).toISOString(), '2026-03-09T04:00:00.000Z');
  assert.equal(dayKey({ year: 2026, month: 3, day: 9 }), '2026-03-09');
});

test('throughput buckets are zero-filled in key order and bounded to the day window', () => {
  const rows = [
    { _id: { year: 2026, month: 12, day: 2 }, count: 3 },
    { _id: { year: 2026, month: 12, day: 4 }, count: 2 },
    { _id: { year: 2026, month: 11, day: 30 }, count: 9 },
    { _id: { year: 2026, month: 12, day: 3 }, count: 0 },
  ];

  assert.deepEqual(fillThroughputDays(rows, ['2026-12-02', '2026-12-03', '2026-12-04']), [
    { date: '2026-12-02', count: 3 },
    { date: '2026-12-03', count: 0 },
    { date: '2026-12-04', count: 2 },
  ]);
});

test('status counts ignore unknown or empty buckets and keep the documented order', () => {
  const rows = [
    { _id: 'delayed', count: 2 },
    { _id: 'in_transit', count: 1 },
    { _id: 'unmapped', count: 5 },
    { _id: 'exception', count: 0 },
  ];

  assert.deepEqual(countsByStatus(rows, SHIPMENT_STATUSES), [
    { status: 'in_transit', count: 1 },
    { status: 'delayed', count: 2 },
  ]);
});

test('every chart names its pipeline and applies scope, mode, bounds and a limit', () => {
  const from = new Date('2026-11-28T00:00:00.000Z');
  const to = new Date('2026-12-04T10:00:00.000Z');
  const scope = { organizationId: ORG, mode: 'live', from, to };

  const overview = shipmentCountsByStatus(scope);

  assert.equal(PIPELINES.OVERVIEW, 'shipmentCountsByStatus');
  assert.deepEqual(overview[0], {
    $match: { organizationId: ORG, mode: 'live', createdAt: { $gte: from, $lte: to } },
  });
  assert.deepEqual(overview[1], { $group: { _id: '$status', count: { $sum: 1 } } });
  assert.equal(overview.at(-1).$limit, RESULT_LIMITS.overview);

  const throughput = shipmentThroughputByDay({ ...scope, timeZone: 'Asia/Kolkata' });

  assert.equal(PIPELINES.THROUGHPUT, 'shipmentThroughputByDay');
  assert.equal(throughput[0].$match.mode, 'live');
  assert.ok(!('carrierId' in throughput[0].$match));
  assert.deepEqual(throughput[1].$group._id, {
    year: { $year: { date: '$createdAt', timezone: 'Asia/Kolkata' } },
    month: { $month: { date: '$createdAt', timezone: 'Asia/Kolkata' } },
    day: { $dayOfMonth: { date: '$createdAt', timezone: 'Asia/Kolkata' } },
  });
  assert.equal(throughput.at(-1).$limit, RESULT_LIMITS.throughput);
});

test('a carrier filter narrows both pipelines to that carrier', () => {
  const carrierId = '6b12b0690730cde7e3c68210';
  const scope = {
    organizationId: ORG,
    mode: 'live',
    carrierId,
    from: new Date(0),
    to: new Date(1),
  };

  assert.equal(shipmentCountsByStatus(scope)[0].$match.carrierId, carrierId);
  assert.equal(
    shipmentThroughputByDay({ ...scope, timeZone: 'UTC' })[0].$match.carrierId,
    carrierId,
  );
});
