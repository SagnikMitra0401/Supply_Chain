import { distanceKm } from './allocation.js';
import { pointInRing } from './geo.js';
import { hubCanServe, hubRole } from './network.js';

// ADR 0020 §4 + ADR 0022: an order is served by an ordered chain of hubs. This
// module only decides *which* hubs, never how stock moves — the order store
// turns each hop into a leg plan and the ledger records the movement.
//
// Flow rules implemented here:
//   - the stock's hub is the start of the chain;
//   - a minor or satellite first consolidates at its own zone's major;
//   - a cross-zone linehaul goes major → major;
//   - inside the destination zone the closest minor/satellite whose coverage
//     contains the destination receives the goods (the owner's "serving minor"),
//     otherwise the zone's major delivers directly;
//   - a hub can only receive a transfer when a storage area is attached to it,
//     because transfer_in writes stock into that area. Never invent capacity.
export const PLAN_REASON_MESSAGES = Object.freeze({
  HUB_LOCATION_MISSING: 'The sourcing hub has no map location, so no leg can be planned.',
  ROUTE_UNAVAILABLE:
    'No legal route reaches the destination. Give the destination zone major a storage area so it can receive the transfer.',
});

export function planOrderLegs({
  destination,
  allocations = [],
  hubs = [],
  storageZoneByHub = new Map(),
  // N7a: zones carry the optional boundary polygon. The nearest-major rule
  // stays as the fallback, and `zoneBasis` says which rule decided.
  zones = [],
}) {
  if (!destination?.point) return { ok: false, reason: 'HUB_LOCATION_MISSING' };

  const hubById = new Map(
    hubs.filter((hub) => hub?._id).map((hub) => [String(hub._id), hub]),
  );
  const majorByZone = new Map();
  for (const hub of hubs) {
    if (hubRole(hub) === 'major' && hub.networkZoneId) {
      majorByZone.set(String(hub.networkZoneId), hub);
    }
  }

  const zoneOf = (hub) => zoneOfHub(hub, hubById);
  const distanceTo = (hub) => distanceKm(hub.location, destination.point);
  // ADR 0020 §6: a zone boundary decides the destination zone; without one the
  // zone whose major is nearest stays the fallback.
  const { zoneId: destinationZoneId, basis: zoneBasis } = resolveDestinationZone({
    destination,
    majorByZone,
    zones,
  });

  const context = {
    hubs,
    hubById,
    majorByZone,
    destinationZoneId,
    zoneBasis,
    zoneOf,
    distanceTo,
    storageZoneByHub,
    destination,
  };

  const plans = [];
  for (const allocation of allocations) {
    const sourceHub = hubById.get(String(allocation.hubId));
    if (!sourceHub?.location) return { ok: false, reason: 'HUB_LOCATION_MISSING' };

    const chain = hubChain({ sourceHub, allocation, ...context });
    if (chain.reason) return { ok: false, reason: chain.reason };

    for (const [hopIndex, hop] of chain.hops.entries()) {
      plans.push({
        sequence: plans.length + 1,
        hopIndex,
        hopCount: chain.hops.length,
        allocationId: String(allocation._id),
        orderLineId: allocation.orderLineId ? String(allocation.orderLineId) : null,
        quantity: allocation.quantity,
        productId: String(allocation.productId),
        kind: hop.kind,
        fromHubId: hop.fromHubId,
        toHubId: hop.toHubId,
        fromStorageAreaId: hop.fromStorageAreaId,
        toStorageAreaId: hop.toStorageAreaId,
      });
    }
  }

  return { ok: true, destinationZoneId, zoneBasis, plans };
}

function hubChain({
  sourceHub,
  allocation,
  hubs,
  majorByZone,
  destinationZoneId,
  zoneOf,
  distanceTo,
  storageZoneByHub,
}) {
  const chain = [sourceHub];
  const cursor = () => chain[chain.length - 1];
  const hasStorage = (hub) => Boolean(hub) && storageZoneByHub.has(String(hub._id));

  // A minor or satellite does not ship cross-zone by itself: it consolidates
  // at its own zone's major, which is the only hub that talks to other zones.
  if (hubRole(cursor()) !== 'major') {
    const localMajor = majorByZone.get(zoneOf(cursor()));
    if (localMajor && String(localMajor._id) !== String(cursor()._id) && hasStorage(localMajor)) {
      chain.push(localMajor);
    }
  }

  // Cross-zone linehaul: major → major.
  if (destinationZoneId && zoneOf(cursor()) !== destinationZoneId) {
    const destinationMajor = majorByZone.get(destinationZoneId);
    if (hasStorage(destinationMajor)) chain.push(destinationMajor);
  }

  // Serving hub inside the destination zone: the closest minor/satellite whose
  // coverage contains the destination, otherwise the zone's major.
  const servingZoneId = destinationZoneId ?? zoneOf(cursor());
  const serving = chooseServingHub({
    hubs,
    zoneId: servingZoneId,
    zoneOf,
    distanceTo,
    storageZoneByHub,
  });
  if (serving && String(serving._id) !== String(cursor()._id)) chain.push(serving);

  if (!hubCanServe(cursor(), distanceTo(cursor()))) {
    return { reason: 'ROUTE_UNAVAILABLE' };
  }

  return { hops: hopsBetween(chain, allocation, storageZoneByHub) };
}

function hopsBetween(chain, allocation, storageZoneByHub) {
  return chain.map((hub, index) => {
    const to = chain[index + 1] ?? null;
    return {
      kind: to ? 'transfer' : 'delivery',
      fromHubId: String(hub._id),
      toHubId: to ? String(to._id) : null,
      // The stock starts in the allocation's storage area; every later hop
      // starts in the storage area that received it.
      fromStorageAreaId:
        index === 0 && allocation.storageAreaId
          ? allocation.storageAreaId
          : (storageZoneByHub.get(String(hub._id)) ?? null),
      toStorageAreaId: to ? (storageZoneByHub.get(String(to._id)) ?? null) : null,
    };
  });
}

function chooseServingHub({ hubs, zoneId, zoneOf, distanceTo, storageZoneByHub }) {
  if (!zoneId) return null;

  const candidates = hubs.filter(
    (hub) =>
      hub?.location &&
      String(zoneOf(hub)) === zoneId &&
      storageZoneByHub.has(String(hub._id)) &&
      hubCanServe(hub, distanceTo(hub)),
  );
  if (candidates.length === 0) return null;

  // Preferred: a configured minor/satellite that covers the destination. The
  // major is the fallback because it covers the whole zone by definition.
  const covering = candidates.filter(
    (hub) => hubRole(hub) !== 'major' && Number.isFinite(hub.coverageRadiusKm),
  );
  const pool = covering.length > 0 ? covering : candidates.filter((hub) => hubRole(hub) === 'major');
  const ranked = (pool.length > 0 ? pool : candidates).sort(
    (left, right) => distanceTo(left) - distanceTo(right),
  );
  return ranked[0];
}

// A boundary zone only decides when it has a major hub: a polygon without a
// major cannot plan a chain any better than the nearest-major fallback.
export function resolveDestinationZone({ destination, majorByZone = new Map(), zones = [] }) {
  const point = destination?.point;
  if (!point) return { zoneId: null, basis: null };

  for (const zone of zones) {
    const ring = zone?.boundary?.coordinates?.[0];
    if (!ring || !zone._id) continue;
    if (!majorByZone.has(String(zone._id))) continue;
    if (pointInRing(point, ring)) {
      return { zoneId: String(zone._id), basis: 'boundary' };
    }
  }

  let zoneId = null;
  let nearestKm = Number.POSITIVE_INFINITY;
  for (const [id, major] of majorByZone) {
    if (!major?.location) continue;
    const distance = distanceKm(major.location, point);
    if (distance < nearestKm) {
      nearestKm = distance;
      zoneId = id;
    }
  }
  return { zoneId, basis: zoneId ? 'nearestMajor' : null };
}

export function zoneOfHub(hub, hubById, depth = 0) {
  if (!hub || depth > 8) return null;
  if (hub.networkZoneId) return String(hub.networkZoneId);
  if (hubRole(hub) === 'satellite' && hub.parentHubId) {
    return zoneOfHub(hubById.get(String(hub.parentHubId)), hubById, depth + 1);
  }
  return null;
}
