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

export { toWindow, toScope };
