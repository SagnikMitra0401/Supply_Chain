import { ValidationError } from '../domain/validation.js';
import { directionFor, validateMovementInput } from '../domain/inventory.js';
import { foldMovements } from '../domain/stockFold.js';
import { toObjectId } from '../lib/ids.js';

export function createInventoryStore(db) {
  const movements = db.collection('inventoryMovements');

  return {
    // Appends one movement. Never updates or deletes an existing row: a mistake
    // is corrected with a compensating movement (ADR 0011).
    async appendMovement({ session, movement }) {
      const fields = validateMovementInput(movement);
      const organization = toObjectId(movement.organizationId);
      const hub = toObjectId(movement.hubId);
      const product = toObjectId(movement.productId);
      const batch = toObjectId(movement.batchId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      if (!hub) throw new ValidationError('hubId is invalid.');
      if (!product) throw new ValidationError('productId is invalid.');
      if (!batch) throw new ValidationError('batchId is invalid.');

      const now = new Date();
      const document = {
        organizationId: organization,
        mode: movement.mode,
        hubId: hub,
        zoneName: movement.zoneName,
        productId: product,
        batchId: batch,
        type: fields.type,
        quantity: fields.quantity,
        direction: directionFor(fields.type),
        refType: movement.refType ?? null,
        refId: movement.refId ? toObjectId(movement.refId) : null,
        reason: fields.reason,
        actorId: movement.actorId ? toObjectId(movement.actorId) : null,
        correlationId: movement.correlationId ?? null,
        effectiveAt: movement.effectiveAt ?? now,
        occurredAt: movement.occurredAt ?? now,
        createdAt: now,
      };

      const { insertedId } = await movements.insertOne(document, session ? { session } : {});
      return { ...document, _id: insertedId };
    },

    async listMovements({ organizationId, mode = 'live', hubId, productId, batchId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];

      const filter = { organizationId: organization, mode };
      if (hubId) {
        const hub = toObjectId(hubId);
        if (!hub) return [];
        filter.hubId = hub;
      }
      if (productId) {
        const product = toObjectId(productId);
        if (!product) return [];
        filter.productId = product;
      }
      if (batchId) {
        const batch = toObjectId(batchId);
        if (!batch) return [];
        filter.batchId = batch;
      }

      return movements.find(filter).sort({ createdAt: 1, _id: 1 }).toArray();
    },

    // The authoritative stock number for one batch. Callers that need to reject
    // an oversell read this, then write inside a transaction so the read cannot
    // go stale between the check and the append.
    async foldBatch({ organizationId, mode = 'live', batchId, session }) {
      const organization = toObjectId(organizationId);
      const batch = toObjectId(batchId);
      if (!organization || !batch) return foldMovements([]);

      const rows = await movements
        .find({ organizationId: organization, mode, batchId: batch })
        .sort({ createdAt: 1, _id: 1 })
        .toArray(session ? { session } : {});

      return foldMovements(rows);
    },

    // Pooled zone occupancy (ADR 0014): onHand across every batch in a zone,
    // regardless of product. `excludeBatchId` lets a receipt from an existing
    // batch avoid counting itself twice when re-checking capacity.
    async zoneOccupancy({ organizationId, mode = 'live', hubId, zoneName, session }) {
      const organization = toObjectId(organizationId);
      const hub = toObjectId(hubId);
      if (!organization || !hub) return 0;

      const rows = await movements
        .find({ organizationId: organization, mode, hubId: hub, zoneName })
        .sort({ createdAt: 1, _id: 1 })
        .toArray(session ? { session } : {});

      return foldMovements(rows).onHand;
    },
  };
}
