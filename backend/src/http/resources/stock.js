function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toStockLevelResource(level) {
  return {
    hubId: String(level.hubId),
    storageAreaId: String(level.storageAreaId),
    storageAreaName: level.storageAreaName ?? null,
    productId: String(level.productId),
    productName: level.productName ?? null,
    sku: level.sku ?? null,
    batchId: String(level.batchId),
    lotCode: level.lotCode ?? null,
    serialCode: level.serialCode ?? null,
    expiryAt: isoOrNull(level.expiryAt),
    batchStatus: level.batchStatus ?? 'available',
    onHand: level.onHand,
    reserved: level.reserved,
    allocated: level.allocated,
    available: level.available,
    capacityUnits: level.capacityUnits ?? null,
    occupancy: level.occupancy ?? 0,
    uncapped: !Number.isInteger(level.capacityUnits),
    asOf: isoOrNull(level.asOf),
    mode: level.mode,
  };
}

export function toStockMovementResource(movement) {
  return {
    id: String(movement._id),
    type: movement.type,
    direction: movement.direction ?? null,
    quantity: movement.quantity,
    reason: movement.reason ?? null,
    productId: String(movement.productId),
    sku: movement.sku ?? null,
    productName: movement.productName ?? null,
    batchId: String(movement.batchId),
    lotCode: movement.lotCode ?? null,
    serialCode: movement.serialCode ?? null,
    storageAreaId: String(movement.storageAreaId),
    storageAreaName: movement.storageAreaName ?? null,
    refType: movement.refType ?? null,
    refId: movement.refId ? String(movement.refId) : null,
    occurredAt: isoOrNull(movement.occurredAt),
    createdAt: isoOrNull(movement.createdAt),
  };
}

// I1: the network stock overview. Ids are strings and every total is the
// server's own fold; the client never adds stock up from stored counters.
export function toNetworkStockOverviewResource(overview, mode) {
  const hubSummary = (hub) => ({
    id: String(hub.id),
    name: hub.name,
    role: hub.role,
    zoneId: hub.zoneId ? String(hub.zoneId) : null,
    zoneName: hub.zoneName ?? null,
    onHand: hub.onHand,
    available: hub.available,
    lowStockCount: hub.lowStockCount,
    stockLines: hub.stockLines,
    inTransitUnits: hub.inTransitUnits,
  });

  return {
    mode,
    asOf: isoOrNull(overview.asOf),
    totals: { ...overview.totals },
    zones: (overview.zones ?? []).map((zone) => ({
      id: String(zone.id),
      name: zone.name,
      hubs: (zone.hubs ?? []).map(hubSummary),
      totals: { ...zone.totals },
    })),
    unassigned: (overview.unassigned ?? []).map(hubSummary),
    products: (overview.products ?? []).map((product) => ({
      id: String(product.id),
      sku: product.sku ?? null,
      name: product.name ?? null,
      unit: product.unit ?? null,
      reorderPointUnits: product.reorderPointUnits ?? null,
      totalOnHand: product.totalOnHand,
      totalAvailable: product.totalAvailable,
      hubs: (product.hubs ?? []).map((cell) => ({
        hubId: String(cell.hubId),
        onHand: cell.onHand,
        reserved: cell.reserved,
        allocated: cell.allocated,
        available: cell.available,
        stocked: Boolean(cell.stocked),
        low: Boolean(cell.low),
        reorderPointUnits: cell.reorderPointUnits ?? null,
        inTransitUnits: cell.inTransitUnits ?? 0,
      })),
    })),
  };
}

export function toBatchResource(batch) {
  return {
    id: String(batch._id),
    hubId: String(batch.hubId),
    storageAreaId: String(batch.storageAreaId),
    productId: String(batch.productId),
    productName: batch.productName ?? null,
    sku: batch.sku ?? null,
    lotCode: batch.lotCode ?? null,
    serialCode: batch.serialCode ?? null,
    quantity: batch.quantity ?? 0,
    reserved: batch.reserved ?? 0,
    available: batch.available ?? 0,
    expiryAt: isoOrNull(batch.expiryAt),
    receivedAt: isoOrNull(batch.receivedAt),
    status: batch.status,
    createdAt: isoOrNull(batch.createdAt),
    updatedAt: isoOrNull(batch.updatedAt),
  };
}
