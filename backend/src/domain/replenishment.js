import { hubRole } from './network.js';

// ADR 0020 §4 / workstream N7b: replenishment follows the hierarchy, never a
// caller's preference. A minor receives from the major of its own zone; a
// satellite receives from its parent major. A major is never replenished from
// below, and no edge crosses a zone boundary.
export const REPLENISHMENT_REASON_MESSAGES = Object.freeze({
  NO_MAJOR_IN_ZONE: 'This hub has no major hub in its own zone, so no legal source exists.',
  DESTINATION_IS_MAJOR: 'A major hub already sources its whole zone and is not replenished from below.',
  SOURCE_OUT_OF_STOCK: 'The source major has no available stock for the products below their reorder point.',
});

export function legalReplenishmentSource({ hub, hubsById = new Map() }) {
  if (!hub) return { sourceHubId: null, reason: 'NO_MAJOR_IN_ZONE' };

  const role = hubRole(hub);
  if (role === 'major') return { sourceHubId: null, reason: 'DESTINATION_IS_MAJOR' };

  if (role === 'satellite') {
    const parent = hub.parentHubId ? hubsById.get(String(hub.parentHubId)) : null;
    if (!parent || hubRole(parent) !== 'major') {
      return { sourceHubId: null, reason: 'NO_MAJOR_IN_ZONE' };
    }
    return { sourceHubId: String(parent._id), reason: null };
  }

  if (!hub.networkZoneId) return { sourceHubId: null, reason: 'NO_MAJOR_IN_ZONE' };
  const major = [...hubsById.values()].find(
    (candidate) =>
      hubRole(candidate) === 'major' &&
      candidate.networkZoneId &&
      String(candidate.networkZoneId) === String(hub.networkZoneId),
  );
  if (!major) return { sourceHubId: null, reason: 'NO_MAJOR_IN_ZONE' };
  return { sourceHubId: String(major._id), reason: null };
}

// One product's threshold is its reorder point; the shortfall is what would
// bring the destination back to the point. The quantity never exceeds what the
// source has available, nor one vehicle when the service has a capacity.
export function replenishmentQuantity({ reorderPointUnits, onHand, sourceOnHand, capacityUnits = null }) {
  if (!Number.isInteger(reorderPointUnits) || reorderPointUnits <= 0) return 0;
  if (!Number.isInteger(onHand) || onHand >= reorderPointUnits) return 0;
  if (!Number.isInteger(sourceOnHand) || sourceOnHand <= 0) return 0;
  const shortfall = reorderPointUnits - Math.max(onHand, 0);
  const cap = Number.isInteger(capacityUnits) && capacityUnits > 0 ? capacityUnits : shortfall;
  return Math.max(0, Math.min(shortfall, sourceOnHand, cap));
}

export function buildReplenishmentSuggestions({
  products = [],
  destinationAvailable = new Map(),
  sourceAvailable = new Map(),
  capacityUnits = null,
}) {
  const suggestions = [];
  let belowPoint = 0;

  for (const product of products) {
    const id = String(product._id ?? product.id);
    const point = product.reorderPointUnits;
    const onHand = destinationAvailable.get(id) ?? 0;
    const sourceOnHand = sourceAvailable.get(id) ?? 0;
    if (!Number.isInteger(point) || point <= 0 || onHand >= point) continue;
    belowPoint += 1;

    const quantity = replenishmentQuantity({
      reorderPointUnits: point,
      onHand,
      sourceOnHand,
      capacityUnits,
    });
    if (quantity === 0) continue;

    const shortfall = point - Math.max(onHand, 0);
    const cappedByCapacity =
      Number.isInteger(capacityUnits) &&
      capacityUnits > 0 &&
      quantity === capacityUnits &&
      capacityUnits < shortfall &&
      capacityUnits < sourceOnHand;

    suggestions.push({
      productId: id,
      sku: product.sku ?? null,
      productName: product.name ?? null,
      fromHubId: null,
      toHubId: null,
      quantity,
      reason: 'BELOW_REORDER_POINT',
      reorderPointUnits: product.reorderPointUnits,
      onHandAtDestination: onHand,
      onHandAtSource: sourceOnHand,
      cappedByCapacity,
    });
  }

  return { suggestions, belowPoint };
}
