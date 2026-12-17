// ADR 0022: order progress is derived from allocations and legs. Nothing here
// is a stored counter — the journey is a read model over the same records the
// workspace already exposes.
const STAGE_DEFINITIONS = [
  { key: 'placed', label: 'Placed' },
  { key: 'allocated', label: 'Allocated' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'in_transit', label: 'In transit' },
  { key: 'at_hub', label: 'At destination hub', requiresTransfer: true },
  { key: 'delivered', label: 'Delivered' },
];

const MOVED_STATUSES = new Set(['in_transit', 'delayed', 'exception', 'delivered']);

export function buildJourney({
  order,
  allocations = [],
  shipments = [],
  hubById = new Map(),
  zone = null,
  zoneBasis = null,
  zoneNameById = new Map(),
  planByShipment = new Map(),
}) {
  const activeAllocations = allocations.filter((allocation) => allocation.status !== 'cancelled');
  const transferLegs = shipments.filter((shipment) => shipment.kind === 'transfer');
  const deliveryLegs = shipments.filter((shipment) => shipment.kind !== 'transfer');

  const allocatedAt = earliest(activeAllocations.map((allocation) => allocation.createdAt));
  const dispatchedAt = earliest(shipments.map((shipment) => shipment.createdAt));
  const movedAt = earliest(
    shipments
      .filter((shipment) => MOVED_STATUSES.has(shipment.status))
      .map((shipment) => shipment.updatedAt ?? shipment.createdAt),
  );

  const transfersDelivered =
    transferLegs.length > 0 && transferLegs.every((shipment) => shipment.status === 'delivered');
  const allDelivered =
    deliveryLegs.length > 0 && deliveryLegs.every((shipment) => shipment.status === 'delivered');

  const atHubAt = transfersDelivered
    ? latest(transferLegs.map((shipment) => shipment.deliveredAt ?? shipment.updatedAt))
    : null;
  const deliveredAt = allDelivered
    ? latest(deliveryLegs.map((shipment) => shipment.deliveredAt ?? shipment.updatedAt))
    : null;

  const timestamps = {
    placed: order.createdAt ?? null,
    allocated: allocatedAt,
    dispatched: dispatchedAt,
    in_transit: movedAt,
    at_hub: atHubAt,
    delivered: deliveredAt,
  };

  const stage = stageFor(order.status, timestamps, transferLegs.length > 0, deliveryLegs.length > 0);
  const applicable = STAGE_DEFINITIONS.filter(
    (definition) => !definition.requiresTransfer || transferLegs.length > 0,
  );
  // The current stage is the first one not yet reached; a stage that has a
  // timestamp is done even when it is the furthest one, so progress reads as
  // "dispatched, waiting to move" rather than "dispatched, current".
  let lastDone = -1;
  applicable.forEach((definition, index) => {
    if (timestamps[definition.key] != null) lastDone = index;
  });
  const stages = applicable.map((definition, index) => ({
    key: definition.key,
    label: definition.label,
    status:
      timestamps[definition.key] != null
        ? 'done'
        : stage !== 'cancelled' && index === lastDone + 1
          ? 'current'
          : 'pending',
    at: timestamps[definition.key] ? toIso(timestamps[definition.key]) : null,
  }));

  const done = stages.filter((entry) => entry.status === 'done').length;

  return {
    stage,
    progressPercent: applicable.length === 0 ? 0 : Math.round((done / applicable.length) * 100),
    stages,
    // Each leg is the order's own documentation: where it starts, where it ends,
    // which hop of the plan it is, and the promise it carries. The plan supplies
    // the hop position; the hubs supply their zone names.
    legs: shipments.map((shipment) => {
      const id = String(shipment._id ?? shipment.id);
      const plan = planByShipment.get(id) ?? null;
      return {
        id,
        reference: shipment.reference,
        kind: shipment.kind,
        status: shipment.status,
        serviceLevel: shipment.serviceLevel ?? null,
        transportServiceId: shipment.transportServiceId
          ? String(shipment.transportServiceId)
          : null,
        hopIndex: plan?.hopIndex ?? null,
        hopCount: plan?.hopCount ?? null,
        // Workstream N4: a hop can leave as several parts when the service's
        // capacity is smaller than the quantity.
        partIndex: shipment.partIndex ?? null,
        partCount: shipment.partCount ?? null,
        quantity: shipment.quantity ?? null,
        fromHub: hubSummary(hubById.get(String(shipment.fromHubId ?? '')), zoneNameById),
        toHub: hubSummary(hubById.get(String(shipment.toHubId ?? '')), zoneNameById),
        expectedDeliveryAt: toIso(shipment.expectedDeliveryAt),
        deliveredAt: toIso(shipment.deliveredAt),
      };
    }),
    route: {
      // N7a: 'boundary' when a polygon decided the zone, 'nearestMajor' when the
      // fallback did, null when no zone has a major.
      zoneBasis,
      sources: uniqueHubs(
        activeAllocations.map((allocation) => hubById.get(String(allocation.hubId))),
        zoneNameById,
      ),
      destinationZone: zone
        ? {
            id: String(zone.zone._id ?? zone.zone.id),
            name: zone.zone.name,
            majorHub: hubSummary(zone.major),
          }
        : null,
    },
    // Before the customer leg exists the order's promise is the transfer it is
    // sitting on, so the journey never reads "no ETA" while a leg has one.
    eta: etaFor(order, deliveryLegs, transferLegs),
  };
}

function stageFor(status, timestamps, hasTransfer, hasDelivery) {
  if (status === 'cancelled') return 'cancelled';
  if (timestamps.delivered) return 'delivered';
  if (timestamps.at_hub) return 'at_hub';
  if (timestamps.in_transit) return 'in_transit';
  if (timestamps.dispatched) return 'dispatched';
  if (timestamps.allocated) return 'allocated';
  if (hasTransfer && hasDelivery) return 'allocated';
  return 'placed';
}

function etaFor(order, deliveryLegs, transferLegs) {
  const deliveryEta = earliest(deliveryLegs.map((shipment) => shipment.expectedDeliveryAt));
  if (deliveryEta) {
    return {
      expectedAt: toIso(deliveryEta),
      basis: order.requestedDeliveryTo
        ? 'requested'
        : deliveryLegs.some((shipment) => shipment.transportServiceId)
          ? 'service'
          : 'unknown',
    };
  }

  const openTransfer = transferLegs.filter((shipment) => shipment.status !== 'delivered');
  const transferEta = earliest(openTransfer.map((shipment) => shipment.expectedDeliveryAt));
  return {
    expectedAt: toIso(transferEta),
    basis: transferEta ? 'transfer' : 'unknown',
  };
}

function hubSummary(hub, zoneNameById = new Map()) {
  if (!hub) return null;
  return {
    id: String(hub._id ?? hub.id),
    name: hub.name ?? null,
    role: hub.networkRole ?? hub.tier ?? null,
    zoneName: hub.networkZoneId
      ? (zoneNameById.get(String(hub.networkZoneId)) ?? null)
      : null,
  };
}

function uniqueHubs(hubs, zoneNameById = new Map()) {
  const seen = new Map();
  for (const hub of hubs) {
    const summary = hubSummary(hub, zoneNameById);
    if (summary && !seen.has(summary.id)) seen.set(summary.id, summary);
  }
  return [...seen.values()];
}

function earliest(values) {
  let result = null;
  for (const value of values) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) continue;
    if (result === null || time < result) result = time;
  }
  return result === null ? null : new Date(result);
}

function latest(values) {
  let result = null;
  for (const value of values) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) continue;
    if (result === null || time > result) result = time;
  }
  return result === null ? null : new Date(result);
}

function toIso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
