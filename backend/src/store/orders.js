import { HttpError } from '../auth/httpError.js';
import { withTransaction } from '../db/transaction.js';
import {
  allocationReason,
  allocationScore,
  distanceKm,
} from '../domain/allocation.js';
import {
  RESERVATION_TTL_MS,
  isTerminalOrderStatus,
  orderStatusAfterAllocation,
  parseDestination,
  parseOrderLines,
  validateOrderInput,
} from '../domain/orders.js';
import { rankSourcing } from '../domain/sourcing.js';
import { validateAcceptanceDecision } from '../domain/acceptance.js';
import { OPERATOR_CANCELLATION } from '../domain/cancellation.js';
import { ValidationError } from '../domain/validation.js';
import { hubCanServe, hubCanSource, hubRole } from '../domain/network.js';
import { buildJourney } from '../domain/journey.js';
import {
  PLAN_REASON_MESSAGES,
  planOrderLegs,
  resolveDestinationZone,
  zoneOfHub,
} from '../domain/legPlan.js';
import { splitLegQuantities } from '../domain/legSplit.js';
import { appendDomainEvent } from '../events/domainEvent.js';
import { buildEnvelope } from '../events/envelope.js';
import { enqueueOutbox } from '../events/outbox.js';
import { insertEventOnce } from '../events/store.js';
import { toObjectId } from '../lib/ids.js';
import { normalizeReference } from '../domain/reference.js';
import { allocateOrderNumber } from './orderNumbers.js';
import { createBatchStore } from './batches.js';
import { createInventoryStore } from './inventory.js';
import { createProductStore } from './products.js';

export function createOrderStore(db) {
  const orders = db.collection('customerOrders');
  const linesCollection = db.collection('orderLines');
  const allocations = db.collection('allocations');
  const hubs = db.collection('hubs');
  const zones = db.collection('storageAreas');
  const transportServices = db.collection('transportServices');
  const shipments = db.collection('shipments');
  const legPlans = db.collection('orderLegPlans');
  const inventory = createInventoryStore(db);
  const batches = createBatchStore(db);
  const products = createProductStore(db);

  return {
    async create({
      organizationId,
      input,
      actorId = null,
      correlationId = null,
      customerAccountId = null,
      // C9: a portal order names the saved site it was placed for. The label and
      // point are copied, so a later address edit never rewrites the order.
      customerAddressId = null,
      deliveryAddress = null,
      placedVia = 'operator',
    }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateOrderInput(input);
      const transport = fields.transportServiceId
        ? await transportServices.findOne({
            _id: fields.transportServiceId,
            organizationId: organization,
          })
        : null;
      if (fields.transportServiceId && (!transport || transport.active === false)) {
        throw new HttpError(404, 'TRANSPORT_SERVICE_NOT_FOUND', 'Transport service was not found.');
      }
      if (transport && fields.serviceLevel && fields.serviceLevel !== transport.serviceLevel) {
        throw new ValidationError('serviceLevel does not match the selected transport service.');
      }
      const serviceLevel = fields.serviceLevel ?? transport?.serviceLevel ?? 'standard';
      const now = new Date();
      // C11: the number is allocated before the transaction. A failed order
      // leaves a gap, which is fine; a repeat is impossible.
      const orderNumber = await allocateOrderNumber(db, {
        organizationId: organization,
        year: now.getUTCFullYear(),
      });

      const orderId = await withTransaction(db, async (session) => {
        const productIds = fields.lines.map((line) => line.productId);
        const known = await products.listByIds({ organizationId, productIds });
        const knownIds = new Set(known.filter((product) => product.status === 'active').map((product) => String(product._id)));
        for (const line of fields.lines) {
          if (!knownIds.has(String(line.productId))) {
            throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'A product line was not found.');
          }
        }

        const document = {
          organizationId: organization,
          reference: fields.reference,
          referenceNormalized: fields.referenceNormalized,
          orderNumber,
          destination: fields.destination,
          requestedDeliveryFrom: fields.requestedDeliveryFrom,
          requestedDeliveryTo: fields.requestedDeliveryTo,
          serviceLevel,
          transportServiceId: transport ? transport._id : null,
          status: 'placed',
          mode: fields.mode,
          // ADR 0023 + C7: a portal order is confirmed at placement. There is no
          // payment step, so it does not wait in a pending state. An
          // operator-placed order is also accepted on creation.
          customerAccountId: customerAccountId ? toObjectId(customerAccountId) : null,
          customerAddressId: customerAddressId ? toObjectId(customerAddressId) : null,
          deliveryAddress: deliveryAddress
            ? { label: deliveryAddress.label ?? null, point: deliveryAddress.point ?? null }
            : null,
          customerReference: fields.customerReference ?? null,
          placedVia,
          acceptance: {
            state: 'accepted',
            at: now,
            by: actorId ?? null,
            reason: null,
          },
          createdAt: now,
          updatedAt: now,
        };

        let inserted;
        try {
          inserted = await orders.insertOne(document, { session });
        } catch (error) {
          if (error?.code === 11000) {
            throw new HttpError(
              409,
              'ORDER_REFERENCE_TAKEN',
              'This organization already has an order with that reference.',
            );
          }
          throw error;
        }

        const lineDocuments = fields.lines.map((line) => ({
          organizationId: organization,
          orderId: inserted.insertedId,
          productId: line.productId,
          quantity: line.quantity,
          createdAt: now,
        }));
        await linesCollection.insertMany(lineDocuments, { session });

        await appendDomainEvent(session, {
          organizationId,
          orderId: inserted.insertedId,
          eventType: 'order.placed',
          mode: fields.mode,
          actorId,
          occurredAt: now,
          payload: {
            reference: fields.reference,
            lines: fields.lines.map((line) => ({
              productId: String(line.productId),
              quantity: line.quantity,
            })),
            correlationId,
          },
        });

        return inserted.insertedId;
      });

      return this.findById({ organizationId, orderId });
    },

    async findById({ organizationId, orderId, session, customerAccountId = null }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(orderId);
      if (!organization || !id) return null;

      const filter = { _id: id, organizationId: organization };
      // Portal reads never trust an id alone: the account scope is part of the
      // query, so a foreign order is simply not found.
      if (customerAccountId) filter.customerAccountId = toObjectId(customerAccountId);

      const order = await orders.findOne(filter, session ? { session } : {});
      if (!order) return null;
      return hydrateOrder({
        organizationId,
        order,
        linesCollection,
        allocations,
        shipments,
        products,
        session,
      });
    },

    async list({ organizationId, limit = 50, customerAccountId = null }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      const capped = Math.min(Math.max(Number(limit) || 50, 1), 100);
      const filter = { organizationId: organization };
      if (customerAccountId) filter.customerAccountId = toObjectId(customerAccountId);
      const rows = await orders
        .find(filter)
        .sort({ createdAt: -1 })
        .limit(capped)
        .toArray();

      return Promise.all(
        rows.map((order) =>
          hydrateOrder({ organizationId, order, linesCollection, allocations, shipments, products }),
        ),
      );
    },

    // ADR 0022: the full journey read. Hubs and the destination zone are
    // resolved here so the page shows real names and roles, while the stage
    // logic itself stays in domain/journey.js.
    async journey({ organizationId, orderId }) {
      const order = await this.findById({ organizationId, orderId });
      if (!order) return null;
      const organization = toObjectId(organizationId);

      const [hubRows, zoneRows, shipmentRows, planRows] = await Promise.all([
        hubs.find({ organizationId: organization }).toArray(),
        db.collection('networkZones').find({ organizationId: organization }).toArray(),
        shipments
          .find({ organizationId: organization, orderId: order._id })
          .sort({ createdAt: 1 })
          .toArray(),
        legPlans
          .find({ organizationId: organization, orderId: order._id })
          .sort({ sequence: 1 })
          .toArray(),
      ]);
      const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
      const majorByZone = new Map();
      for (const hub of hubRows) {
        if (hubRole(hub) !== 'major' || !hub.networkZoneId) continue;
        majorByZone.set(String(hub.networkZoneId), hub);
      }

      // N7a: the detail page names the rule the same resolver used at dispatch.
      const resolved = resolveDestinationZone({
        destination: order.destination,
        majorByZone,
        zones: zoneRows,
      });
      const resolvedZoneRow = resolved.zoneId
        ? zoneRows.find((row) => String(row._id) === resolved.zoneId)
        : null;
      const zone = resolvedZoneRow
        ? { zone: resolvedZoneRow, major: majorByZone.get(resolved.zoneId) }
        : null;

      return {
        order: {
          id: order.id,
          reference: order.reference,
          status: order.status,
          destination: order.destination,
          serviceLevel: order.serviceLevel ?? 'standard',
        },
        ...buildJourney({
          order,
          allocations: order.allocations,
          shipments: shipmentRows,
          hubById,
          zone,
          zoneBasis: resolved.basis,
          zoneNameById: new Map(zoneRows.map((row) => [String(row._id), row.name])),
          planByShipment: hopByShipment(planRows),
        }),
        // The ordered plan is evidence, not a second source of truth: the
        // journey itself is still derived from the legs above.
        legPlans: planRows.map((plan) => ({
          id: String(plan._id),
          sequence: plan.sequence,
          hopIndex: plan.hopIndex,
          hopCount: plan.hopCount,
          kind: plan.kind,
          quantity: plan.quantity,
          status: plan.status,
          shipmentId: plan.shipmentId ? String(plan.shipmentId) : null,
          fromHub: hubSummaryById(hubById, plan.fromHubId),
          toHub: hubSummaryById(hubById, plan.toHubId),
          receivedAt: toIsoValue(plan.receivedAt),
        })),
      };
    },

    // N8: the ordered hub chain for the order's active allocations, computed by
    // the same planner dispatch uses. This is a read: a plan row is written only
    // when the order is dispatched, so an operator can see the road ahead first.
    async routePlan({ organizationId, orderId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(orderId);
      if (!organization || !id) throw new ValidationError('orderId is invalid.');

      const order = await this.findById({ organizationId, orderId });
      if (!order) return null;

      const [hubRows, zoneRows, allocationRows, planRows, shipmentRows] = await Promise.all([
        hubs.find({ organizationId: organization }).toArray(),
        db.collection('networkZones').find({ organizationId: organization }).toArray(),
        allocations
          .find(
            {
              organizationId: organization,
              orderId: id,
              status: { $in: ['reserved', 'dispatched'] },
            },
            {
              projection: {
                hubId: 1,
                storageAreaId: 1,
                productId: 1,
                batchId: 1,
                quantity: 1,
                orderLineId: 1,
              },
            },
          )
          .sort({ createdAt: 1, _id: 1 })
          .toArray(),
        legPlans.find({ organizationId: organization, orderId: id }).sort({ sequence: 1 }).toArray(),
        shipments.find({ organizationId: organization, orderId: id }).toArray(),
      ]);

      if (allocationRows.length === 0) {
        return { orderId: String(id), zoneBasis: null, hops: [], reason: null, message: null };
      }

      const storageZoneByHub = await firstStorageZoneByHub({ db, organizationId: organization });
      const plan = planOrderLegs({
        destination: order.destination,
        allocations: allocationRows,
        hubs: hubRows,
        storageZoneByHub,
        zones: zoneRows,
      });
      if (!plan.ok) {
        return {
          orderId: String(id),
          zoneBasis: null,
          hops: [],
          reason: plan.reason,
          message: PLAN_REASON_MESSAGES[plan.reason] ?? null,
        };
      }

      const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
      const zoneNameById = new Map(zoneRows.map((zone) => [String(zone._id), zone.name]));
      const storedByHop = new Map(
        planRows.map((row) => [`${String(row.allocationId)}-${row.hopIndex}`, row]),
      );
      const legsByHop = new Map();
      for (const leg of shipmentRows) {
        if (!leg.legPlanId) continue;
        const key = String(leg.legPlanId);
        legsByHop.set(key, [...(legsByHop.get(key) ?? []), leg]);
      }

      const hops = plan.plans.map((hop) => {
        const stored = storedByHop.get(`${hop.allocationId}-${hop.hopIndex}`) ?? null;
        const legs = stored ? (legsByHop.get(String(stored._id)) ?? []) : [];
        return {
          sequence: hop.sequence,
          hopIndex: hop.hopIndex,
          hopCount: hop.hopCount,
          kind: hop.kind,
          quantity: hop.quantity,
          productId: hop.productId,
          allocationId: hop.allocationId,
          fromHub: routeHubSummary(hubById, hop.fromHubId, zoneNameById),
          toHub: routeHubSummary(hubById, hop.toHubId, zoneNameById),
          status: hopStatus({ stored, legs, kind: hop.kind }),
        };
      });

      return {
        orderId: String(id),
        zoneBasis: plan.zoneBasis,
        hops,
        reason: null,
        message: null,
      };
    },

    async allocate({ organizationId, orderId, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(orderId);
      if (!organization || !id) throw new ValidationError('orderId is invalid.');

      await withTransaction(db, async (session) => {
        const order = await orders.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');
        if (isTerminalOrderStatus(order.status)) {
          throw new HttpError(409, 'ORDER_CLOSED', 'A closed order cannot be allocated.');
        }

        const lines = await linesCollection
          .find({ organizationId: organization, orderId: id }, { session })
          .sort({ _id: 1 })
          .toArray();
        const existing = await allocations
          .find(
            {
              organizationId: organization,
              orderId: id,
              status: { $in: ['reserved', 'dispatched'] },
            },
            { session },
          )
          .toArray();

        const allocatedByLine = new Map();
        for (const allocation of existing) {
          const key = String(allocation.orderLineId);
          allocatedByLine.set(key, (allocatedByLine.get(key) ?? 0) + allocation.quantity);
        }

        const productIds = [...new Set(lines.map((line) => String(line.productId)))].map(
          (value) => toObjectId(value),
        );
        // Sequential: one session cannot drive concurrent operations.
        const candidateBatches = await batches.listAvailable({
          organizationId,
          productIds,
          session,
          now: new Date(),
        });
        const hubRows = await hubs
          .find({ organizationId: organization }, { session })
          .toArray();
        const zoneRows = await zones
          .find({ organizationId: organization }, { session })
          .toArray();
        const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
        const zoneById = new Map(zoneRows.map((zone) => [String(zone._id), zone]));
        const majorByZone = new Map();
        for (const hub of hubRows) {
          if (hubRole(hub) === 'major' && hub.networkZoneId) {
            majorByZone.set(String(hub.networkZoneId), hub);
          }
        }
        const storageZoneByHub = await firstStorageZoneByHub({
          db,
          organizationId: organization,
          session,
        });

        const now = new Date();
        const remainingByBatch = new Map();
        const occupancyByZone = new Map();
        const candidates = [];

        for (const batch of candidateBatches) {
          const hub = hubById.get(String(batch.hubId));
          const zone = zoneById.get(String(batch.storageAreaId));
          if (!hub?.location || !zone) continue;

          const fold = await inventory.foldBatch({
            organizationId,
            mode: order.mode,
            batchId: batch._id,
            session,
          });
          if (fold.available <= 0) continue;

          if (!occupancyByZone.has(String(zone._id))) {
            occupancyByZone.set(
              String(zone._id),
              await inventory.storageAreaOccupancy({
                organizationId,
                mode: order.mode,
                storageAreaId: zone._id,
                session,
              }),
            );
          }
          const occupancy = occupancyByZone.get(String(zone._id));
          const freeCapacity = Number.isInteger(zone.capacityUnits)
            ? zone.capacityUnits - occupancy
            : Number.POSITIVE_INFINITY;
          if (freeCapacity <= 0) continue;

          const distance = distanceKm(hub.location, order.destination.point);
          // ADR 0020 + FR-NET-07: a minor or satellite serves a destination
          // directly only inside its coverage. Its stock can still be sold when
          // the chain can move it out: its zone major (or, for a satellite, its
          // parent major) must be able to receive a transfer. The last mile then
          // comes from a hub that covers the destination.
          const major = zoneMajorOf(hub, hubById, majorByZone);
          const routedVia =
            major && storageZoneByHub.has(String(major._id))
              ? (major.name ?? 'the zone major')
              : null;
          if (!hubCanSource(hub, distance, Boolean(routedVia))) continue;
          const covers = hubCanServe(hub, distance);
          const role = hubRole(hub);
          const score = allocationScore({
            hubLocation: hub.location,
            destination: order.destination.point,
            expiryAt: batch.expiryAt,
            occupancy,
            capacityUnits: zone.capacityUnits,
            now,
          });

          remainingByBatch.set(String(batch._id), fold.available);
          candidates.push({
            batch,
            hub,
            zone,
            distance,
            role,
            routedVia: covers ? null : routedVia,
            score,
            freeCapacity,
            occupancy,
            expiryAt: batch.expiryAt,
          });
        }

        const createdAllocations = [];
        let requested = 0;
        let allocated = 0;

        for (const line of lines) {
          const already = allocatedByLine.get(String(line._id)) ?? 0;
          const remaining = Math.max(0, line.quantity - already);
          requested += line.quantity;
          allocated += already;
          if (remaining === 0) continue;

          const matches = candidates
            .filter((candidate) => String(candidate.batch.productId) === String(line.productId))
            .sort(compareCandidates);
          let left = remaining;

          for (const candidate of matches) {
            if (left <= 0) break;

            const available = remainingByBatch.get(String(candidate.batch._id)) ?? 0;
            const capacityRoom = Number.isInteger(candidate.zone.capacityUnits)
              ? Math.max(0, candidate.freeCapacity)
              : available;
            const quantity = Math.min(left, available, capacityRoom);
            if (quantity <= 0) continue;

            const allocation = {
              organizationId: organization,
              orderId: id,
              orderLineId: line._id,
              hubId: candidate.batch.hubId,
              storageAreaId: candidate.batch.storageAreaId,
              productId: candidate.batch.productId,
              batchId: candidate.batch._id,
              quantity,
              status: 'reserved',
              score: Number(candidate.score.toFixed(4)),
              reason: allocationReason({
                distance: candidate.distance,
                available,
                occupancy: candidate.occupancy,
                capacityUnits: candidate.zone.capacityUnits,
                expiryAt: candidate.expiryAt,
                role: candidate.role,
                routedVia: candidate.routedVia,
                now,
              }),
              reservedUntil: new Date(now.getTime() + RESERVATION_TTL_MS),
              createdAt: now,
              updatedAt: now,
            };
            const { insertedId } = await allocations.insertOne(allocation, { session });
            allocation._id = insertedId;

            const movementBase = {
              organizationId,
              mode: order.mode,
              hubId: allocation.hubId,
              storageAreaId: allocation.storageAreaId,
              productId: allocation.productId,
              batchId: allocation.batchId,
              quantity,
              refType: 'order',
              refId: id,
              actorId,
              correlationId,
              occurredAt: now,
              effectiveAt: now,
            };
            // Reserve first, then convert that hold into a commitment. Without
            // the allocation row the hold would stay open and a later dispatch
            // would consume physical stock twice.
            await inventory.appendMovement({
              session,
              movement: { ...movementBase, type: 'reservation' },
            });
            await inventory.appendMovement({
              session,
              movement: { ...movementBase, type: 'allocation' },
            });

            await appendDomainEvent(session, {
              organizationId,
              orderId: id,
              eventType: 'inventory.reserved',
              mode: order.mode,
              actorId,
              occurredAt: now,
              payload: {
                allocationId: String(insertedId),
                hubId: String(allocation.hubId),
                storageAreaId: String(allocation.storageAreaId),
                batchId: String(allocation.batchId),
                quantity,
              },
            });

            candidate.freeCapacity -= quantity;
            remainingByBatch.set(
              String(candidate.batch._id),
              Math.max(0, available - quantity),
            );
            left -= quantity;
            allocated += quantity;
            createdAllocations.push(allocation);
          }
        }

        if (createdAllocations.length === 0) {
          throw new HttpError(
            409,
            'INSUFFICIENT_STOCK',
            'No hub has enough available stock in a zone with capacity for this order.',
          );
        }

        const status = orderStatusAfterAllocation({ requested, allocated });
        await orders.updateOne(
          { _id: id, organizationId: organization },
          { $set: { status, updatedAt: now } },
          { session },
        );

        await appendDomainEvent(session, {
          organizationId,
          orderId: id,
          eventType: status === 'allocated' ? 'order.allocated' : 'order.partially_allocated',
          mode: order.mode,
          actorId,
          occurredAt: now,
          payload: {
            status,
            allocationIds: createdAllocations.map((allocation) => String(allocation._id)),
          },
        });
      });

      return this.findById({ organizationId, orderId });
    },

    // ADR 0023: the same rule the allocation applies, answered before anything
    // is written. The portal and the order form both read this, so a promise
    // shown to a customer is a promise the allocation can keep.
    async sourcingPreview({ organizationId, input = {} }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const destination = parseDestination(input.destination);
      const lines = parseOrderLines(input.lines);
      const mode = input.mode === 'simulation' ? 'simulation' : 'live';
      const now = new Date();

      const productIds = [...new Set(lines.map((line) => String(line.productId)))].map(toObjectId);
      const [candidateBatches, hubRows, zoneRows] = await Promise.all([
        batches.listAvailable({ organizationId, productIds, now }),
        hubs.find({ organizationId: organization }).toArray(),
        zones.find({ organizationId: organization }).toArray(),
      ]);
      const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
      const zoneById = new Map(zoneRows.map((zone) => [String(zone._id), zone]));
      const majorByZone = new Map();
      for (const hub of hubRows) {
        if (hubRole(hub) === 'major' && hub.networkZoneId) {
          majorByZone.set(String(hub.networkZoneId), hub);
        }
      }
      const storageZoneByHub = await firstStorageZoneByHub({
        db,
        organizationId: organization,
      });

      const candidates = [];
      for (const batch of candidateBatches) {
        const hub = hubById.get(String(batch.hubId));
        const zone = zoneById.get(String(batch.storageAreaId));
        if (!hub?.location || !zone) continue;

        const fold = await inventory.foldBatch({ organizationId, mode, batchId: batch._id });
        if (fold.available <= 0) continue;

        const distance = distanceKm(hub.location, destination.point);
        // The preview and the allocation must agree, so both use the same rule.
        const major = zoneMajorOf(hub, hubById, majorByZone);
        const canRouteViaMajor = Boolean(major) && storageZoneByHub.has(String(major._id));
        if (!hubCanSource(hub, distance, canRouteViaMajor)) continue;

        candidates.push({
          hubId: batch.hubId,
          productId: batch.productId,
          role: hubRole(hub),
          distanceKm: distance,
          available: fold.available,
        });
      }

      let promise = null;
      if (input.transportServiceId) {
        const service = await transportServices.findOne({
          _id: toObjectId(input.transportServiceId),
          organizationId: organization,
          active: { $ne: false },
        });
        if (service?.transitHours) {
          promise = {
            estimateAt: new Date(now.getTime() + service.transitHours * 3_600_000),
            basis: 'service',
            transportServiceId: String(service._id),
          };
        }
      }
      if (!promise && input.requestedDeliveryTo) {
        const to = new Date(input.requestedDeliveryTo);
        if (!Number.isNaN(to.getTime())) {
          promise = { estimateAt: to, basis: 'requestedWindow', transportServiceId: null };
        }
      }

      return rankSourcing({ lines, candidates, promise });
    },

    // Accept runs the existing allocation; decline records the reason and leaves
    // no reservation behind. Both are one-way transitions from `pending`.
    async decideAcceptance({
      organizationId,
      orderId,
      decision,
      reason = null,
      actorId = null,
      correlationId = null,
    }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(orderId);
      if (!organization || !id) throw new ValidationError('orderId is invalid.');
      if (decision !== 'accept' && decision !== 'decline') {
        throw new ValidationError('decision must be accept or decline.');
      }

      // C7: the decision rule is pure, so it is tested without a database.
      const { state, note } = validateAcceptanceDecision({ decision, reason });

      const order = await orders.findOne({ _id: id, organizationId: organization });
      if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');
      if (order.acceptance?.state !== 'pending') {
        throw new HttpError(409, 'ORDER_NOT_PENDING', 'This order is not waiting for acceptance.');
      }

      const now = new Date();
      const claimed = await orders.updateOne(
        { _id: id, organizationId: organization, 'acceptance.state': 'pending' },
        {
          $set: {
            acceptance: { state, at: now, by: actorId ?? null, reason: note || null },
            updatedAt: now,
          },
        },
      );
      if (claimed.matchedCount === 0) {
        throw new HttpError(409, 'ORDER_NOT_PENDING', 'This order is not waiting for acceptance.');
      }

      if (decision === 'decline') {
        await orders.updateOne(
          { _id: id, organizationId: organization },
          { $set: { status: 'cancelled', updatedAt: now } },
        );
        await appendDomainEvent({
          organizationId,
          orderId: id,
          eventType: 'order.declined',
          mode: order.mode,
          actorId,
          occurredAt: now,
          payload: { reason: note, correlationId },
        });
        return this.findById({ organizationId, orderId: id });
      }

      try {
        await this.allocate({ organizationId, orderId: id, actorId, correlationId });
      } catch (error) {
        // The acceptance is a claim on future work. If allocation refuses there
        // is nothing to prepare, so the order goes back to pending instead of
        // sitting accepted with no stock.
        await orders.updateOne(
          { _id: id, organizationId: organization, 'acceptance.state': 'accepted' },
          {
            $set: {
              acceptance: { state: 'pending', at: null, by: null, reason: null },
              updatedAt: new Date(),
            },
          },
        );
        throw error;
      }

      await appendDomainEvent({
        organizationId,
        orderId: id,
        eventType: 'order.accepted',
        mode: order.mode,
        actorId,
        occurredAt: now,
        payload: { correlationId },
      });

      return this.findById({ organizationId, orderId: id });
    },

    async cancel({
      organizationId,
      orderId,
      actorId = null,
      correlationId = null,
      cancellation = null,
    }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(orderId);
      if (!organization || !id) throw new ValidationError('orderId is invalid.');

      await withTransaction(db, async (session) => {
        const order = await orders.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');
        if (isTerminalOrderStatus(order.status)) {
          throw new HttpError(409, 'ORDER_CLOSED', 'This order is already closed.');
        }

        const active = await allocations
          .find(
            {
              organizationId: organization,
              orderId: id,
              status: { $in: ['reserved', 'dispatched'] },
            },
            { session },
          )
          .toArray();

        if (active.some((allocation) => allocation.status === 'dispatched')) {
          throw new HttpError(
            409,
            'ALLOCATION_DISPATCHED',
            'Dispatched stock cannot be released by cancelling the order.',
          );
        }

        const now = new Date();
        for (const allocation of active) {
          await inventory.appendMovement({
            session,
            movement: {
              organizationId,
              mode: order.mode,
              hubId: allocation.hubId,
              storageAreaId: allocation.storageAreaId,
              productId: allocation.productId,
              batchId: allocation.batchId,
              type: 'reservation_release',
              quantity: allocation.quantity,
              refType: 'order',
              refId: id,
              actorId,
              correlationId,
              occurredAt: now,
              effectiveAt: now,
            },
          });

          await allocations.updateOne(
            { _id: allocation._id },
            { $set: { status: 'cancelled', updatedAt: now } },
            { session },
          );

          await appendDomainEvent(session, {
            organizationId,
            orderId: id,
            eventType: 'inventory.reservation_released',
            mode: order.mode,
            actorId,
            occurredAt: now,
            payload: {
              allocationId: String(allocation._id),
              quantity: allocation.quantity,
            },
          });
        }

        // C14: the reason lives on the order, so the tower and the portal
        // timeline can show it without reading the audit log. A cancel with no
        // reason given is an operator cancel.
        const record = {
          reasonCode: cancellation?.reasonCode ?? OPERATOR_CANCELLATION,
          note: cancellation?.note ?? null,
          by: actorId ?? null,
          at: now,
        };
        await orders.updateOne(
          { _id: id, organizationId: organization },
          { $set: { status: 'cancelled', cancellation: record, updatedAt: now } },
          { session },
        );
        await appendDomainEvent(session, {
          organizationId,
          orderId: id,
          eventType: 'order.cancelled',
          mode: order.mode,
          actorId,
          occurredAt: now,
          payload: { released: active.length, reasonCode: record.reasonCode },
        });
      });

      return this.findById({ organizationId, orderId });
    },

    async dispatch({ organizationId, orderId, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(orderId);
      if (!organization || !id) throw new ValidationError('orderId is invalid.');

      await withTransaction(db, async (session) => {
        const order = await orders.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');
        if (order.status === 'cancelled' || order.status === 'closed') {
          throw new HttpError(409, 'ORDER_CLOSED', 'This order cannot be dispatched.');
        }

        const reserved = await allocations
          .find({ organizationId: organization, orderId: id, status: 'reserved' }, { session })
          .sort({ createdAt: 1, _id: 1 })
          .toArray();
        if (reserved.length === 0) {
          throw new HttpError(409, 'NOTHING_TO_DISPATCH', 'No reserved allocation is waiting.');
        }

        const [hubRows, networkZoneRows] = await Promise.all([
          hubs.find({ organizationId: organization }, { session }).toArray(),
          db
            .collection('networkZones')
            .find({ organizationId: organization }, { session })
            .toArray(),
        ]);
        const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
        const storageZoneByHub = await firstStorageZoneByHub({
          db,
          organizationId: organization,
          session,
        });
        const service = order.transportServiceId
          ? await transportServices.findOne(
              { _id: order.transportServiceId, organizationId: organization },
              { session },
            )
          : null;
        // ADR 0020 §4 / ADR 0022: the plan names the hub chain for each
        // allocation. Each hop becomes an orderLegPlans row; only the first hop
        // is dispatched now, and the receive gate releases the rest.
        const plan = planOrderLegs({
          destination: order.destination,
          allocations: reserved,
          hubs: hubRows,
          storageZoneByHub,
          zones: networkZoneRows,
        });
        if (!plan.ok) {
          throw new HttpError(
            409,
            plan.reason,
            PLAN_REASON_MESSAGES[plan.reason] ?? 'No transport route could be planned.',
          );
        }

        const now = new Date();
        // ADR 0021: the promise is the customer's requested window when given,
        // otherwise the selected service's transit time from this hand-off.
        const servicePromiseAt = service
          ? new Date(now.getTime() + Number(service.transitHours) * 3_600_000)
          : null;
        const deliveryPromiseAt = order.requestedDeliveryTo ?? servicePromiseAt;
        const allocationById = new Map(
          reserved.map((allocation) => [String(allocation._id), allocation]),
        );
        const plannedHops = [];

        for (const item of plan.plans) {
          const allocation = allocationById.get(item.allocationId);
          const document = {
            organizationId,
            orderId: id,
            allocationId: allocation._id,
            orderLineId: allocation.orderLineId ?? null,
            sequence: item.sequence,
            hopIndex: item.hopIndex,
            hopCount: item.hopCount,
            kind: item.kind,
            quantity: item.quantity,
            productId: allocation.productId,
            fromHubId: toObjectId(item.fromHubId),
            fromStorageAreaId: item.fromStorageAreaId ? toObjectId(item.fromStorageAreaId) : null,
            toHubId: item.toHubId ? toObjectId(item.toHubId) : null,
            toStorageAreaId: item.toStorageAreaId ? toObjectId(item.toStorageAreaId) : null,
            // Later hops receive a new batch at the receiving hub; only the
            // first hop can name the batch the allocation reserved.
            batchId: item.hopIndex === 0 ? allocation.batchId : null,
            serviceLevel: order.serviceLevel ?? 'standard',
            transportServiceId: order.transportServiceId ?? null,
            status: 'planned',
            shipmentId: null,
            createdAt: now,
            updatedAt: now,
          };
          const { insertedId } = await legPlans.insertOne(document, { session });
          plannedHops.push({ ...document, _id: insertedId });
        }

        const createdShipments = [];

        // Workstream N4: the service's per-vehicle capacity, not the allocation
        // size, decides how many legs a hop leaves as.
        const capacityUnits = service?.capacityUnits ?? null;

        for (const hop of plannedHops.filter((document) => document.hopIndex === 0)) {
          const allocation = allocationById.get(String(hop.allocationId));
          const fromHub = hubById.get(String(hop.fromHubId));
          if (!fromHub?.location) {
            throw new HttpError(
              409,
              'HUB_LOCATION_MISSING',
              PLAN_REASON_MESSAGES.HUB_LOCATION_MISSING,
            );
          }
          const isTransfer = hop.kind === 'transfer';
          const toHub = isTransfer ? hubById.get(String(hop.toHubId)) : null;
          if (isTransfer && !toHub?.location) {
            throw new HttpError(409, 'HUB_LOCATION_MISSING', 'The receiving hub has no map location.');
          }

          createdShipments.push(
            ...(await createHopLegs({
              session,
              organizationId,
              order,
              hop,
              fromHub,
              toHub,
              destination: isTransfer
                ? { point: toHub.location, label: toHub.name }
                : order.destination,
              sources: [{ batchId: allocation.batchId, quantity: hop.quantity }],
              promiseAt: isTransfer ? servicePromiseAt : deliveryPromiseAt,
              capacityUnits,
              suffix: String(allocation._id).slice(-4).toUpperCase(),
              actorId,
              correlationId,
              now,
              collections: { inventory, shipments, legPlans },
            })),
          );

          await allocations.updateOne(
            { _id: allocation._id, status: 'reserved' },
            { $set: { status: 'dispatched', dispatchedAt: now, updatedAt: now } },
            { session },
          );
        }

        const remaining = await allocations.countDocuments(
          { organizationId: organization, orderId: id, status: 'reserved' },
          { session },
        );
        const status =
          remaining === 0
            ? order.status === 'partially_allocated'
              ? 'partially_allocated'
              : 'fulfilled'
            : 'allocated';
        await orders.updateOne(
          { _id: id, organizationId: organization },
          { $set: { status, updatedAt: now } },
          { session },
        );

        await appendDomainEvent(session, {
          organizationId,
          orderId: id,
          eventType: status === 'fulfilled' ? 'order.fulfilled' : 'order.partially_allocated',
          mode: order.mode,
          actorId,
          occurredAt: now,
          payload: {
            status,
            shipmentIds: createdShipments.map((leg) => String(leg._id)),
          },
        });
      });

      return this.findById({ organizationId, orderId });
    },

    // ADR 0022 / workstream N5: receiving a transfer is the gate that lets the
    // customer leg exist. It writes transfer_in at the receiving hub, releases
    // the next planned hop in the same transaction and refuses a second receipt,
    // so a leg can never be counted twice.
    async receiveTransfer({ organizationId, shipmentId, actorId = null, correlationId = null }) {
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
        if (shipment.kind !== 'transfer') {
          throw new HttpError(409, 'NOT_A_TRANSFER', 'Only a hub-to-hub transfer leg can be received.');
        }
        if (shipment.status === 'delivered') {
          throw new HttpError(409, 'TRANSFER_ALREADY_RECEIVED', 'This transfer was already received.');
        }
        if (shipment.status === 'cancelled') {
          throw new HttpError(409, 'TRANSFER_CANCELLED', 'A cancelled transfer cannot be received.');
        }

        // A hop can leave as several parts; every part points at its plan row, so
        // the receipt finds the hop even when it is not the first part.
        const hop = await legPlans.findOne(
          shipment.legPlanId
            ? { _id: shipment.legPlanId, organizationId }
            : { organizationId, shipmentId: id },
          { session },
        );
        if (!hop) {
          throw new HttpError(409, 'TRANSFER_PLAN_MISSING', 'This transfer has no leg plan to complete.');
        }
        // Only the units this vehicle carried arrive now; the rest of the hop is
        // still on another leg.
        const partQuantity = Number(shipment.quantity ?? hop.quantity);

        const order = await orders.findOne(
          { _id: shipment.orderId, organizationId: organization },
          { session },
        );
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');

        const toHub = await hubs.findOne(
          { _id: shipment.toHubId, organizationId: organization },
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
        const link = await db
          .collection('hubStorageAreas')
          .findOne({ organizationId, hubId: toHub._id, storageAreaId: hop.toStorageAreaId }, { session });
        if (!link) {
          throw new HttpError(
            409,
            'HUB_STORAGE_REQUIRED',
            'The receiving hub is no longer attached to the planned storage area.',
          );
        }

        const now = new Date();
        const sourceBatch = hop.batchId
          ? await batches.findById({ organizationId, batchId: hop.batchId, session })
          : null;
        // The receiving hub gets its own batch: stock identity includes the hub
        // and storage area it physically sits in, so the source batch is not
        // rewritten by a transfer.
        const batch = await batches.findOrCreate({
          session,
          organizationId,
          hubId: toHub._id,
          storageAreaId: hop.toStorageAreaId,
          productId: hop.productId,
          lotCode: sourceBatch?.lotCode ?? null,
          expiryAt: sourceBatch?.expiryAt ?? null,
          receivedAt: now,
        });

        await inventory.appendMovement({
          session,
          movement: {
            organizationId,
            mode: order.mode,
            hubId: toHub._id,
            storageAreaId: hop.toStorageAreaId,
            productId: hop.productId,
            batchId: batch._id,
            type: 'transfer_in',
            quantity: partQuantity,
            refType: 'order',
            refId: shipment.orderId,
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
              // The batch this part actually landed in: the next hop dispatches
              // from these batches, not from the unit the last part created.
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
          organizationId,
          shipmentId: id,
          orderId: shipment.orderId,
          eventType: 'shipment.status_changed',
          sourceType: 'operator',
          mode: order.mode,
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
          },
          schemaVersion: 1,
        });
        const storedEvent = await insertEventOnce(session, receiptEvent);
        if (storedEvent.inserted) await enqueueOutbox(session, storedEvent.event);

        // The hop is received only when every part has arrived, so a split hop
        // cannot release the next hop half-loaded.
        const openParts = await shipments.countDocuments(
          { organizationId, legPlanId: hop._id, status: { $ne: 'delivered' } },
          { session },
        );
        if (openParts === 0) {
          await legPlans.updateOne(
            { _id: hop._id },
            { $set: { status: 'received', receivedAt: now, updatedAt: now } },
            { session },
          );
        }

        const nextHop =
          openParts === 0
            ? await legPlans.findOne(
                {
                  organizationId,
                  orderId: shipment.orderId,
                  allocationId: hop.allocationId,
                  sequence: hop.sequence + 1,
                },
                { session },
              )
            : null;

        if (nextHop) {
          const nextToHub = nextHop.toHubId
            ? await hubs.findOne({ _id: nextHop.toHubId, organizationId: organization }, { session })
            : null;
          const isTransfer = nextHop.kind === 'transfer';
          if (isTransfer && !nextToHub?.location) {
            throw new HttpError(409, 'HUB_LOCATION_MISSING', 'The next hub has no map location.');
          }

          const nextService = nextHop.transportServiceId
            ? await transportServices.findOne(
                { _id: nextHop.transportServiceId, organizationId: organization },
                { session },
              )
            : null;
          const nextServicePromiseAt = nextService
            ? new Date(now.getTime() + Number(nextService.transitHours) * 3_600_000)
            : null;

          // The stock leaves from the batches this hop actually arrived in. A hop
          // split into parts is booked into one batch per receipt, so the next
          // hop consumes exactly those units instead of assuming one batch.
          const arrivedParts = await shipments
            .find({ organizationId, legPlanId: hop._id }, { session })
            .toArray();
          const sources =
            arrivedParts.length > 0
              ? arrivedParts.map((part) => ({
                  batchId: part.receivedBatchId ?? batch._id,
                  quantity: Number(part.quantity ?? hop.quantity),
                }))
              : [{ batchId: batch._id, quantity: nextHop.quantity }];

          await legPlans.updateOne(
            { _id: nextHop._id },
            {
              $set: {
                batchId: sources[0].batchId,
                fromStorageAreaId: hop.toStorageAreaId,
                updatedAt: now,
              },
            },
            { session },
          );
          await createHopLegs({
            session,
            organizationId,
            order,
            hop: { ...nextHop, fromStorageAreaId: hop.toStorageAreaId },
            sources,
            fromHub: toHub,
            toHub: isTransfer ? nextToHub : null,
            destination: isTransfer
              ? { point: nextToHub.location, label: nextToHub.name }
              : order.destination,
            promiseAt: isTransfer
              ? nextServicePromiseAt
              : (order.requestedDeliveryTo ?? nextServicePromiseAt),
            capacityUnits: nextService?.capacityUnits ?? null,
            suffix: String(batch._id).slice(-4).toUpperCase(),
            actorId,
            correlationId,
            now,
            collections: { inventory, shipments, legPlans },
          });
        }

        await appendDomainEvent(session, {
          organizationId,
          orderId: shipment.orderId,
          eventType: 'inventory.transferred',
          mode: order.mode,
          actorId,
          occurredAt: now,
          payload: {
            shipmentId: String(id),
            hubId: String(toHub._id),
            quantity: partQuantity,
            nextHop: nextHop ? nextHop.kind : null,
          },
        });

        // The caller needs to know whether the hop is now complete: a split hop
        // releases nothing until its last part arrives.
        received = {
          shipment: updatedShipment,
          orderId: String(shipment.orderId),
          hopComplete: openParts === 0,
          remainingParts: openParts,
        };
      });

      return received;
    },

    async releaseExpiredReservations({ organizationId, now = new Date() }) {
      const organization = toObjectId(organizationId);
      if (!organization) return { released: 0 };

      const expired = await allocations
        .find({
          organizationId: organization,
          status: 'reserved',
          reservedUntil: { $lte: now },
        })
        .limit(500)
        .toArray();

      let released = 0;
      for (const allocation of expired) {
        const order = await orders.findOne({ _id: allocation.orderId, organizationId: organization });
        if (!order) continue;

        await withTransaction(db, async (session) => {
          await inventory.appendMovement({
            session,
            movement: {
              organizationId,
              mode: order.mode,
              hubId: allocation.hubId,
              storageAreaId: allocation.storageAreaId,
              productId: allocation.productId,
              batchId: allocation.batchId,
              type: 'reservation_release',
              quantity: allocation.quantity,
              refType: 'order',
              refId: allocation.orderId,
              occurredAt: now,
              effectiveAt: now,
            },
          });
          await allocations.updateOne(
            { _id: allocation._id, status: 'reserved' },
            { $set: { status: 'cancelled', updatedAt: now } },
            { session },
          );
          const active = await allocations.countDocuments(
            {
              organizationId: organization,
              orderId: allocation.orderId,
              status: { $in: ['reserved', 'dispatched'] },
            },
            { session },
          );
          if (active === 0) {
            await orders.updateOne(
              { _id: allocation.orderId, organizationId: organization },
              { $set: { status: 'placed', updatedAt: now } },
              { session },
            );
          }
        });
        released += 1;
      }

      return { released };
    },
  };
}

// A hub can only receive a transfer into a storage area that is attached to it.
// One deterministic zone per hub (alphabetical) keeps planning reproducible.
async function firstStorageZoneByHub({ db, organizationId, session }) {
  const links = await db
    .collection('hubStorageAreas')
    .find({ organizationId }, { session })
    .sort({ hubId: 1 })
    .toArray();
  const zoneRows = await db
    .collection('storageAreas')
    .find({ organizationId }, { session })
    .sort({ name: 1 })
    .toArray();
  const zoneOrder = new Map(zoneRows.map((zone, index) => [String(zone._id), index]));

  const result = new Map();
  const ordered = [...links].sort(
    (left, right) =>
      (zoneOrder.get(String(left.storageAreaId)) ?? Number.MAX_SAFE_INTEGER) -
      (zoneOrder.get(String(right.storageAreaId)) ?? Number.MAX_SAFE_INTEGER),
  );
  for (const link of ordered) {
    const key = String(link.hubId);
    if (!result.has(key)) result.set(key, link.storageAreaId);
  }
  return result;
}

// Workstream N4: turning one planned hop into its legs. With a service capacity
// the hop leaves as ceil(quantity / capacity) parts that share the plan row and
// sum exactly to the hop's quantity; without one it stays a single leg. The stock
// movement is written per part, so the ledger keeps the split the operator sees.
async function createHopLegs({
  session,
  organizationId,
  order,
  hop,
  sources,
  fromHub,
  toHub,
  destination,
  promiseAt,
  capacityUnits,
  suffix,
  actorId,
  correlationId,
  now,
  collections,
}) {
  const { inventory, shipments, legPlans } = collections;
  // Stock leaves from the batches it physically sits in: the allocation's batch
  // on the first hop, and the batches a received hop arrived in on later hops.
  const loads = [];
  for (const source of sources) {
    for (const quantity of splitLegQuantities(source.quantity, capacityUnits)) {
      loads.push({ batchId: source.batchId, quantity });
    }
  }
  const partCount = loads.length;
  const isTransfer = hop.kind === 'transfer';
  const orderId = order._id ?? order.id;
  const created = [];

  for (const [index, load] of loads.entries()) {
    const { batchId, quantity } = load;
    const partIndex = index + 1;

    await inventory.appendMovement({
      session,
      movement: {
        organizationId,
        mode: order.mode,
        hubId: hop.fromHubId,
        storageAreaId: hop.fromStorageAreaId ?? null,
        productId: hop.productId,
        batchId,
        type: isTransfer ? 'transfer_out' : 'dispatch',
        quantity,
        refType: 'order',
        refId: orderId,
        actorId,
        correlationId,
        occurredAt: now,
        effectiveAt: now,
      },
    });

    const reference = legReference(order, hop.kind, hop.sequence, suffix, {
      partIndex,
      partCount,
    });
    const shipment = buildLegDocument({
      organizationId,
      order,
      reference,
      kind: hop.kind,
      fromHub,
      toHub,
      destination,
      serviceLevel: hop.serviceLevel,
      transportServiceId: hop.transportServiceId,
      expectedDeliveryAt: promiseAt,
      legPlanId: hop._id,
      partIndex,
      partCount,
      quantity,
      now,
    });
    const { insertedId } = await shipments.insertOne(shipment, { session });
    shipment._id = insertedId;
    created.push(shipment);

    const event = buildEnvelope({
      organizationId,
      shipmentId: insertedId,
      orderId,
      eventType: 'shipment.created',
      sourceType: 'operator',
      mode: order.mode,
      occurredAt: now,
      effectiveAt: now,
      receivedAt: now,
      sequence: 1,
      location: fromHub.location,
      locationType: 'operator_reported',
      actorId,
      payload: {
        orderId: String(orderId),
        allocationId: hop.allocationId ? String(hop.allocationId) : null,
        kind: hop.kind,
        toHubId: isTransfer ? String(toHub._id) : null,
        partIndex,
        partCount,
        quantity,
      },
      schemaVersion: 1,
    });
    const stored = await insertEventOnce(session, event);
    if (stored.inserted) await enqueueOutbox(session, stored.event);

    await appendDomainEvent(session, {
      organizationId,
      orderId,
      eventType: 'inventory.dispatched',
      mode: order.mode,
      actorId,
      occurredAt: now,
      payload: {
        allocationId: hop.allocationId ? String(hop.allocationId) : null,
        shipmentId: String(insertedId),
        kind: hop.kind,
        quantity,
        partIndex,
        partCount,
      },
    });
  }

  // Every part points at this one plan row, so the chain never forks.
  await legPlans.updateOne(
    { _id: hop._id },
    {
      $set: {
        status: 'created',
        shipmentId: created[0]?._id ?? null,
        shipmentIds: created.map((leg) => leg._id),
        updatedAt: now,
      },
    },
    { session },
  );

  return created;
}

// A part resolves its hop through `legPlanId`; older legs resolve through
// `shipmentId`. Both point at the same plan row.
function hopByShipment(planRows) {
  const byShipment = new Map();
  for (const plan of planRows) {
    const ids = new Set(
      [plan.shipmentId, ...(plan.shipmentIds ?? [])].filter(Boolean).map(String),
    );
    for (const shipmentId of ids) byShipment.set(shipmentId, plan);
  }
  return byShipment;
}

// One shipment per hop, or per part when the service capacity splits the hop.
// The operator hands the stock over when the leg is created, so the hub's own
// coordinates are an observed position, not an estimate; without it the leg
// exists but cannot be plotted (ADR 0022).
function buildLegDocument({
  organizationId,
  order,
  reference,
  kind,
  fromHub,
  toHub,
  destination,
  serviceLevel,
  transportServiceId,
  expectedDeliveryAt,
  legPlanId = null,
  partIndex = null,
  partCount = null,
  quantity = null,
  now,
}) {
  return {
    organizationId,
    reference,
    referenceNormalized: normalizeReference(reference),
    mode: order.mode,
    kind,
    orderId: order._id ?? order.id,
    legPlanId: legPlanId ?? null,
    partIndex,
    partCount,
    quantity,
    serviceLevel: serviceLevel ?? 'standard',
    transportServiceId: transportServiceId ?? null,
    fromHubId: fromHub._id,
    toHubId: toHub ? toHub._id : null,
    status: 'created',
    carrierId: null,
    origin: { point: fromHub.location, label: fromHub.name },
    destination,
    // A GeoJSON Point, like every other shipment record: the 2dsphere index,
    // the resource mapper and the event envelope all read it as one.
    currentLocation: fromHub.location,
    locationType: 'operator_reported',
    locationObservedAt: now,
    locationAccuracyMeters: null,
    plannedRoute: null,
    expectedDeliveryAt: expectedDeliveryAt ?? null,
    deliveredAt: null,
    exception: null,
    lastEventSequence: 1,
    createdAt: now,
    updatedAt: now,
  };
}

function legReference(order, kind, sequence, suffix, part = null) {
  const tag = kind === 'transfer' ? 'T' : 'L';
  // Parts of one hop must not share a reference: the shipments collection is
  // unique on (organization, mode, referenceNormalized).
  const partTag = part && part.partCount > 1 ? `P${part.partIndex}` : '';
  return `${order.reference.slice(0, 44)}-${tag}${sequence}-${suffix}${partTag}`;
}

function hubSummaryById(hubById, hubId) {
  if (!hubId) return null;
  const hub = hubById.get(String(hubId));
  if (!hub) return { id: String(hubId), name: null, role: null };
  return {
    id: String(hub._id),
    name: hub.name ?? null,
    role: hub.networkRole ?? hub.tier ?? null,
  };
}

// The hub that can consolidate a non-major's stock for a cross-zone move.
function zoneMajorOf(hub, hubById, majorByZone) {
  if (hubRole(hub) === 'satellite') {
    const parent = hub?.parentHubId ? hubById.get(String(hub.parentHubId)) : null;
    return parent && hubRole(parent) === 'major' ? parent : null;
  }
  if (!hub?.networkZoneId) return null;
  return majorByZone.get(String(hub.networkZoneId)) ?? null;
}

// N8: the plan read and the journey agree on what a hop status means. A hop
// with no leg is planned, a hop with a leg is on the road, a received transfer
// is in the hub, and a delivered customer leg is done.
function hopStatus({ stored, legs, kind }) {
  if (kind === 'delivery' && legs.length > 0 && legs.every((leg) => leg.status === 'delivered')) {
    return 'delivered';
  }
  if (stored?.status === 'received') return 'received';
  if (legs.length > 0) return 'active';
  return 'planned';
}

function routeHubSummary(hubById, hubId, zoneNameById) {
  if (!hubId) return null;
  const hub = hubById.get(String(hubId));
  if (!hub) return { id: String(hubId), name: null, role: null, zoneName: null };
  const zoneId = zoneOfHub(hub, hubById);
  return {
    id: String(hub._id),
    name: hub.name ?? null,
    role: hub.networkRole ?? hub.tier ?? null,
    zoneName: zoneId ? (zoneNameById.get(zoneId) ?? null) : null,
  };
}

function toIsoValue(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function compareCandidates(left, right) {
  if (left.score !== right.score) return left.score - right.score;
  const leftExpiry = left.expiryAt ? new Date(left.expiryAt).getTime() : Number.MAX_SAFE_INTEGER;
  const rightExpiry = right.expiryAt ? new Date(right.expiryAt).getTime() : Number.MAX_SAFE_INTEGER;
  if (leftExpiry !== rightExpiry) return leftExpiry - rightExpiry;
  return String(left.batch._id).localeCompare(String(right.batch._id));
}

async function hydrateOrder({
  organizationId,
  order,
  linesCollection,
  allocations,
  shipments,
  products,
  session,
}) {
  const lines = await linesCollection
    .find({ organizationId, orderId: order._id }, session ? { session } : {})
    .sort({ _id: 1 })
    .toArray();
  const allocationRows = await allocations
    .find({ organizationId, orderId: order._id }, session ? { session } : {})
    .sort({ createdAt: 1, _id: 1 })
    .toArray();
  const shipmentRows = await shipments
    .find({ organizationId, orderId: order._id }, session ? { session } : {})
    .sort({ createdAt: 1 })
    .toArray();
  const productRows = await products.listByIds({
    organizationId,
    productIds: lines.map((line) => line.productId),
  });
  const productById = new Map(productRows.map((product) => [String(product._id), product]));
  const allocatedByLine = new Map();

  for (const allocation of allocationRows) {
    if (allocation.status !== 'reserved' && allocation.status !== 'dispatched') continue;
    const key = String(allocation.orderLineId);
    allocatedByLine.set(key, (allocatedByLine.get(key) ?? 0) + allocation.quantity);
  }

  const journey = buildJourney({
    order,
    allocations: allocationRows,
    shipments: shipmentRows,
  });

  return {
    ...order,
    progress: { stage: journey.stage, percent: journey.progressPercent },
    lines: lines.map((line) => ({
      ...line,
      productName: productById.get(String(line.productId))?.name ?? null,
      sku: productById.get(String(line.productId))?.sku ?? null,
      allocatedQuantity: allocatedByLine.get(String(line._id)) ?? 0,
    })),
    allocations: allocationRows,
    shipments: shipmentRows.map((shipment) => ({
      id: String(shipment._id),
      reference: shipment.reference,
      kind: shipment.kind,
      status: shipment.status,
      mode: shipment.mode,
      fromHubId: shipment.fromHubId ? String(shipment.fromHubId) : null,
      toHubId: shipment.toHubId ? String(shipment.toHubId) : null,
      // Workstream N4: one hop can be several shipment parts.
      legPlanId: shipment.legPlanId ? String(shipment.legPlanId) : null,
      partIndex: shipment.partIndex ?? null,
      partCount: shipment.partCount ?? null,
      quantity: shipment.quantity ?? null,
      serviceLevel: shipment.serviceLevel ?? null,
      transportServiceId: shipment.transportServiceId
        ? String(shipment.transportServiceId)
        : null,
      expectedDeliveryAt: shipment.expectedDeliveryAt ?? null,
      deliveredAt: shipment.deliveredAt ?? null,
      origin: shipment.origin ?? null,
      destination: shipment.destination ?? null,
      createdAt: shipment.createdAt ?? null,
      updatedAt: shipment.updatedAt ?? null,
      currentLocation: shipment.currentLocation ?? null,
      locationType: shipment.locationType ?? 'unknown',
      locationObservedAt: shipment.locationObservedAt ?? null,
    })),
  };
}
