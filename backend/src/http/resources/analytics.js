import { PIPELINES } from '../../analytics/pipelines.js';

function iso(value) {
  return value instanceof Date ? value.toISOString() : null;
}

function toWindow(window) {
  return {
    from: iso(window.start),
    to: iso(window.end),
    days: window.days,
    timeZone: window.timeZone,
  };
}

function toScope(filters) {
  return {
    mode: filters.mode,
    carrierId: filters.carrierId ? String(filters.carrierId) : null,
  };
}

export function toOverviewResource({ rows, window, now, filters }) {
  const byStatus = rows.map((row) => ({ status: row.status, count: row.count }));
  const total = byStatus.reduce((sum, row) => sum + row.count, 0);

  return {
    pipeline: PIPELINES.OVERVIEW,
    ...toScope(filters),
    window: toWindow(window),
    generatedAt: iso(now),
    total,
    byStatus,
  };
}

export function toThroughputResource({ days, window, now, filters }) {
  const total = days.reduce((sum, day) => sum + day.count, 0);

  return {
    pipeline: PIPELINES.THROUGHPUT,
    ...toScope(filters),
    window: toWindow(window),
    generatedAt: iso(now),
    total,
    days,
  };
}

// N7: hub-to-hub volume and the coverage gaps. Ids stay strings so the client
// can compare them with hub resources without a second parse.
export function toNetworkResource({ pairs, satellites, coverage, window, now, filters }) {
  return {
    pipeline: PIPELINES.NETWORK,
    ...toScope(filters),
    window: toWindow(window),
    generatedAt: iso(now),
    pairs: (pairs ?? []).map((pair) => ({
      fromHubId: String(pair.fromHubId),
      toHubId: String(pair.toHubId),
      fromHubName: pair.fromHubName ?? null,
      toHubName: pair.toHubName ?? null,
      count: pair.count,
      units: pair.units,
    })),
    // N7c: exceptions grouped per satellite and its parent major. A satellite
    // with no valid parent still appears, with a null parent name.
    satellites: (satellites ?? []).map((satellite) => ({
      satelliteHubId: String(satellite.satelliteHubId),
      satelliteHubName: satellite.satelliteHubName ?? null,
      parentHubName: satellite.parentHubName ?? null,
      exceptionCount: satellite.exceptionCount ?? 0,
      delayedCount: satellite.delayedCount ?? 0,
    })),
    coverage: {
      hubsWithoutZone: coverage?.hubsWithoutZone ?? 0,
      zonesWithoutMajor: coverage?.zonesWithoutMajor ?? 0,
      hubsWithoutParent: coverage?.hubsWithoutParent ?? 0,
    },
  };
}

export { toWindow, toScope };
