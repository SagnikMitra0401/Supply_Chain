export async function ensureIndexes(db) {
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('organizations').createIndex({ status: 1 });

  await db
    .collection('memberships')
    .createIndex({ organizationId: 1, userId: 1 }, { unique: true });
  await db.collection('memberships').createIndex({ userId: 1, status: 1 });

  await db.collection('sessions').createIndex({ tokenHash: 1 }, { unique: true });
  await db.collection('sessions').createIndex({ userId: 1, revokedAt: 1 });
  await db.collection('sessions').createIndex({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 0 });

  await db.collection('carriers').createIndex({ organizationId: 1, name: 1 });

  // ADR 0023: customer accounts are organization-owned and code-unique. A portal
  // membership is scoped to exactly one account.
  await db
    .collection('customerAccounts')
    .createIndex({ organizationId: 1, codeNormalized: 1 }, { unique: true });
  await db.collection('memberships').createIndex({ organizationId: 1, customerAccountId: 1 });
  // C9: delivery sites are scoped to one account and one is the default.
  await db
    .collection('customerAccountAddresses')
    .createIndex({ organizationId: 1, customerAccountId: 1, isDefault: -1, createdAt: 1 });

  // Phase 3 catalogue. SKU is unique per organization (A1).
  await db.collection('products').createIndex({ organizationId: 1, sku: 1 }, { unique: true });
  await db.collection('products').createIndex({ organizationId: 1, categoryId: 1 });
  await db
    .collection('productCategories')
    .createIndex({ organizationId: 1, parentCategoryId: 1 });

  await db.collection('hubs').createIndex({ organizationId: 1, name: 1 });
  await db.collection('hubs').createIndex({ location: '2dsphere' });
  await db.collection('hubs').createIndex({ organizationId: 1, tier: 1 });

  // ADR 0020: one major hub per network zone, and one zone per hub.
  await db.collection('networkZones').createIndex({ organizationId: 1, name: 1 }, { unique: true });
  // N7a: a zone boundary is optional; the 2dsphere index serves containment
  // queries once boundaries become common.
  await db.collection('networkZones').createIndex({ boundary: '2dsphere' });
  // One index only: MongoDB rejects a second index with the same key pattern but
  // different options, and this partial unique index also serves zone lookups.
  await db.collection('hubs').createIndex(
    { organizationId: 1, networkZoneId: 1 },
    {
      name: 'network_one_major_per_zone',
      unique: true,
      partialFilterExpression: { networkRole: 'major', networkZoneId: { $type: 'objectId' } },
    },
  );

  // ADR 0021: transport services are organization-owned and code-unique.
  await db
    .collection('transportServices')
    .createIndex({ organizationId: 1, code: 1 }, { unique: true });

  // ADR 0019: storage areas belong to the organization; hubStorageAreas is a membership link.
  await db.collection('storageAreas').createIndex({ organizationId: 1, name: 1 }, { unique: true });
  await db
    .collection('hubStorageAreas')
    .createIndex({ organizationId: 1, hubId: 1, storageAreaId: 1 }, { unique: true });
  await db.collection('hubStorageAreas').createIndex({ organizationId: 1, storageAreaId: 1 });

  // ADR 0011: the append-only ledger. Indexes follow the documented fold and
  // storage-area occupancy query patterns.
  await db
    .collection('inventoryMovements')
    .createIndex({ organizationId: 1, mode: 1, hubId: 1, productId: 1, createdAt: 1 });
  await db
    .collection('inventoryMovements')
    .createIndex({ organizationId: 1, mode: 1, batchId: 1, createdAt: 1 });
  await db
    .collection('inventoryMovements')
    .createIndex({ organizationId: 1, mode: 1, storageAreaId: 1, createdAt: 1 });
    await db.collection('inventoryMovements').createIndex({ organizationId: 1, type: 1, occurredAt: 1 });

  // Phase 3 batches, orders and allocations. FEFO reads expiry first; serial
  // uniqueness applies only when a serial is actually present.
  await db
    .collection('stockBatches')
    .createIndex({ organizationId: 1, hubId: 1, productId: 1, expiryAt: 1 });
  await db
    .collection('stockBatches')
    .createIndex({ organizationId: 1, productId: 1, lotCode: 1 });
  await db.collection('stockBatches').createIndex(
    { organizationId: 1, serialCode: 1 },
    { unique: true, partialFilterExpression: { serialCode: { $type: 'string' } } },
  );

  // C7: one server-side cart per customer account and mode, versioned.
  await db
    .collection('carts')
    .createIndex(
      { organizationId: 1, customerAccountId: 1, mode: 1 },
      { unique: true },
    );

  await db
    .collection('customerOrders')
    .createIndex({ organizationId: 1, referenceNormalized: 1 }, { unique: true });
  // C11: the customer-facing number is unique per organization. Orders made
  // before the backfill have no number yet, so the index skips missing ones.
  await db.collection('customerOrders').createIndex(
    { organizationId: 1, orderNumber: 1 },
    { unique: true, partialFilterExpression: { orderNumber: { $type: 'string' } } },
  );
  await db
    .collection('customerOrders')
    .createIndex({ organizationId: 1, status: 1, createdAt: -1 });
  // Portal reads are always scoped to one customer account.
  await db
    .collection('customerOrders')
    .createIndex({ organizationId: 1, customerAccountId: 1, createdAt: -1 });
  await db.collection('orderLines').createIndex({ organizationId: 1, orderId: 1 });
  // ADR 0022 / N5: the ordered hop plan for an order. `sequence` is unique per
  // order, and every transfer leg points back to the plan that released it.
  await db
    .collection('orderLegPlans')
    .createIndex({ organizationId: 1, orderId: 1, sequence: 1 }, { unique: true });
  await db.collection('orderLegPlans').createIndex({ organizationId: 1, shipmentId: 1 });
  await db.collection('allocations').createIndex({ organizationId: 1, orderId: 1 });
  await db
    .collection('allocations')
    .createIndex({ organizationId: 1, batchId: 1, status: 1 });
  await db
    .collection('allocations')
    .createIndex({ organizationId: 1, status: 1, reservedUntil: 1 });
  await db.collection('stockLevels').createIndex(
    { organizationId: 1, mode: 1, hubId: 1, storageAreaId: 1, productId: 1, batchId: 1 },
    { unique: true },
  );

  await db
    .collection('shipments')
    .createIndex({ organizationId: 1, mode: 1, referenceNormalized: 1 }, { unique: true });
  await db.collection('shipments').createIndex({ organizationId: 1, status: 1, updatedAt: -1 });
  await db.collection('shipments').createIndex({ organizationId: 1, carrierId: 1, status: 1 });
  await db.collection('shipments').createIndex({ organizationId: 1, mode: 1, createdAt: -1 });
  await db.collection('shipments').createIndex({ organizationId: 1, kind: 1, status: 1 });
  await db.collection('shipments').createIndex({ organizationId: 1, orderId: 1 });
  // I2: stock transfer legs point back at their transfer for listing and receipt.
  await db.collection('shipments').createIndex({ organizationId: 1, stockTransferId: 1 });
  await db.collection('shipments').createIndex({ currentLocation: '2dsphere' });

  // I2 / ADR 0026: stock transfers restock hubs along the hierarchy. One
  // product per transfer; the reference is unique per organization and mode.
  await db
    .collection('stockTransfers')
    .createIndex({ organizationId: 1, mode: 1, referenceNormalized: 1 }, { unique: true });
  await db
    .collection('stockTransfers')
    .createIndex({ organizationId: 1, mode: 1, createdAt: -1 });
  await db
    .collection('stockTransfers')
    .createIndex({ organizationId: 1, 'hops.fromHubId': 1, 'hops.toHubId': 1 });

  await db
    .collection('trackingEvents')
    .createIndex({ organizationId: 1, eventId: 1 }, { unique: true });
  // Fulfillment events carry no shipmentId. A partial unique index keeps the
  // per-shipment sequence invariant while allowing many order/inventory events
  // (which all use sequence 0 and a null shipmentId) in one organization.
  await ensureShipmentSequenceIndex(db);
  await db
    .collection('trackingEvents')
    .createIndex({ organizationId: 1, shipmentId: 1, occurredAt: 1 });
  await db.collection('trackingEvents').createIndex({ organizationId: 1, receivedAt: 1 });
  await db.collection('trackingEvents').createIndex({ organizationId: 1, idempotencyKey: 1 });

  await db
    .collection('outbox')
    .createIndex({ organizationId: 1, eventId: 1, topic: 1 }, { unique: true });
  await db.collection('outbox').createIndex({ status: 1, nextAttemptAt: 1, createdAt: 1 });

  await db
    .collection('auditLogs')
    .createIndex({ organizationId: 1, resourceType: 1, resourceId: 1, occurredAt: 1 });
}

async function ensureShipmentSequenceIndex(db) {
  const events = db.collection('trackingEvents');
  const key = { organizationId: 1, shipmentId: 1, sequence: 1 };
  const options = {
    unique: true,
    partialFilterExpression: { shipmentId: { $type: 'objectId' } },
  };

  try {
    await events.createIndex(key, options);
  } catch (error) {
    if (error?.code !== 85 && error?.code !== 86) throw error;
    // A database created before fulfillment events existed has the old
    // non-partial index. Replace it once; the partial index is strictly safer
    // for shipment rows and permits order/inventory events without a shipment.
    await events.dropIndex('organizationId_1_shipmentId_1_sequence_1').catch(() => {});
    await events.createIndex(key, options);
  }
}
