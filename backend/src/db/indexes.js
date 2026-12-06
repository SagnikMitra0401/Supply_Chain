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

  await db.collection('hubs').createIndex({ organizationId: 1, name: 1 });
  await db.collection('hubs').createIndex({ location: '2dsphere' });
  await db.collection('hubs').createIndex({ organizationId: 1, tier: 1 });

  await db
    .collection('hubZones')
    .createIndex({ organizationId: 1, hubId: 1, name: 1 }, { unique: true });

  await db
    .collection('shipments')
    .createIndex({ organizationId: 1, mode: 1, referenceNormalized: 1 }, { unique: true });
  await db.collection('shipments').createIndex({ organizationId: 1, status: 1, updatedAt: -1 });
  await db.collection('shipments').createIndex({ organizationId: 1, carrierId: 1, status: 1 });
  await db.collection('shipments').createIndex({ organizationId: 1, mode: 1, createdAt: -1 });
  await db.collection('shipments').createIndex({ organizationId: 1, kind: 1, status: 1 });
  await db.collection('shipments').createIndex({ organizationId: 1, orderId: 1 });
  await db.collection('shipments').createIndex({ currentLocation: '2dsphere' });

  await db
    .collection('trackingEvents')
    .createIndex({ organizationId: 1, eventId: 1 }, { unique: true });
  await db
    .collection('trackingEvents')
    .createIndex({ organizationId: 1, shipmentId: 1, sequence: 1 }, { unique: true });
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
