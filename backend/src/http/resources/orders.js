import { cancellationLabel } from '../../domain/cancellation.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}


// N8: the planned hub chain, read-only. Hops stay in plan order and name each
// hub with its geographic zone, so a cross-zone hand-off is readable.
export function toRoutePlanResource(plan) {
  return {
    orderId: plan.orderId,
    zoneBasis: plan.zoneBasis ?? null,
    reason: plan.reason ?? null,
    message: plan.message ?? null,
    hops: (plan.hops ?? []).map((hop) => ({
      sequence: hop.sequence,
      hopIndex: hop.hopIndex,
      hopCount: hop.hopCount,
      kind: hop.kind,
      quantity: hop.quantity,
      productId: String(hop.productId),
      allocationId: String(hop.allocationId),
      fromHub: hop.fromHub,
      toHub: hop.toHub,
      status: hop.status,
    })),
  };
}

export function toOrderResource(order) {
  return {
    id: String(order._id),
    // C11: the customer-facing number, next to the operator reference.
    orderNumber: order.orderNumber ?? null,
    reference: order.reference,
    destination: {
      point: order.destination?.point ?? null,
      label: order.destination?.label ?? null,
    },
    requestedDeliveryFrom: isoOrNull(order.requestedDeliveryFrom),
    requestedDeliveryTo: isoOrNull(order.requestedDeliveryTo),
    status: order.status,
    mode: order.mode,
    serviceLevel: order.serviceLevel ?? 'standard',
    transportServiceId: order.transportServiceId
      ? String(order.transportServiceId)
      : null,
    progress: order.progress ?? null,
    // ADR 0023: who placed the order and whether a planner has accepted it.
    customerAccountId: order.customerAccountId ? String(order.customerAccountId) : null,
    // C9: the saved site the order was placed for, copied at placement.
    customerAddressId: order.customerAddressId ? String(order.customerAddressId) : null,
    deliveryAddress: order.deliveryAddress
      ? { label: order.deliveryAddress.label ?? null }
      : null,
    customerReference: order.customerReference ?? null,
    placedVia: order.placedVia ?? 'operator',
    // C14: why an order stopped, readable without the audit log.
    cancellation: order.cancellation
      ? {
          reasonCode: order.cancellation.reasonCode ?? null,
          reasonLabel: cancellationLabel(order.cancellation.reasonCode),
          note: order.cancellation.note ?? null,
          by: order.cancellation.by ? String(order.cancellation.by) : null,
          at: isoOrNull(order.cancellation.at),
        }
      : null,
    acceptance: order.acceptance
      ? {
          state: order.acceptance.state,
          at: isoOrNull(order.acceptance.at),
          by: order.acceptance.by ? String(order.acceptance.by) : null,
          reason: order.acceptance.reason ?? null,
        }
      : { state: 'accepted', at: null, by: null, reason: null },
    lines: (order.lines ?? []).map((line) => ({
      id: String(line._id),
      productId: String(line.productId),
      productName: line.productName ?? null,
      sku: line.sku ?? null,
      quantity: line.quantity,
      allocatedQuantity: line.allocatedQuantity ?? 0,
    })),
    // Legs carry their map context so the order's map can plot them: origin,
    // destination and the operator-reported start position.
    shipments: (order.shipments ?? []).map((shipment) => ({
      id: String(shipment.id ?? shipment._id),
      reference: shipment.reference,
      kind: shipment.kind,
      status: shipment.status,
      mode: shipment.mode,
      fromHubId: shipment.fromHubId ? String(shipment.fromHubId) : null,
      toHubId: shipment.toHubId ? String(shipment.toHubId) : null,
      // Workstream N4: a hop larger than the service's capacity leaves as parts.
      legPlanId: shipment.legPlanId ? String(shipment.legPlanId) : null,
      partIndex: shipment.partIndex ?? null,
      partCount: shipment.partCount ?? null,
      quantity: shipment.quantity ?? null,
      serviceLevel: shipment.serviceLevel ?? null,
      expectedDeliveryAt: isoOrNull(shipment.expectedDeliveryAt),
      deliveredAt: isoOrNull(shipment.deliveredAt),
      origin: shipment.origin ?? null,
      destination: shipment.destination ?? null,
      currentLocation: shipment.currentLocation
        ? {
            point: shipment.currentLocation,
            type: shipment.locationType ?? 'unknown',
            observedAt: isoOrNull(shipment.locationObservedAt),
          }
        : null,
    })),
    allocations: (order.allocations ?? []).map((allocation) => ({
      id: String(allocation._id),
      orderLineId: String(allocation.orderLineId),
      hubId: String(allocation.hubId),
      storageAreaId: String(allocation.storageAreaId),
      productId: String(allocation.productId),
      batchId: String(allocation.batchId),
      quantity: allocation.quantity,
      status: allocation.status,
      score: allocation.score,
      reason: allocation.reason,
      reservedUntil: isoOrNull(allocation.reservedUntil),
    })),
    createdAt: isoOrNull(order.createdAt),
    updatedAt: isoOrNull(order.updatedAt),
  };
}
