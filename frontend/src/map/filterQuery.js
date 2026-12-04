export const TIME_WINDOWS = Object.freeze([
  { value: 'all', label: 'Any time' },
  { value: 'hour', label: 'Last hour' },
  { value: 'day', label: 'Last 24 hours' },
  { value: 'week', label: 'Last 7 days' },
]);

export const EMPTY_FILTERS = Object.freeze({
  status: '',
  carrierId: '',
  mode: '',
  window: 'all',
  search: '',
});

const WINDOW_MS = Object.freeze({
  hour: 60 * 60 * 1000,
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
});

export function buildShipmentQuery(filters, now = Date.now()) {
  const params = new URLSearchParams();

  if (filters.status) params.set('status', filters.status);
  if (filters.carrierId) params.set('carrierId', filters.carrierId);
  if (filters.mode) params.set('mode', filters.mode);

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
    Boolean(filters.mode),
    Boolean(filters.search.trim()),
    filters.window !== 'all',
  ];

  return active.filter(Boolean).length;
}
