const MAX_REFERENCE_LENGTH = 64;
const MODES = Object.freeze(['live', 'simulation']);

export function pointFromLatLng(latlng) {
  const latitude = latlng?.lat;
  const longitude = latlng?.lng;

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('The selected map point is invalid.');
  }

  return {
    type: 'Point',
    coordinates: [round(longitude), round(latitude)],
  };
}

// Accepts a raw [lon, lat] pair, a GeoJSON Point or a place with a `point`.
function coordinatesOf(value) {
  if (!value) return null;
  if (Array.isArray(value) && value.length === 2) return value;
  if (Array.isArray(value.coordinates) && value.coordinates.length === 2) {
    return value.coordinates;
  }
  if (value.point) return coordinatesOf(value.point);
  return null;
}

export function coordinateLabel(point) {
  const coordinates = coordinatesOf(point);
  if (!coordinates) return 'Coordinates unavailable';

  const [longitude, latitude] = coordinates;
  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
}

// Great-circle distance between two GeoJSON points, in kilometres. This is the
// direct distance between the picked points, not a routed distance: no routing
// provider is configured, so the UI must never present it as a route length.
export function distanceKm(left, right) {
  const a = coordinatesOf(left);
  const b = coordinatesOf(right);
  if (!a || !b) return null;

  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const [lonA, latA] = a;
  const [lonB, latB] = b;
  const earthRadiusKm = 6371;

  const dLat = toRadians(latB - latA);
  const dLon = toRadians(lonB - lonA);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(latA)) * Math.cos(toRadians(latB)) * Math.sin(dLon / 2) ** 2;

  return Math.round(earthRadiusKm * 2 * Math.asin(Math.min(1, Math.sqrt(h))));
}

export function generateReference(now = new Date()) {
  const stamp = [now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `SHP-${stamp}-${suffix}`;
}

export function buildShipmentPayload({
  reference,
  mode,
  origin,
  destination,
  expectedDeliveryAt,
  carrierId = '',
}) {
  const trimmed = typeof reference === 'string' ? reference.trim() : '';

  if (!trimmed) throw new Error('Enter a shipment reference.');
  if (trimmed.length > MAX_REFERENCE_LENGTH) {
    throw new Error(`Reference must be at most ${MAX_REFERENCE_LENGTH} characters.`);
  }
  if (!MODES.includes(mode)) throw new Error('Choose a shipment mode.');
  if (!origin?.point || !destination?.point) {
    throw new Error('Pick an origin and a destination on the map.');
  }

  const payload = {
    reference: trimmed,
    mode,
    origin: { point: origin.point, label: origin.label ?? null },
    destination: { point: destination.point, label: destination.label ?? null },
  };

  if (typeof carrierId === 'string' && carrierId.trim()) {
    payload.carrierId = carrierId.trim();
  }

  if (expectedDeliveryAt) {
    const date = new Date(expectedDeliveryAt);
    if (Number.isNaN(date.getTime())) {
      throw new Error('Expected delivery must be a valid date.');
    }
    payload.expectedDeliveryAt = date.toISOString();
  }

  return payload;
}

function round(value) {
  return Math.round(value * 1e5) / 1e5;
}
