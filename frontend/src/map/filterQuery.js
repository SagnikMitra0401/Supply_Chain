import { freshnessState } from './markers.js';

export const TIME_WINDOWS = Object.freeze([
  { value: 'all', label: 'Any time' },
  { value: 'hour', label: 'Last hour' },
  { value: 'day', label: 'Last 24 hours' },
  { value: 'week', label: 'Last 7 days' },
]);

// Location freshness buckets mirror FRESHNESS_THRESHOLDS_MS in markers.js and
// the backend's freshness filter (MAP_UX §4, DESIGN_SYSTEM §3.6).
export const FRESHNESS_OPTIONS = Object.freeze([
  { value: '', label: 'Any freshness' },
  { value: 'fresh', label: 'Fresh (< 15 min)' },
  { value: 'aging', label: 'Aging (15 min – 2 h)' },
  { value: 'stale', label: 'Stale (> 2 h)' },
  { value: 'unknown', label: 'No location' },
]);

// Operational views default to live data. Simulation is excluded until the
// operator explicitly selects it, and "all" is a deliberate third choice
// (AGENT_RULES.md §5). `mode: ''` means the API applies no mode filter.
export const DEFAULT_MODE = 'live';

export const EMPTY_FILTERS = Object.freeze({
  status: '',
  carrierId: '',
  mode: DEFAULT_MODE,
  window: 'all',
  freshness: '',
  search: '',
});

const WINDOW_MS = Object.freeze({
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
});

// Mirrors the server's reference normalization so an optimistic row is compared
// the same way the API filters it (ADR 0010: trim, collapse spaces, uppercase).
export function normalizeReference(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
}

// Does one shipment belong in a result set described by `filters`? Used for
// optimistic inserts, so the list cannot show a row the map query would exclude
// (FR-MAP-02, FR-SIM-07). Keep in step with the server's buildFilter().
export function matchesShipmentFilters(filters, shipment, now = Date.now()) {
  if (!shipment) return false;
  if (filters.status && shipment.status !== filters.status) return false;
  if (filters.mode && shipment.mode !== filters.mode) return false;
  if (filters.carrierId && shipment.carrierId !== filters.carrierId) return false;

  const search = normalizeReference(filters.search);
  if (search && !normalizeReference(shipment.reference).includes(search)) return false;

  const span = WINDOW_MS[filters.window];
  if (span) {
    const updated = new Date(shipment.updatedAt ?? NaN).getTime();
    if (!Number.isFinite(updated) || updated < now - span) return false;
  }

  if (
    filters.freshness &&
    freshnessState(shipment.currentLocation?.observedAt, now) !== filters.freshness
  ) {
    return false;
  }

  return true;
}

export function buildShipmentQuery(filters, now = Date.now()) {
  const params = new URLSearchParams();

  if (filters.status) params.set('status', filters.status);
  if (filters.carrierId) params.set('carrierId', filters.carrierId);
  if (filters.mode) params.set('mode', filters.mode);
  if (filters.freshness) params.set('freshness', filters.freshness);

  const search = filters.search.trim();
  if (search) params.set('search', search);

  const span = WINDOW_MS[filters.window];
  if (span) params.set('updatedAfter', new Date(now - span).toISOString());

  return params.toString();
}

export function addViewport(query, bbox) {
  if (!bbox || bbox.length !== 4) return query;

  const params = new URLSearchParams(query);
  params.set('bbox', bbox.map((value) => Number(value).toFixed(5)).join(','));
  return params.toString();
}

export function bboxFromBounds(bounds) {
  return [
    Number(bounds.getWest().toFixed(5)),
    Number(bounds.getSouth().toFixed(5)),
    Number(bounds.getEast().toFixed(5)),
    Number(bounds.getNorth().toFixed(5)),
  ];
}

export function activeFilterCount(filters) {
  const active = [
    Boolean(filters.status),
    Boolean(filters.carrierId),
    filters.mode !== DEFAULT_MODE,
    Boolean(filters.search.trim()),
    filters.window !== 'all',
    Boolean(filters.freshness),
  ];

  return active.filter(Boolean).length;
}
