const STATUS_META = Object.freeze({
  created: { label: 'Created', tone: 'neutral' },
  in_transit: { label: 'In transit', tone: 'info' },
  delayed: { label: 'Delayed', tone: 'warning' },
  exception: { label: 'Exception', tone: 'danger' },
  delivered: { label: 'Delivered', tone: 'positive' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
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
  return STATUS_META[status] ?? { label: 'Unknown status', tone: 'neutral' };
}

export function statusGlyph(status) {
  return STATUS_GLYPHS[status] ?? 'filled';
}

// Tones, not colours: the palette lives in styles.css (`--neutral`, `--info`,
// `--warning`, `--danger`, `--positive`) and `.tone-*` maps a tone onto it.
export const LEGEND_ITEMS = Object.freeze(
  Object.keys(STATUS_META).map((status) => ({
    status,
    label: STATUS_META[status].label,
    tone: STATUS_META[status].tone,
    glyph: STATUS_GLYPHS[status] ?? 'filled',
  })),
);

export function locationTypeLabel(locationType) {
  return LOCATION_TYPE_LABELS[locationType] ?? LOCATION_TYPE_LABELS.unknown;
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
