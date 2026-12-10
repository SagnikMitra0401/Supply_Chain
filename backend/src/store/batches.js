import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

// A batch is physical stock identity, not a stock counter (ADR 0011). Its
// quantity is always folded from inventoryMovements.
export function createBatchStore(db) {
  const batches = db.collection('stockBatches');

  return {
    async findOrCreate(
      { session, organizationId, hubId, storageAreaId, productId, lotCode = null, serialCode = null, expiryAt = null, receivedAt = new Date() },
    ) {
      const organization = toObjectId(organizationId);
      const hub = toObjectId(hubId);
      const storageArea = toObjectId(storageAreaId);
      const product = toObjectId(productId);
      if (!organization || !hub || !storageArea || !product) {
        throw new ValidationError('A batch requires organization, hub, storage area and product ids.');
      }

      const identity = { organizationId: organization, hubId: hub, storageAreaId: storageArea, productId: product };
      if (serialCode) identity.serialCode = serialCode;
      else if (lotCode) identity.lotCode = lotCode;

      if (serialCode || lotCode) {
        const existing = await batches.findOne(identity, session ? { session } : {});
        if (existing) return existing;
      }

      const now = new Date();
      const document = {
        ...identity,
        lotCode: lotCode ?? null,
        serialCode: serialCode ?? null,
        expiryAt: expiryAt ?? null,
        receivedAt,
        status: 'available',
        createdAt: now,
        updatedAt: now,
      };

      try {
        const { insertedId } = await batches.insertOne(document, session ? { session } : {});
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new ValidationError('That serial code already exists in this organization.');
        }
        throw error;
      }
    },

    async findById({ organizationId, batchId, session }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(batchId);
      if (!organization || !id) return null;
      return batches.findOne({ _id: id, organizationId: organization }, session ? { session } : {});
    },

    async listByHub({ organizationId, hubId, limit = 200 }) {
      const organization = toObjectId(organizationId);
      const hub = toObjectId(hubId);
      if (!organization || !hub) return [];
      const capped = Math.min(Math.max(Number(limit) || 200, 1), 500);

      return batches
        .find({ organizationId: organization, hubId: hub })
        .sort({ expiryAt: 1, createdAt: 1 })
        .limit(capped)
        .toArray();
    },

    async listAvailable({ organizationId, productIds, session, now = new Date() }) {
      const organization = toObjectId(organizationId);
      const ids = (productIds ?? []).map(toObjectId).filter(Boolean);
      if (!organization || ids.length === 0) return [];

      return batches
        .find(
          {
            organizationId: organization,
            productId: { $in: ids },
            status: 'available',
            $or: [{ expiryAt: null }, { expiryAt: { $gt: now } }],
          },
          session ? { session } : {},
        )
        .toArray();
    },

    async setStatus({ organizationId, batchId, status, session }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(batchId);
      if (!organization || !id) return null;
      return batches.findOneAndUpdate(
        { _id: id, organizationId: organization },
        { $set: { status, updatedAt: new Date() } },
        { returnDocument: 'after', ...(session ? { session } : {}) },
      );
    },
  };
}
