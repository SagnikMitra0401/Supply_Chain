const EARTH_RADIUS_KM = 6371;

// Allocation ranking is deliberately deterministic and explainable (FR-FUL-09,
// ADR 0015). Distance is the primary cost; freshness and storage-area pressure are
// penalties, never hidden model output.
export function distanceKm(from, to) {
  if (!from?.coordinates || !to?.coordinates) return Number.POSITIVE_INFINITY;

  const [fromLng, fromLat] = from.coordinates;
  const [toLng, toLat] = to.coordinates;
  const lat1 = degreesToRadians(fromLat);
  const lat2 = degreesToRadians(toLat);
  const deltaLat = degreesToRadians(toLat - fromLat);
  const deltaLng = degreesToRadians(toLng - fromLng);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLng / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function freshnessPenalty(expiryAt, now = new Date()) {
  if (!expiryAt) return 0;
  const days = (new Date(expiryAt).getTime() - new Date(now).getTime()) / 86_400_000;
  if (days < 0) return Number.POSITIVE_INFINITY;
  return Math.max(0, 30 - days) * 0.05;
}

export function capacityPenalty({ occupancy, capacityUnits }) {
  if (!Number.isInteger(capacityUnits) || capacityUnits <= 0) return 0;
  return Math.max(0, Math.min(1, occupancy / capacityUnits)) * 2;
}

export function allocationScore({
  hubLocation,
  destination,
  expiryAt,
  occupancy = 0,
  capacityUnits = null,
  now = new Date(),
}) {
  return (
    distanceKm(hubLocation, destination) +
    freshnessPenalty(expiryAt, now) +
    capacityPenalty({ occupancy, capacityUnits })
  );
}

export function allocationReason({
  distance,
  available,
  occupancy,
  capacityUnits,
  expiryAt,
  role = null,
  routedVia = null,
  now = new Date(),
}) {
  const parts = [`${distance.toFixed(1)} km from destination`, `${available} available`];
  if (role) parts.push(`${role} hub`);
  // N8: the hub is outside the destination's coverage but its stock can still
  // travel through its zone major. Say so, so nobody reads it as a local hub.
  if (routedVia) parts.push(`outside coverage, routed through ${routedVia}`);
  if (Number.isInteger(capacityUnits)) {
    parts.push(`${occupancy}/${capacityUnits} units in storage area`);
  } else {
    parts.push('uncapped storage area');
  }
  if (expiryAt) {
    const days = Math.max(
      0,
      Math.floor((new Date(expiryAt).getTime() - new Date(now).getTime()) / 86_400_000),
    );
    parts.push(`expires in ${days}d`);
  }
  return parts.join('; ');
}

function degreesToRadians(value) {
  return (value * Math.PI) / 180;
}
