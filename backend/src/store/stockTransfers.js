import { HttpError } from '../auth/httpError.js';
import { withTransaction } from '../db/transaction.js';
import { splitLegQuantities } from '../domain/legSplit.js';
import { normalizeReference } from '../domain/reference.js';
import {
  TRANSFER_ROUTE_MESSAGES,
  planStockTransferHops,
  validateStockTransferInput,
} from '../domain/stockTransfers.js';
import { ValidationError } from '../domain/validation.js';
import { appendDomainEvent } from '../events/domainEvent.js';
import { buildEnvelope } from '../events/envelope.js';
import { enqueueOutbox } from '../events/outbox.js';
import { insertEventOnce } from '../events/store.js';
import { toObjectId } from '../lib/ids.js';
import { createBatchStore } from './batches.js';
import { createInventoryStore } from './inventory.js';

// I2 / ADR 0026: executes a stock transfer along the hub hierarchy. The first
// hop leaves at creation (transfer_out + shipment legs), later hops are planned
// and released by the same receive gate that finishes an order transfer.
export function createStockTransferStore(db) {
  const stockTransfers = db.collection('stockTransfers');
  const shipments = db.collection('shipments');
  const hubs = db.collection('hubs');
  const products = db.collection('products');
  const storageAreas = db.collection('storageAreas');
  const hubStorageAreas = db.collection('hubStorageAreas');
  const transportServices = db.collection('transportServices');
  const inventory = createInventoryStore(db);
  const batches = createBatchStore(db);
  const collections = { inventory, shipments };

  const store = {
    async create({ organizationId, input, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateStockTransferInput(input);
      const now = new Date();
      const reference = await allocateReference(db, { organizationId: organization, now });

      const transferId = await withTransaction(db, async (session) => {
        // A ClientSession is not safe for concurrent operations: read one at a
        // time inside the transaction.
        const product = await products.findOne(
          { _id: fields.productId, organizationId: organization, status: 'active' },
          { session },
        );
        if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.');

        const hubRows = await hubs.find({ organizationId: organization }, { session }).toArray();
        const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
        const fromHub = hubById.get(String(fields.fromHubId));
        const toHub = hubById.get(String(fields.toHubId));
        if (!fromHub) throw new HttpError(404, 'HUB_NOT_FOUND', 'The source hub was not found.');
        if (!toHub) throw new HttpError(404, 'HUB_NOT_FOUND', 'The destination hub was not found.');

        const plan = planStockTransferHops({ fromHub, toHub, hubsById: hubById });
        if (!plan.ok) {
          throw new HttpError(409, plan.reason, TRANSFER_ROUTE_MESSAGES[plan.reason]);
        }

        const chainHubIds = new Set(
          plan.hops.flatMap((hop) => [hop.fromHubId, hop.toHubId]),
        );
        if ([...chainHubIds].some((hubId) => !hubById.get(hubId)?.location)) {
          throw new HttpError(
            409,
            'HUB_LOCATION_MISSING',
            'Every hub on the transfer route needs a map location.',
          );
        }

        let service = null;
        if (fields.transportServiceId) {
          service = await transportServices.findOne(
            {
              _id: fields.transportServiceId,
              organizationId: organization,
              active: { $ne: false },
            },
            { session },
          );
          if (!service) {
            throw new HttpError(
              404,
              'TRANSPORT_SERVICE_NOT_FOUND',
              'Transport service was not found.',
            );
          }
        }

        const storageZoneByHub = await firstStorageZoneByHub({
          db,
          organizationId: organization,
          session,
        });
        for (const hop of plan.hops) {
          if (!storageZoneByHub.has(hop.toHubId)) {
            const receivingHub = hubById.get(hop.toHubId);
            throw new HttpError(
              409,
              'HUB_STORAGE_REQUIRED',
              `${receivingHub?.name ?? 'The receiving hub'} has no storage area, so this stock cannot be booked in.`,
            );
          }
        }

        // FEFO: the batch that expires first leaves first, and never past its
        // expiry. Only stock physically at the source hub can leave it.
        const availableBatches = await batches.listAvailable({
          organizationId: organization,
          productIds: [fields.productId],
          session,
          now,
        });
        const sourceBatches = availableBatches
          .filter((batch) => String(batch.hubId) === String(fromHub._id))
          .sort(compareFefo);

        const sourceLoads = [];
        let remaining = fields.quantity;
        for (const batch of sourceBatches) {
          if (remaining <= 0) break;
          const fold = await inventory.foldBatch({
            organizationId: organization,
            mode: fields.mode,
            batchId: batch._id,
            session,
          });
          const take = Math.min(remaining, Math.max(0, fold.available));
          if (take <= 0) continue;
          sourceLoads.push({ batch, storageAreaId: batch.storageAreaId, quantity: take });
          remaining -= take;
        }
        if (remaining > 0) {
          throw new HttpError(
            409,
            'INSUFFICIENT_SOURCE_STOCK',
            'The source hub does not have enough available stock for this transfer.',
          );
        }

        // Touch the source storage areas inside the transaction. Concurrent
        // transfers from the same area then conflict on this write and retry
        // against the other transfer's transfer_out, so they cannot oversell.
        const touchedAreas = new Set(
          sourceLoads.map((load) => String(load.storageAreaId)),
        );
        for (const areaId of touchedAreas) {
          await storageAreas.updateOne(
            { _id: toObjectId(areaId), organizationId: organization },
            { $set: { updatedAt: now } },
            { session },
          );
        }

        const hops = plan.hops.map((hop, index) => ({
          index,
          fromHubId: toObjectId(hop.fromHubId),
          toHubId: toObjectId(hop.toHubId),
          fromStorageAreaId:
            index === 0
              ? sourceLoads[0].storageAreaId
              : (storageZoneByHub.get(hop.fromHubId) ?? null),
          toStorageAreaId: storageZoneByHub.get(hop.toHubId) ?? null,
          status: 'planned',
          shipmentIds: [],
          receivedAt: null,
        }));

        const document = {
          organizationId: organization,
          mode: fields.mode,
          reference,
          referenceNormalized: normalizeReference(reference),
          productId: fields.productId,
          quantity: fields.quantity,
          fromHubId: fields.fromHubId,
          toHubId: fields.toHubId,
          status: 'in_transit',
          currentHopIndex: 0,
          hops,
          transportServiceId: service ? service._id : null,
          suggestionBasis: fields.suggestionBasis,
          createdBy: actorId ? toObjectId(actorId) : null,
          createdAt: now,
          updatedAt: now,
          receivedAt: null,
        };
        const { insertedId } = await stockTransfers.insertOne(document, { session });
        const transfer = { ...document, _id: insertedId };

        // The owner's decision: the first hop leaves the source at creation.
        const firstHop = hops[0];
        const firstToHub = hubById.get(String(firstHop.toHubId));
        const created = await dispatchHop({
          session,
          organizationId: organization,
          transfer,
          hop: firstHop,
          hopIndex: 0,
          sources: sourceLoads.map((load) => ({
            batchId: load.batch._id,
            storageAreaId: load.storageAreaId,
            quantity: load.quantity,
          })),
          fromHub,
          toHub: firstToHub,
          service,
          actorId,
          correlationId,
          now,
          collections,
        });
        hops[0].status = 'in_transit';
        hops[0].shipmentIds = created.map((leg) => leg._id);

        await stockTransfers.updateOne(
          { _id: insertedId, organizationId: organization },
          { $set: { hops, updatedAt: now } },
          { session },
        );

        await appendDomainEvent(session, {
          organizationId: organization,
          eventType: 'inventory.transferred',
          mode: fields.mode,
          actorId,
          occurredAt: now,
          payload: {
            stockTransferId: String(insertedId),
            reference,
            direction: 'out',
            hopIndex: 0,
            fromHubId: String(fromHub._id),
            toHubId: String(firstHop.toHubId),
            productId: String(fields.productId),
            quantity: fields.quantity,
            shipmentIds: created.map((leg) => String(leg._id)),
          },
        });

        return insertedId;
      });

      return this.findById({ organizationId, transferId });
    },

    async findById({ organizationId, transferId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(transferId);
      if (!organization || !id) return null;
      const row = await stockTransfers.findOne({ _id: id, organizationId: organization });
      if (!row) return null;
      const [hydrated] = await hydrateTransfers({
        organizationId: organization,
        rows: [row],
        hubs,
        products,
        shipments,
      });
      return hydrated;
    },

    async list({ organizationId, hubId = null, mode = 'live', limit = 50 }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      const filter = { organizationId: organization, mode };
      if (hubId) {
        const hub = toObjectId(hubId);
        if (!hub) return [];
        filter.$or = [{ 'hops.fromHubId': hub }, { 'hops.toHubId': hub }];
      }
      const capped = Math.min(Math.max(Number(limit) || 50, 1), 100);
      const rows = await stockTransfers
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(capped)
        .toArray();
      return hydrateTransfers({
        organizationId: organization,
        rows,
        hubs,
        products,
        shipments,
      });
    },

    // Called by POST /shipments/:id/receive when the leg belongs to a stock
    // transfer. Books transfer_in at the receiving hub, refuses a double
    // receipt, and releases the next planned hop when every part has arrived.
    async receive({ organizationId, shipmentId, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) throw new ValidationError('shipmentId is invalid.');

      let received = null;
      await withTransaction(db, async (session) => {
        const shipment = await shipments.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!shipment) throw new HttpError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found.');
        if (!shipment.stockTransferId) {
          throw new HttpError(409, 'NOT_A_STOCK_TRANSFER', 'This shipment is not a stock transfer.');
        }
        if (shipment.kind !== 'transfer') {
          throw new HttpError(409, 'NOT_A_TRANSFER', 'Only a hub-to-hub transfer leg can be received.');
        }
        if (shipment.status === 'delivered') {
          throw new HttpError(409, 'TRANSFER_ALREADY_RECEIVED', 'This transfer was already received.');
        }
        if (shipment.status === 'cancelled') {
          throw new HttpError(409, 'TRANSFER_CANCELLED', 'A cancelled transfer cannot be received.');
        }

        const transfer = await stockTransfers.findOne(
          { _id: shipment.stockTransferId, organizationId: organization },
          { session },
        );
        if (!transfer) {
          throw new HttpError(404, 'STOCK_TRANSFER_NOT_FOUND', 'Stock transfer was not found.');
        }

        const hopIndex = Number(shipment.hopIndex ?? 0);
        const hop = transfer.hops?.[hopIndex];
        if (!hop) {
          throw new HttpError(409, 'TRANSFER_HOP_MISSING', 'This transfer has no matching hop.');
        }
        if (hop.status !== 'in_transit') {
          throw new HttpError(409, 'TRANSFER_HOP_NOT_OPEN', 'This transfer hop is not in transit.');
        }

        const toHub = await hubs.findOne(
          { _id: hop.toHubId, organizationId: organization },
          { session },
        );
        if (!toHub) throw new HttpError(404, 'HUB_NOT_FOUND', 'The receiving hub was not found.');
        if (!hop.toStorageAreaId) {
          throw new HttpError(
            409,
            'HUB_STORAGE_REQUIRED',
            'The receiving hub has no storage area, so this stock cannot be booked in.',
          );
        }
        const link = await hubStorageAreas.findOne(
          {
            organizationId: organization,
            hubId: toHub._id,
            storageAreaId: hop.toStorageAreaId,
          },
          { session },
        );
        if (!link) {
          throw new HttpError(
            409,
            'HUB_STORAGE_REQUIRED',
            'The receiving hub is no longer attached to the planned storage area.',
          );
        }
        const storageArea = await storageAreas.findOne(
          { _id: hop.toStorageAreaId, organizationId: organization },
          { session },
        );
        if (!storageArea) {
          throw new HttpError(404, 'STORAGE_AREA_NOT_FOUND', 'Storage area was not found.');
        }

        const now = new Date();
        // Serialize receipts into this storage area so pooled capacity cannot
        // be exceeded by two arrivals at once (same guard as a receipt).
        await storageAreas.updateOne(
          { _id: storageArea._id, organizationId: organization },
          { $set: { updatedAt: now } },
          { session },
        );

        const partQuantity = Number(shipment.quantity ?? 0);
        if (!Number.isInteger(partQuantity) || partQuantity <= 0) {
          throw new HttpError(409, 'TRANSFER_QUANTITY_INVALID', 'This transfer leg carries no units.');
        }

        if (Number.isInteger(storageArea.capacityUnits)) {
          const occupancy = await inventory.storageAreaOccupancy({
            organizationId: organization,
            mode: transfer.mode,
            storageAreaId: storageArea._id,
            session,
          });
          if (occupancy + partQuantity > storageArea.capacityUnits) {
            throw new HttpError(
              409,
              'ZONE_CAPACITY_EXCEEDED',
              `This receipt would exceed the storage area capacity of ${storageArea.capacityUnits} units.`,
            );
          }
        }

        const sourceBatch = shipment.sourceBatchId
          ? await batches.findById({
              organizationId: organization,
              batchId: shipment.sourceBatchId,
              session,
            })
          : null;
        const batch = await batches.findOrCreate({
          session,
          organizationId: organization,
          hubId: toHub._id,
          storageAreaId: hop.toStorageAreaId,
          productId: transfer.productId,
          lotCode: sourceBatch?.lotCode ?? null,
          expiryAt: sourceBatch?.expiryAt ?? null,
          receivedAt: now,
        });

        await inventory.appendMovement({
          session,
          movement: {
            organizationId: organization,
            mode: transfer.mode,
            hubId: toHub._id,
            storageAreaId: hop.toStorageAreaId,
            productId: transfer.productId,
            batchId: batch._id,
            type: 'transfer_in',
            quantity: partQuantity,
            refType: 'stock_transfer',
            refId: transfer._id,
            actorId,
            correlationId,
            occurredAt: now,
            effectiveAt: now,
          },
        });

        const updatedShipment = await shipments.findOneAndUpdate(
          { _id: id, organizationId: organization, status: { $ne: 'delivered' } },
          {
            $set: {
              status: 'delivered',
              deliveredAt: now,
              receivedBatchId: batch._id,
              currentLocation: toHub.location ?? shipment.currentLocation ?? null,
              locationType: 'operator_reported',
              locationObservedAt: now,
              updatedAt: now,
            },
            $inc: { lastEventSequence: 1 },
          },
          { returnDocument: 'after', session },
        );
        if (!updatedShipment) {
          throw new HttpError(409, 'TRANSFER_ALREADY_RECEIVED', 'This transfer was already received.');
        }

        const receiptEvent = buildEnvelope({
          organizationId: organization,
          shipmentId: id,
          orderId: null,
          eventType: 'shipment.status_changed',
          sourceType: 'operator',
          mode: transfer.mode,
          occurredAt: now,
          effectiveAt: now,
          receivedAt: now,
          sequence: updatedShipment.lastEventSequence,
          location: toHub.location ?? null,
          locationType: 'operator_reported',
          actorId,
          payload: {
            fromStatus: shipment.status,
            toStatus: 'delivered',
            hubId: String(toHub._id),
            stockTransferId: String(transfer._id),
          },
          schemaVersion: 1,
        });
        const storedEvent = await insertEventOnce(session, receiptEvent);
        if (storedEvent.inserted) await enqueueOutbox(session, storedEvent.event);

        const openParts = await shipments.countDocuments(
          {
            organizationId: organization,
            stockTransferId: transfer._id,
            hopIndex,
            status: { $ne: 'delivered' },
          },
          { session },
        );

        const nextHops = (transfer.hops ?? []).map((entry) => ({ ...entry }));
        let releasedHopIndex = null;

        if (openParts === 0) {
          nextHops[hopIndex].status = 'received';
          nextHops[hopIndex].receivedAt = now;

          const nextHop = nextHops[hopIndex + 1] ?? null;
          if (nextHop && nextHop.status === 'planned') {
            const arrivedParts = await shipments
              .find(
                {
                  organizationId: organization,
                  stockTransferId: transfer._id,
                  hopIndex,
                  status: 'delivered',
                },
                { session },
              )
              .sort({ partIndex: 1, _id: 1 })
              .toArray();
            const nextFromHub = await hubs.findOne(
              { _id: nextHop.fromHubId, organizationId: organization },
              { session },
            );
            const nextToHub = await hubs.findOne(
              { _id: nextHop.toHubId, organizationId: organization },
              { session },
            );
            if (!nextFromHub?.location || !nextToHub?.location) {
              throw new HttpError(409, 'HUB_LOCATION_MISSING', 'The next hub has no map location.');
            }
            const nextService = transfer.transportServiceId
              ? await transportServices.findOne(
                  { _id: transfer.transportServiceId, organizationId: organization },
                  { session },
                )
              : null;
            const sources = arrivedParts
              .map((part) => ({
                batchId: part.receivedBatchId ?? batch._id,
                storageAreaId: hop.toStorageAreaId,
                quantity: Number(part.quantity ?? 0),
              }))
              .filter((source) => source.quantity > 0);
            const created = await dispatchHop({
              session,
              organizationId: organization,
              transfer,
              hop: nextHop,
              hopIndex: hopIndex + 1,
              sources,
              fromHub: nextFromHub,
              toHub: nextToHub,
              service: nextService,
              actorId,
              correlationId,
              now,
              collections,
            });
            nextHops[hopIndex + 1].status = 'in_transit';
            nextHops[hopIndex + 1].shipmentIds = created.map((leg) => leg._id);
            releasedHopIndex = hopIndex + 1;
          }

          const allReceived = nextHops.every((entry) => entry.status === 'received');
          await stockTransfers.updateOne(
            { _id: transfer._id, organizationId: organization },
            {
              $set: {
                hops: nextHops,
                currentHopIndex: releasedHopIndex ?? hopIndex,
                status: allReceived ? 'received' : 'in_transit',
                receivedAt: allReceived ? now : null,
                updatedAt: now,
              },
            },
            { session },
          );
        } else {
          // Touch the transfer row so two simultaneous partial receipts of the
          // same hop serialize: the second sees the first committed part.
          await stockTransfers.updateOne(
            { _id: transfer._id, organizationId: organization },
            { $set: { updatedAt: now } },
            { session },
          );
        }

        await appendDomainEvent(session, {
          organizationId: organization,
          eventType: 'inventory.transferred',
          mode: transfer.mode,
          actorId,
          occurredAt: now,
          payload: {
            stockTransferId: String(transfer._id),
            reference: transfer.reference,
            direction: 'in',
            shipmentId: String(id),
            hubId: String(toHub._id),
            productId: String(transfer.productId),
            quantity: partQuantity,
            hopComplete: openParts === 0,
            nextHop: releasedHopIndex === null ? null : 'transfer',
          },
        });

        received = {
          shipment: updatedShipment,
          orderId: null,
          stockTransferId: String(transfer._id),
          hopComplete: openParts === 0,
          remainingParts: openParts,
        };
      });

      return received;
    },
  };

  return store;
}

async function dispatchHop({
  session,
  organizationId,
  transfer,
  hop,
  hopIndex,
  sources,
  fromHub,
  toHub,
  service,
  actorId,
  correlationId,
  now,
  collections,
}) {
  const { inventory, shipments } = collections;
  const capacityUnits = Number.isInteger(service?.capacityUnits) ? service.capacityUnits : null;
  const servicePromiseAt =
    service && Number.isFinite(Number(service.transitHours))
      ? new Date(now.getTime() + Number(service.transitHours) * 3_600_000)
      : null;

  const loads = [];
  for (const source of sources) {
    for (const quantity of splitLegQuantities(source.quantity, capacityUnits)) {
      loads.push({
        batchId: source.batchId,
        storageAreaId: source.storageAreaId,
        quantity,
      });
    }
  }
  const partCount = loads.length;
  const created = [];

  for (const [index, load] of loads.entries()) {
    const partIndex = index + 1;

    try {
      await inventory.appendMovement({
        session,
        movement: {
          organizationId,
          mode: transfer.mode,
          hubId: hop.fromHubId,
          storageAreaId: load.storageAreaId,
          productId: transfer.productId,
          batchId: load.batchId,
          type: 'transfer_out',
          quantity: load.quantity,
          refType: 'stock_transfer',
          refId: transfer._id,
          actorId,
          correlationId,
          occurredAt: now,
          effectiveAt: now,
        },
      });
    } catch (error) {
      if (error?.code === 'INSUFFICIENT_STOCK') {
        throw new HttpError(
          409,
          'INSUFFICIENT_SOURCE_STOCK',
          'The source hub does not have enough available stock for this transfer.',
        );
      }
      throw error;
    }

    // A split hop has one leg per vehicle load; a single load has no part
    // suffix. References are unique per organization and mode.
    const reference = `${transfer.reference}-H${hopIndex + 1}${
      partCount > 1 ? `-P${partIndex}` : ''
    }`;
    const shipment = {
      organizationId,
      reference,
      referenceNormalized: normalizeReference(reference),
      mode: transfer.mode,
      kind: 'transfer',
      orderId: null,
      stockTransferId: transfer._id,
      hopIndex,
      partIndex,
      partCount,
      quantity: load.quantity,
      sourceBatchId: load.batchId,
      serviceLevel: service?.serviceLevel ?? 'standard',
      transportServiceId: transfer.transportServiceId ?? null,
      fromHubId: hop.fromHubId,
      toHubId: hop.toHubId,
      status: 'created',
      carrierId: null,
      origin: { point: fromHub.location, label: fromHub.name },
      destination: { point: toHub.location, label: toHub.name },
      currentLocation: fromHub.location,
      locationType: 'operator_reported',
      locationObservedAt: now,
      locationAccuracyMeters: null,
      plannedRoute: null,
      expectedDeliveryAt: servicePromiseAt,
      deliveredAt: null,
      exception: null,
      lastEventSequence: 1,
      createdAt: now,
      updatedAt: now,
    };
    const { insertedId } = await shipments.insertOne(shipment, { session });
    created.push({ ...shipment, _id: insertedId });

    const event = buildEnvelope({
      organizationId,
      shipmentId: insertedId,
      orderId: null,
      eventType: 'shipment.created',
      sourceType: 'operator',
      mode: transfer.mode,
      occurredAt: now,
      effectiveAt: now,
      receivedAt: now,
      sequence: 1,
      location: fromHub.location,
      locationType: 'operator_reported',
      actorId,
      payload: {
        stockTransferId: String(transfer._id),
        hopIndex,
        kind: 'transfer',
        fromHubId: String(hop.fromHubId),
        toHubId: String(hop.toHubId),
        partIndex,
        partCount,
        quantity: load.quantity,
      },
      schemaVersion: 1,
    });
    const stored = await insertEventOnce(session, event);
    if (stored.inserted) await enqueueOutbox(session, stored.event);
  }

  return created;
}

// One deterministic storage area per hub: the first attached area alphabetically.
async function firstStorageZoneByHub({ db, organizationId, session }) {
  const links = await db.collection('hubStorageAreas')
    .find({ organizationId }, { session })
    .toArray();
  const zoneRows = await db
    .collection('storageAreas')
    .find({ organizationId }, { session })
    .sort({ name: 1 })
    .toArray();
  const zoneOrder = new Map(zoneRows.map((zone, index) => [String(zone._id), index]));
  const ordered = [...links].sort(
    (left, right) =>
      (zoneOrder.get(String(left.storageAreaId)) ?? Number.MAX_SAFE_INTEGER) -
      (zoneOrder.get(String(right.storageAreaId)) ?? Number.MAX_SAFE_INTEGER),
  );
  const result = new Map();
  for (const link of ordered) {
    const key = String(link.hubId);
    if (!result.has(key)) result.set(key, link.storageAreaId);
  }
  return result;
}

async function hydrateTransfers({ organizationId, rows, hubs, products, shipments }) {
  if (rows.length === 0) return [];
  const hubRows = await hubs.find({ organizationId }).toArray();
  const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
  const productIds = [...new Set(rows.map((row) => String(row.productId)))];
  const productRows = productIds.length
    ? await products
        .find({ organizationId, _id: { $in: productIds.map(toObjectId).filter(Boolean) } })
        .toArray()
    : [];
  const productById = new Map(productRows.map((product) => [String(product._id), product]));
  const legRows = await shipments
    .find({ organizationId, stockTransferId: { $in: rows.map((row) => row._id) } })
    .sort({ hopIndex: 1, partIndex: 1, createdAt: 1, _id: 1 })
    .toArray();
  const legsByTransfer = new Map();
  for (const leg of legRows) {
    const key = String(leg.stockTransferId);
    legsByTransfer.set(key, [...(legsByTransfer.get(key) ?? []), leg]);
  }

  return rows.map((row) => {
    const product = productById.get(String(row.productId));
    const hubName = (hubId) => hubById.get(String(hubId))?.name ?? null;
    return {
      ...row,
      sku: product?.sku ?? null,
      productName: product?.name ?? null,
      unit: product?.unit ?? null,
      fromHubName: hubName(row.fromHubId),
      toHubName: hubName(row.toHubId),
      hopSummaries: (row.hops ?? []).map((hop) => ({
        ...hop,
        fromHubName: hubName(hop.fromHubId),
        toHubName: hubName(hop.toHubId),
      })),
      legs: legsByTransfer.get(String(row._id)) ?? [],
    };
  });
}

// A gap in the transfer numbers is fine (a failed write leaves one); a repeat
// is impossible because the counter increments atomically.
async function allocateReference(db, { organizationId, now }) {
  const year = now.getUTCFullYear();
  const counters = db.collection('counters');
  const filter = { _id: `${organizationId}:ST:${year}` };
  const insert = {
    $setOnInsert: { organizationId, year, kind: 'stockTransfer', createdAt: new Date() },
  };
  const options = { upsert: true, returnDocument: 'after' };
  let counter;
  try {
    counter = await counters.findOneAndUpdate(filter, { $inc: { sequence: 1 }, ...insert }, options);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    counter = await counters.findOneAndUpdate(filter, { $inc: { sequence: 1 } }, options);
  }
  return `ST-${year}-${String(counter.sequence).padStart(6, '0')}`;
}

// Earliest expiry first; batches without an expiry come last, then oldest
// received, then id, so the choice is deterministic.
function compareFefo(left, right) {
  const leftExpiry = left.expiryAt ? new Date(left.expiryAt).getTime() : Number.MAX_SAFE_INTEGER;
  const rightExpiry = right.expiryAt
    ? new Date(right.expiryAt).getTime()
    : Number.MAX_SAFE_INTEGER;
  if (leftExpiry !== rightExpiry) return leftExpiry - rightExpiry;
  const leftReceived = left.createdAt ? new Date(left.createdAt).getTime() : 0;
  const rightReceived = right.createdAt ? new Date(right.createdAt).getTime() : 0;
  if (leftReceived !== rightReceived) return leftReceived - rightReceived;
  return String(left._id).localeCompare(String(right._id));
}
