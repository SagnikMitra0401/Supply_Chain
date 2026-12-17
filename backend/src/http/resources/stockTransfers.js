function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toId(value) {
  return value ? String(value) : null;
}

// I2: the stock transfer resource. `legs` are the real shipment records the
// transfer created, so the same rows appear on the Shipments map and list.
export function toStockTransferResource(transfer) {
  return {
    id: String(transfer._id),
    reference: transfer.reference,
    mode: transfer.mode,
    status: transfer.status,
    productId: String(transfer.productId),
    sku: transfer.sku ?? null,
    productName: transfer.productName ?? null,
    unit: transfer.unit ?? null,
    quantity: transfer.quantity,
    fromHubId: String(transfer.fromHubId),
    fromHubName: transfer.fromHubName ?? null,
    toHubId: String(transfer.toHubId),
    toHubName: transfer.toHubName ?? null,
    transportServiceId: toId(transfer.transportServiceId),
    suggestionBasis: transfer.suggestionBasis ?? null,
    currentHopIndex: transfer.currentHopIndex ?? 0,
    hops: (transfer.hopSummaries ?? []).map((hop, index) => ({
      index: hop.index ?? index,
      fromHubId: String(hop.fromHubId),
      fromHubName: hop.fromHubName ?? null,
      toHubId: String(hop.toHubId),
      toHubName: hop.toHubName ?? null,
      status: hop.status,
      shipmentIds: (hop.shipmentIds ?? []).map(String),
      receivedAt: isoOrNull(hop.receivedAt),
    })),
    legs: (transfer.legs ?? []).map((leg) => ({
      id: String(leg._id),
      reference: leg.reference,
      status: leg.status,
      hopIndex: leg.hopIndex ?? 0,
      partIndex: leg.partIndex ?? null,
      partCount: leg.partCount ?? null,
      quantity: leg.quantity ?? null,
      fromHubId: toId(leg.fromHubId),
      toHubId: toId(leg.toHubId),
      expectedDeliveryAt: isoOrNull(leg.expectedDeliveryAt),
      deliveredAt: isoOrNull(leg.deliveredAt),
      createdAt: isoOrNull(leg.createdAt),
    })),
    createdBy: toId(transfer.createdBy),
    createdAt: isoOrNull(transfer.createdAt),
    updatedAt: isoOrNull(transfer.updatedAt),
    receivedAt: isoOrNull(transfer.receivedAt),
  };
}
