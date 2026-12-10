const STATUS_META = Object.freeze({
  created: { label: 'Created', tone: 'created' },
  in_transit: { label: 'In transit', tone: 'in-transit' },
  delayed: { label: 'Delayed', tone: 'delayed' },
  exception: { label: 'Exception', tone: 'exception' },
  delivered: { label: 'Delivered', tone: 'delivered' },
  cancelled: { label: 'Cancelled', tone: 'cancelled' },
});

// Short forms for the dense list column. The full label stays in the detail
// panel and the cell title, so shortening never removes meaning.
const LOCATION_TYPE_SHORT = Object.freeze({
  gps: 'GPS',
  carrier_scan: 'Scan',
  operator_reported: 'Ops',
  estimated: 'Est.',
  simulated: 'Sim',
  unknown: 'No loc',
});

const LOCATION_TYPE_LABELS = Object.freeze({
  gps: 'GPS position',
  carrier_scan: 'Carrier scan',
  operator_reported: 'Operator reported',
  estimated: 'Estimated',
  simulated: 'Simulated',
  unknown: 'No location',
});

// Shape carries meaning too: cancelled reads as an empty ring, not just a
// second grey dot that is indistinguishable from created.
const STATUS_GLYPHS = Object.freeze({
  created: 'filled',
  in_transit: 'filled',
  delayed: 'filled',
  exception: 'filled',
  delivered: 'filled',
  cancelled: 'hollow',
});

export function statusMeta(status) {
  return STATUS_META[status] ?? { label: 'Unknown status', tone: 'created' };
}

export function statusGlyph(status) {
  return STATUS_GLYPHS[status] ?? 'filled';
}

// Tones, not colours: the palette lives in styles.css (`--status-*`) and
// `.tone-*` maps a tone onto it. Status hues are used only on status elements.
export const LEGEND_ITEMS = Object.freeze(
  Object.keys(STATUS_META).map((status) => ({
    status,
    label: STATUS_META[status].label,
    tone: STATUS_META[status].tone,
    glyph: STATUS_GLYPHS[status] ?? 'filled',
  })),
);

// Freshness thresholds live here only, so the text and the marker decoration
// cannot disagree (DESIGN_SYSTEM §3.5).
export const FRESHNESS_THRESHOLDS_MS = Object.freeze({
  aging: 15 * 60 * 1000,
  stale: 2 * 60 * 60 * 1000,
});

export const FRESHNESS_ITEMS = Object.freeze([
  { state: 'fresh', label: 'Fresh (< 15 min)', glyph: 'filled' },
  { state: 'aging', label: 'Aging (15 min – 2 h)', glyph: 'ring' },
  { state: 'stale', label: 'Stale (> 2 h)', glyph: 'dashed' },
  { state: 'unknown', label: 'Unknown (not plotted)', glyph: 'hollow' },
]);

export const MODE_ITEMS = Object.freeze([
  { mode: 'live', label: 'Live (solid)', glyph: 'filled' },
  { mode: 'simulation', label: 'Simulated (dashed)', glyph: 'dashed' },
]);

// Legend is three separate groups, never merged (FR-MAP-06).
export const LEGEND_GROUPS = Object.freeze([
  { id: 'status', title: 'Status', items: LEGEND_ITEMS },
  { id: 'freshness', title: 'Freshness', items: FRESHNESS_ITEMS },
  { id: 'mode', title: 'Mode', items: MODE_ITEMS },
]);

// Context is a fourth group but not a status (hubs are geography).
export const LEGEND_CONTEXT_ITEMS = Object.freeze([
  { key: 'hub', label: 'Hub (not status)', sample: 'hub' },
  { key: 'cluster', label: 'Cluster', sample: 'cluster' },
]);

// ADR 0020: the network is drawn only on the zones view, so its legend group is
// conditional. The labels stay inside the same single-column text budget.
export const NETWORK_LEGEND_ITEMS = Object.freeze([
  { key: 'major', label: 'Major hub', sample: 'major' },
  { key: 'minor', label: 'Minor hub', sample: 'minor' },
  { key: 'satellite', label: 'Satellite hub', sample: 'satellite' },
  { key: 'coverage', label: 'Coverage radius', sample: 'coverage' },
  { key: 'extent', label: 'Zone extent', sample: 'extent' },
]);

// The legend is a single column, so the longest label sets its width. Measured
// in Chrome with the app font stack at 11px: the 21-character
// "Unknown (not plotted)" is 111px, i.e. ~5.3px per character. The legend's
// content box is 150px; the dot and gap take 15px, leaving 135px for text.
// This budget keeps every label inside that with headroom for a wider
// substituted font. It exists because jsdom has no layout: the unit test can
// only check the budget, and a real-browser check (e2e) checks the pixels.
export const LEGEND_LABEL_MAX_CHARS = 24;
export const LEGEND_TEXT_BUDGET_PX = 135;
export const LEGEND_CHAR_PX_ESTIMATE = 5.5;

// The legend and the map controls share the top-left of the map: the Fit/Hubs
// buttons sit in a strip at the top, the legend is anchored to the bottom and
// grows upward. If the legend is allowed to grow tall enough it covers the
// buttons and steals their clicks (Playwright reported `<li>` from the legend
// subtree intercepting pointer events). The fix caps the legend so it stops
// --map-control-gap below the strip. jsdom has no layout, so this mirrors the
// CSS custom properties by value and a unit test keeps the two in sync; the
// pixel proof runs in the browser (e2e/tests/batch2.spec.js).
export const LEGEND_CONTROL_ZONE = Object.freeze({
  controlTopPx: 72,
  controlHeightPx: 26,
  controlGapPx: 8,
  legendInsetPx: 24,
});

// Everything the control strip plus the bottom inset take from the map height.
// The legend's max-height is mapHeight - legendControlZonePx(mapHeight).
export const LEGEND_CONTROL_ZONE_PX =
  LEGEND_CONTROL_ZONE.controlTopPx +
  LEGEND_CONTROL_ZONE.controlHeightPx +
  LEGEND_CONTROL_ZONE.controlGapPx +
  LEGEND_CONTROL_ZONE.legendInsetPx;

export function legendMaxHeight(mapHeight) {
  return Math.max(0, mapHeight - LEGEND_CONTROL_ZONE_PX);
}

export function legendLabels() {
  const labels = [];
  for (const group of LEGEND_GROUPS) {
    for (const item of group.items) labels.push(item.label);
  }
  for (const item of LEGEND_CONTEXT_ITEMS) labels.push(item.label);
  for (const item of NETWORK_LEGEND_ITEMS) labels.push(item.label);
  return labels;
}

export function estimatedLabelWidth(label) {
  return Math.ceil(String(label).length * LEGEND_CHAR_PX_ESTIMATE);
}

export function locationTypeLabel(locationType) {
  return LOCATION_TYPE_LABELS[locationType] ?? LOCATION_TYPE_LABELS.unknown;
}

export function locationTypeShort(locationType) {
  return LOCATION_TYPE_SHORT[locationType] ?? LOCATION_TYPE_SHORT.unknown;
}

// `fresh` / `aging` / `stale` / `unknown`, matching the legend and the marker
// ring in styles.css.
export function freshnessState(observedAt, now = Date.now()) {
  if (!observedAt) return 'unknown';

  const observed = new Date(observedAt).getTime();
  if (Number.isNaN(observed)) return 'unknown';

  const age = Math.max(0, now - observed);
  if (age <= FRESHNESS_THRESHOLDS_MS.aging) return 'fresh';
  if (age <= FRESHNESS_THRESHOLDS_MS.stale) return 'aging';
  return 'stale';
}

export function freshnessLabel(observedAt, now = Date.now()) {
  if (!observedAt) return 'No location reported';

  const observed = new Date(observedAt).getTime();
  if (Number.isNaN(observed)) return 'Timestamp unknown';

  const minutes = Math.max(0, Math.round((now - observed) / 60000));
  if (minutes < 1) return 'Observed just now';
  if (minutes < 60) return `Observed ${minutes} min ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Observed ${hours} h ago`;

  return `Observed ${Math.round(hours / 24)} d ago`;
}

export function modeLabel(mode) {
  return mode === 'simulation' ? 'Simulated' : 'Live';
}

export function shipmentFocusPoint(shipment) {
  const current = shipment?.currentLocation?.point;
  if (Array.isArray(current) && current.length === 2) {
    return { type: 'Point', coordinates: current };
  }

  const origin = shipment?.origin?.point;
  const destination = shipment?.destination?.point;
  if (!Array.isArray(origin) || !Array.isArray(destination)) return null;

  return {
    type: 'Point',
    coordinates: [(origin[0] + destination[0]) / 2, (origin[1] + destination[1]) / 2],
  };
}

export function mappableShipments(shipments) {
  return shipments.filter((shipment) => shipment.currentLocation?.point);
}

// Decides how the map should frame a set of [latitude, longitude] pairs.
export function fitViewForPoints(points, { padding = 48, singleZoom = 8, maxZoom = 12 } = {}) {
  if (!Array.isArray(points) || points.length === 0) return null;

  if (points.length === 1) {
    return { type: 'center', center: points[0], zoom: singleZoom };
  }

  const latitudes = points.map(([latitude]) => latitude);
  const longitudes = points.map(([, longitude]) => longitude);

  return {
    type: 'bounds',
    bounds: [
      [Math.min(...latitudes), Math.min(...longitudes)],
      [Math.max(...latitudes), Math.max(...longitudes)],
    ],
    padding,
    maxZoom,
  };
}

export function plottablePoints(shipments, hubs) {
  const points = [
    ...mappableShipments(shipments).map((shipment) => shipment.currentLocation.point),
    ...hubs.map((hub) => hub.point),
  ];
  return points.map((point) => [point[1], point[0]]);
}
