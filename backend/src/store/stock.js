import { HttpError } from '../auth/httpError.js';
import { validateReceiptInput, validateWriteOffInput } from '../domain/inventory.js';
import { foldByKey } from '../domain/stockFold.js';
import { ValidationError } from '../domain/validation.js';
import { withTransaction } from '../db/transaction.js';
import { appendDomainEvent } from '../events/domainEvent.js';
import { toObjectId } from '../lib/ids.js';
import { createBatchStore } from './batches.js';
import { createInventoryStore } from './inventory.js';
import { createProductStore } from './products.js';

export function createStockStore(db) {
  const inventory = createInventoryStore(db);
  const batches = createBatchStore(db);
  const products = createProductStore(db);
  const storageAreasCollection = db.collection('storageAreas');
  const hubStorageAreas = db.collection('hubStorageAreas');
  const stockLevels = db.collection('stockLevels');

  return {
    async receive({ organizationId, input, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateReceiptInput(input);
      const now = new Date();

      return withTransaction(db, async (session) => {
        // A ClientSession is not safe for concurrent operations, so these reads
        // are deliberately sequential inside the transaction.
        const product = await products.findById({
          organizationId,
          productId: fields.productId,
        });
        const storageArea = await storageAreasCollection.findOne(
          { _id: fields.storageAreaId, organizationId: organization },
          { session },
        );
        const membership = await hubStorageAreas.findOne(
          {
            organizationId: organization,
            hubId: fields.hubId,
            storageAreaId: fields.storageAreaId,
          },
          { session },
        );

        if (!product || product.status !== 'active') {
          throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.');
        }
        if (!storageArea) throw new HttpError(404, 'STORAGE_AREA_NOT_FOUND', 'Storage area was not found.');
        if (!membership) {
          throw new HttpError(
            409,
            'HUB_NOT_IN_ZONE',
            'The hub must join the storage area before stock can be received into it.',
          );
        }
        if (product.serialised && !fields.serialCode) {
          throw new ValidationError('serialCode is required for a serialised product.');
        }
        if (fields.expiryAt && fields.expiryAt.getTime() <= now.getTime()) {
          throw new ValidationError('expiryAt must be in the future.');
        }

        const occupancy = await inventory.storageAreaOccupancy({
          organizationId,
          mode: fields.mode,
          storageAreaId: fields.storageAreaId,
          session,
        });
        if (
          Number.isInteger(storageArea.capacityUnits) &&
          occupancy + fields.quantity > storageArea.capacityUnits
        ) {
          throw new HttpError(
            409,
            'ZONE_CAPACITY_EXCEEDED',
            `This receipt would exceed the storage area capacity of ${storageArea.capacityUnits} units.`,
          );
        }
        // Touch the storage area inside the transaction. Receipts into the same area
        // then conflict on this document and one retries after the other's
        // movement is visible, so concurrent receipts cannot overshoot capacity.
        await storageAreasCollection.updateOne(
          { _id: fields.storageAreaId, organizationId },
          { $set: { updatedAt: now } },
          { session },
        );

        const batch = await batches.findOrCreate({
          session,
          organizationId,
          hubId: fields.hubId,
          storageAreaId: fields.storageAreaId,
          productId: fields.productId,
          lotCode: fields.lotCode,
          serialCode: fields.serialCode,
          expiryAt: fields.expiryAt,
          receivedAt: now,
        });

        const movement = await inventory.appendMovement({
          session,
          movement: {
            organizationId,
            mode: fields.mode,
            hubId: fields.hubId,
            storageAreaId: fields.storageAreaId,
            productId: fields.productId,
            batchId: batch._id,
            type: 'receipt',
            quantity: fields.quantity,
            refType: 'receipt',
            actorId,
            correlationId,
            occurredAt: now,
            effectiveAt: now,
          },
        });

        await appendDomainEvent(session, {
          organizationId,
          eventType: 'inventory.received',
          mode: fields.mode,
          actorId,
          occurredAt: now,
          payload: {
            hubId: String(fields.hubId),
            storageAreaId: String(fields.storageAreaId),
            productId: String(fields.productId),
            batchId: String(batch._id),
            quantity: fields.quantity,
            movementId: String(movement._id),
          },
        });

        const fold = await inventory.foldBatch({
          organizationId,
          mode: fields.mode,
          batchId: batch._id,
          session,
        });

        return { batch, movement, product, storageArea, fold, asOf: now };
      });
    },

    async writeOff({ organizationId, input, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateWriteOffInput(input);
      const now = new Date();

      return withTransaction(db, async (session) => {
        const batch = await batches.findById({
          organizationId,
          batchId: fields.batchId,
          session,
        });
        if (!batch) throw new HttpError(404, 'BATCH_NOT_FOUND', 'Batch was not found.');

        const fold = await inventory.foldBatch({
          organizationId,
          mode: fields.mode,
          batchId: fields.batchId,
          session,
        });
        if (fields.quantity > fold.onHand) {
          throw new HttpError(
            409,
            'WRITE_OFF_EXCEEDS_STOCK',
            'The write-off quantity is greater than the batch on-hand quantity.',
          );
        }

        const movement = await inventory.appendMovement({
          session,
          movement: {
            organizationId,
            mode: fields.mode,
            hubId: batch.hubId,
            storageAreaId: batch.storageAreaId,
            productId: batch.productId,
            batchId: batch._id,
            type: 'write_off',
            quantity: fields.quantity,
            reason: fields.reason,
            refType: 'write_off',
            actorId,
            correlationId,
            occurredAt: now,
            effectiveAt: now,
          },
        });

        if (fold.onHand - fields.quantity <= 0) {
          await batches.setStatus({
            organizationId,
            batchId: batch._id,
            status: 'written_off',
            session,
          });
        }

        await appendDomainEvent(session, {
          organizationId,
          eventType: 'inventory.written_off',
          mode: fields.mode,
          actorId,
          occurredAt: now,
          payload: {
            batchId: String(batch._id),
            quantity: fields.quantity,
            reason: fields.reason,
            movementId: String(movement._id),
          },
        });

        return { batch, movement, fold, asOf: now };
      });
    },

    async stockByHub({ organizationId, hubId, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      const hub = toObjectId(hubId);
      if (!organization || !hub) return [];

      const [rows, batchRows, productRows, storageAreaRows] = await Promise.all([
        inventory.listMovements({ organizationId, mode, hubId }),
        batches.listByHub({ organizationId, hubId, limit: 500 }),
        products.list({ organizationId, limit: 500 }),
        storageAreasCollection.find({ organizationId: organization }).toArray(),
      ]);

      const batchById = new Map(batchRows.map((batch) => [String(batch._id), batch]));
      const productById = new Map(productRows.map((product) => [String(product._id), product]));
      const storageAreaById = new Map(storageAreaRows.map((storageArea) => [String(storageArea._id), storageArea]));
      const levels = foldByKey(rows).filter((level) => String(level.hubId) === String(hub));
      const occupancyByZone = new Map();

      for (const level of levels) {
        const key = String(level.storageAreaId);
        if (!occupancyByZone.has(key)) {
          occupancyByZone.set(
            key,
            await inventory.storageAreaOccupancy({ organizationId, mode, storageAreaId: level.storageAreaId }),
          );
        }
      }

      return levels.map((level) => {
        const batch = batchById.get(String(level.batchId));
        const product = productById.get(String(level.productId));
        const storageArea = storageAreaById.get(String(level.storageAreaId));
        const occupancy = occupancyByZone.get(String(level.storageAreaId)) ?? 0;

        return {
          ...level,
          batchStatus: batch?.status ?? 'available',
          lotCode: batch?.lotCode ?? null,
          serialCode: batch?.serialCode ?? null,
          expiryAt: batch?.expiryAt ?? null,
          productName: product?.name ?? null,
          sku: product?.sku ?? null,
          storageAreaName: storageArea?.name ?? null,
          capacityUnits: Number.isInteger(storageArea?.capacityUnits) ? storageArea.capacityUnits : null,
          occupancy,
          asOf: new Date(),
        };
      });
    },

    async listBatchesByHub({ organizationId, hubId, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      const rows = await batches.listByHub({ organizationId, hubId, limit: 500 });
      const products = await products.list({ organizationId, limit: 500 });
      const productById = new Map(products.map((product) => [String(product._id), product]));

      return Promise.all(
        rows.map(async (batch) => {
          const fold = await inventory.foldBatch({
            organizationId,
            mode,
            batchId: batch._id,
          });
          return {
            ...batch,
            quantity: fold.onHand,
            reserved: fold.reserved,
            available: fold.available,
            productName: productById.get(String(batch.productId))?.name ?? null,
            sku: productById.get(String(batch.productId))?.sku ?? null,
          };
        }),
      );
    },

    async rebuildStockLevels({ organizationId, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      if (!organization) return { rebuilt: 0 };

      const rows = await inventory.listMovements({ organizationId, mode });
      const levels = foldByKey(rows);
      const now = new Date();

      for (const level of levels) {
        await stockLevels.updateOne(
          {
            organizationId: organization,
            mode,
            hubId: level.hubId,
            storageAreaId: level.storageAreaId,
            productId: level.productId,
            batchId: level.batchId,
          },
          {
            $set: {
              organizationId: organization,
              mode,
              hubId: level.hubId,
              storageAreaId: level.storageAreaId,
              productId: level.productId,
              batchId: level.batchId,
              onHand: level.onHand,
              reserved: level.reserved,
              allocated: level.allocated,
              available: level.available,
              asOf: now,
            },
          },
          { upsert: true },
        );
      }

      return { rebuilt: levels.length, asOf: now };
    },
  };
}
