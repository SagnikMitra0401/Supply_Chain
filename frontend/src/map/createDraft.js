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

export function coordinateLabel(point) {
  const [longitude, latitude] = point.coordinates;
  return `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
}

export function buildShipmentPayload({ reference, mode, origin, destination, expectedDeliveryAt }) {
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
