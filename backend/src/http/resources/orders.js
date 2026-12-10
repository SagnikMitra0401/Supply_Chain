function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}


export function toOrderResource(order) {
  return {
    id: String(order._id),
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
