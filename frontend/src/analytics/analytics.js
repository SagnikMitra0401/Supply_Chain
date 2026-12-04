import { statusMeta } from '../map/markers.js';

export const ANALYTICS_RANGES = Object.freeze([
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
]);

export const DEFAULT_ANALYTICS_DAYS = 7;
export const ANALYTICS_REFRESH_MS = 60000;
export const STALE_AFTER_MS = 5 * 60000;

// Charts only ever show one mode. Simulation is included only when the operator
// selected the simulation mode; "all modes" stays live so live reporting is
// never silently mixed with synthetic data (AGENT_RULES.md §5, FR-SIM-07).
export function analyticsMode(mode) {
  return mode === 'simulation' ? 'simulation' : 'live';
}

// Charts bucket days in the same zone the request asks for; send the browser's
// zone so the server can label and bucket in local days.
export function browserTimeZone(fallback = 'UTC') {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone ? zone : fallback;
  } catch {
    return fallback;
  }
}

export function buildAnalyticsQuery({ days, mode, carrierId = '', timeZone }) {
  const params = new URLSearchParams();
  params.set('days', String(days));
  params.set('mode', analyticsMode(mode));
  params.set('timezone', timeZone || 'UTC');

  const carrier = typeof carrierId === 'string' ? carrierId.trim() : '';
  if (carrier) params.set('carrierId', carrier);

  return params.toString();
}

export function statusRows(overview) {
  const total = overview?.total ?? 0;

  return (overview?.byStatus ?? []).map((entry) => {
    const meta = statusMeta(entry.status);

    return {
      status: entry.status,
      count: entry.count,
      label: meta.label,
      tone: meta.tone,
      share: total > 0 ? entry.count / total : 0,
    };
  });
}

export function statusCount(overview, status) {
  return overview?.byStatus?.find((entry) => entry.status === status)?.count ?? 0;
}

export function shareLabel(value) {
  return `${Math.round((Number(value) || 0) * 100)}%`;
}

export function throughputPeak(throughput) {
  return (throughput?.days ?? []).reduce((peak, day) => Math.max(peak, Number(day.count) || 0), 0);
}

// Bars are drawn on a 0–100 scale; every day with data keeps a visible sliver.
export function barHeight(count, peak) {
  if (!Number.isFinite(peak) || peak <= 0) return 0;
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.max(4, Math.round((count / peak) * 100));
}

export function dayLabel(key) {
  const [year, month, day] = String(key).split('-').map(Number);

  if (![year, month, day].every(Number.isFinite)) return String(key);

  const date = new Date(Date.UTC(year, month - 1, day));

  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

export function windowLabel(window, timeZone) {
  const from = new Date(window?.from ?? NaN);
  const to = new Date(window?.to ?? NaN);

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return 'Range unavailable';
  }

  const formatter = formatterFor(timeZone);

  return `${formatter.format(from)} – ${formatter.format(to)}`;
}

export function updatedLabel(generatedAt, now = Date.now()) {
  const time = new Date(generatedAt ?? NaN).getTime();

  if (Number.isNaN(time)) return 'Update time unknown';

  const minutes = Math.max(0, Math.floor((now - time) / 60000));
  if (minutes < 1) return 'Updated just now';
  if (minutes === 1) return 'Updated 1 min ago';

  return `Updated ${minutes} min ago`;
}

export function isStale(generatedAt, now = Date.now()) {
  const time = new Date(generatedAt ?? NaN).getTime();
  return Number.isFinite(time) && now - time > STALE_AFTER_MS;
}

export function modeLabel(mode) {
  return mode === 'simulation' ? 'Simulated' : 'Live';
}

function formatterFor(timeZone) {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      timeZone: timeZone || 'UTC',
    });
  } catch {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    });
  }
}
