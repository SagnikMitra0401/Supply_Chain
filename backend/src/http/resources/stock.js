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
