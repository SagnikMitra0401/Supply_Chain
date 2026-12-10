import { HttpError } from '../auth/httpError.js';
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
      const zone = toObjectId(movement.storageAreaId);
      const product = toObjectId(movement.productId);
      const batch = toObjectId(movement.batchId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      if (!hub) throw new ValidationError('hubId is invalid.');
      if (!zone) throw new ValidationError('storageAreaId is invalid.');
      if (!product) throw new ValidationError('productId is invalid.');
      if (!batch) throw new ValidationError('batchId is invalid.');

      const now = new Date();
      const document = {
        organizationId: organization,
        mode: movement.mode,
        hubId: hub,
        storageAreaId: zone,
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

      // Enforce the ledger invariant before the write, inside the caller's
      // transaction. A reservation or allocation that would make the batch
      // available negative is rejected, never clamped (FR-FUL-06). The session
      // must go on `find`, not `toArray`: only a cursor opened with the session
      // sees movements this transaction has already written.
      const priorRows = await movements
        .find({ organizationId: organization, mode: document.mode, batchId: batch }, sessionOptions(session))
        .sort({ createdAt: 1, _id: 1 })
        .toArray();
      const projected = foldMovements([...priorRows, document]);
      if (projected.available < 0) {
        throw new HttpError(
          409,
          'INSUFFICIENT_STOCK',
          'This movement would make available stock negative.',
        );
      }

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
        .find({ organizationId: organization, mode, batchId: batch }, sessionOptions(session))
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      return foldMovements(rows);
    },

    // Pooled zone occupancy (ADR 0014, ADR 0019): onHand for every batch that
    // sits in this zone. A zone can be shared by several hubs, so occupancy is
    // measured across all hubs in it, which is the physical truth of shared
    // space. `hubId` narrows it to a single hub when detaching one.
    async storageAreaOccupancy({ organizationId, mode = 'live', hubId, storageAreaId, session }) {
      const organization = toObjectId(organizationId);
      const zone = toObjectId(storageAreaId);
      if (!organization || !zone) return 0;

      const filter = { organizationId: organization, mode, storageAreaId: zone };
      if (hubId !== undefined && hubId !== null) {
        const hub = toObjectId(hubId);
        if (!hub) return 0;
        filter.hubId = hub;
      }

      const rows = await movements
        .find(filter, sessionOptions(session))
        .sort({ createdAt: 1, _id: 1 })
        .toArray();

      // Quarantined returns are physically present even though the fold keeps
      // them out of on-hand (they are not promiseable). Capacity measures space,
      // so include them here.
      const quarantined = rows
        .filter((row) => row.type === 'return_quarantine')
        .reduce((total, row) => total + Number(row.quantity || 0), 0);

      return foldMovements(rows).onHand + quarantined;
    },
  };
}

function sessionOptions(session) {
  return session ? { session } : {};
}
