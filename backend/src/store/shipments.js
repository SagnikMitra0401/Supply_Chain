import { HttpError } from '../auth/httpError.js';
import { ValidationError } from '../domain/validation.js';
import { openExceptionRecord } from '../domain/exceptions.js';
import { validateShipmentInput } from '../domain/shipments.js';
import { normalizeReference } from '../domain/reference.js';
import { FRESHNESS_THRESHOLDS_MS } from '../domain/shipmentFilters.js';
import { buildEnvelope } from '../events/envelope.js';
import { enqueueOutbox } from '../events/outbox.js';
import { insertEventOnce } from '../events/store.js';
import { toObjectId } from '../lib/ids.js';

export function createShipmentStore(db) {
  const shipments = db.collection('shipments');
  const carriers = db.collection('carriers');
  const trackingEvents = db.collection('trackingEvents');
  const auditLogs = db.collection('auditLogs');

  async function appendEvent(
    session,
    {
      shipment,
      eventType,
      fromStatus = null,
      toStatus = null,
      carrierId = null,
      note = null,
      actorId = null,
      correlationId = null,
      occurredAt,
      eventId = null,
      idempotencyKey = null,
      payload = {},
    },
  ) {
    const event = buildEnvelope({
      eventId: eventId ?? undefined,
      idempotencyKey: idempotencyKey ?? undefined,
      organizationId: shipment.organizationId,
      shipmentId: shipment._id,
      eventType,
      sourceType: 'operator',
      mode: shipment.mode,
      occurredAt,
      effectiveAt: occurredAt,
      receivedAt: new Date(),
      sequence: shipment.lastEventSequence,
      location: shipment.currentLocation ?? null,
      locationType: shipment.locationType ?? 'unknown',
      actorId,
      payload,
      schemaVersion: 1,
    });

    const document = {
      ...event,
      fromStatus,
      toStatus,
      carrierId,
      note,
      correlationId: correlationId ?? null,
    };

    const existing = await insertEventOnce(session, document);
    if (existing.inserted) await enqueueOutbox(session, document);
    return existing.event;
  }

  async function appendAudit(
    session,
    {
      organizationId,
      actorId = null,
      action,
      resourceId,
      reason = null,
      correlationId = null,
      occurredAt,
      metadata = {},
    },
  ) {
    await auditLogs.insertOne(
      {
        organizationId,
        actorType: actorId ? 'user' : 'system',
        actorId: actorId ?? null,
        action,
        resourceType: 'shipment',
        resourceId,
        reason,
        correlationId: correlationId ?? null,
        occurredAt,
        metadata,
      },
      { session },
    );
  }

  return {
    async create({ organizationId, input, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateShipmentInput(input);
      const now = new Date();
      const document = {
        organizationId: organization,
        reference: fields.reference,
        referenceNormalized: fields.referenceNormalized,
        mode: fields.mode,
        kind: fields.kind,
        orderId: fields.orderId,
        fromHubId: fields.fromHubId,
        toHubId: fields.toHubId,
        status: 'created',
        carrierId: fields.carrierId,
        origin: fields.origin,
        destination: fields.destination,
        currentLocation: null,
        locationType: 'unknown',
        locationObservedAt: null,
        locationAccuracyMeters: null,
        plannedRoute: null,
        expectedDeliveryAt: fields.expectedDeliveryAt,
        deliveredAt: null,
        exception: null,
        lastEventSequence: 1,
        createdAt: now,
        updatedAt: now,
      };

      try {
        return await withTransaction(db, async (session) => {
          if (fields.carrierId) {
            const carrier = await carriers.findOne(
              { _id: fields.carrierId, organizationId: organization },
              { session },
            );
            if (!carrier) {
              throw new HttpError(404, 'CARRIER_NOT_FOUND', 'Carrier was not found.');
            }
          }

          const { insertedId } = await shipments.insertOne(document, { session });
          const created = { ...document, _id: insertedId };

          await appendEvent(session, {
            shipment: created,
            eventType: 'shipment.created',
            toStatus: 'created',
            actorId,
            correlationId,
            occurredAt: now,
          });

          await appendAudit(session, {
            organizationId: organization,
            actorId,
            action: 'shipment.created',
            resourceId: insertedId,
            correlationId,
            occurredAt: now,
            metadata: { mode: document.mode, reference: document.reference },
          });

          return created;
        });
      } catch (error) {
        throw mapDuplicateReference(error);
      }
    },

    async list({ organizationId, filters = {}, limit = 50 }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];

      const capped = Math.min(Math.max(Number(limit) || 50, 1), 100);
      return shipments
        .find(buildFilter(organization, filters))
        .sort({ createdAt: -1, _id: -1 })
        .limit(capped)
        .toArray();
    },

    async listForMap({ organizationId, filters = {}, bbox, limit = 200 }) {
      const organization = toObjectId(organizationId);
      if (!organization || !bbox) return { shipments: [], truncated: false };

      const capped = Math.min(Math.max(Number(limit) || 200, 1), 500);
      const filter = buildFilter(organization, filters);
      // A freshness filter already constrains currentLocation (or requires it to
      // be null). Keep that constraint in `$and` so the viewport box below does
      // not overwrite it.
      if (filter.currentLocation) {
        filter.$and = [{ currentLocation: filter.currentLocation }];
      }
      filter.currentLocation = {
        $geoWithin: {
          $box: [
            [bbox.west, bbox.south],
            [bbox.east, bbox.north],
          ],
        },
      };

      const rows = await shipments
        .find(filter)
        .sort({ updatedAt: -1, _id: -1 })
        .limit(capped + 1)
        .toArray();

      return { shipments: rows.slice(0, capped), truncated: rows.length > capped };
    },

    async findById({ organizationId, shipmentId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return null;
      return shipments.findOne({ _id: id, organizationId: organization });
    },

    async findByReference({ organizationId, mode, reference }) {
      const organization = toObjectId(organizationId);
      if (!organization || typeof reference !== 'string') return null;
      return shipments.findOne({
        organizationId: organization,
        mode,
        referenceNormalized: normalizeReference(reference),
      });
    },

    async transition({
      organizationId,
      shipmentId,
      fromStatus,
      toStatus,
      note = null,
      actorId = null,
      correlationId = null,
    }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return null;

      return withTransaction(db, async (session) => {
        const now = new Date();
        const changes = { status: toStatus, updatedAt: now };
        if (toStatus === 'delivered') changes.deliveredAt = now;
        if (toStatus === 'exception') {
          changes.exception = openExceptionRecord({ actorId, at: now });
        }

        const updated = await shipments.findOneAndUpdate(
          { _id: id, organizationId: organization, status: fromStatus },
          { $set: changes, $inc: { lastEventSequence: 1 } },
          { returnDocument: 'after', session },
        );
        if (!updated) return null;

        await appendEvent(session, {
          shipment: updated,
          eventType: 'shipment.status_changed',
          fromStatus,
          toStatus,
          note,
          actorId,
          correlationId,
          occurredAt: now,
        });

        await appendAudit(session, {
          organizationId: organization,
          actorId,
          action: 'shipment.status_changed',
          resourceId: id,
          reason: note,
          correlationId,
          occurredAt: now,
          metadata: { fromStatus, toStatus },
        });

        return updated;
      });
    },

    async acknowledgeException({
      organizationId,
      shipmentId,
      note = null,
      actorId = null,
      correlationId = null,
    }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return null;

      return withTransaction(db, async (session) => {
        const previous = await shipments.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!previous) return null;

        const now = new Date();
        const updated = await shipments.findOneAndUpdate(
          { _id: id, organizationId: organization, 'exception.state': 'open' },
          {
            $set: {
              'exception.state': 'acknowledged',
              'exception.acknowledgedAt': now,
              'exception.acknowledgedBy': actorId ?? null,
              updatedAt: now,
            },
            $inc: { lastEventSequence: 1 },
          },
          { returnDocument: 'after', session },
        );
        if (!updated) return null;

        await appendEvent(session, {
          shipment: updated,
          eventType: 'shipment.exception_acknowledged',
          note,
          actorId,
          correlationId,
          occurredAt: now,
        });

        await appendAudit(session, {
          organizationId: organization,
          actorId,
          action: 'shipment.exception_acknowledged',
          resourceId: id,
          reason: note,
          correlationId,
          occurredAt: now,
          metadata: { previousState: previous.exception.state, state: 'acknowledged' },
        });

        return updated;
      });
    },

    async resolveException({
      organizationId,
      shipmentId,
      note,
      actorId = null,
      correlationId = null,
    }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return null;

      return withTransaction(db, async (session) => {
        const previous = await shipments.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!previous) return null;

        const now = new Date();
        const updated = await shipments.findOneAndUpdate(
          {
            _id: id,
            organizationId: organization,
            'exception.state': { $in: ['open', 'acknowledged'] },
          },
          {
            $set: {
              'exception.state': 'resolved',
              'exception.resolvedAt': now,
              'exception.resolvedBy': actorId ?? null,
              'exception.resolutionNote': note,
              updatedAt: now,
            },
            $inc: { lastEventSequence: 1 },
          },
          { returnDocument: 'after', session },
        );
        if (!updated) return null;

        await appendEvent(session, {
          shipment: updated,
          eventType: 'shipment.exception_resolved',
          note,
          actorId,
          correlationId,
          occurredAt: now,
        });

        await appendAudit(session, {
          organizationId: organization,
          actorId,
          action: 'shipment.exception_resolved',
          resourceId: id,
          reason: note,
          correlationId,
          occurredAt: now,
          metadata: { previousState: previous.exception.state, state: 'resolved' },
        });

        return updated;
      });
    },

    async addNote({ organizationId, shipmentId, note, actorId = null, correlationId = null }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return null;

      return withTransaction(db, async (session) => {
        const now = new Date();
        // A note is an operational update: it moves the shipment's updatedAt so
        // the list order reflects it, without touching status or location.
        const updated = await shipments.findOneAndUpdate(
          { _id: id, organizationId: organization },
          { $set: { updatedAt: now }, $inc: { lastEventSequence: 1 } },
          { returnDocument: 'after', session },
        );
        if (!updated) return null;

        await appendEvent(session, {
          shipment: updated,
          eventType: 'shipment.note_added',
          note,
          actorId,
          correlationId,
          occurredAt: now,
        });

        await appendAudit(session, {
          organizationId: organization,
          actorId,
          action: 'shipment.note_added',
          resourceId: id,
          reason: note,
          correlationId,
          occurredAt: now,
          metadata: {},
        });

        return updated;
      });
    },

    async assignCarrier({
      organizationId,
      shipmentId,
      carrierId,
      note = null,
      actorId = null,
      correlationId = null,
    }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      const carrier = toObjectId(carrierId);
      if (!organization || !id || !carrier) return null;

      return withTransaction(db, async (session) => {
        const exists = await carriers.findOne(
          { _id: carrier, organizationId: organization },
          { session },
        );
        if (!exists) {
          throw new HttpError(404, 'CARRIER_NOT_FOUND', 'Carrier was not found.');
        }

        const previous = await shipments.findOne(
          { _id: id, organizationId: organization },
          { session },
        );
        if (!previous) return null;

        const now = new Date();
        const updated = await shipments.findOneAndUpdate(
          { _id: id, organizationId: organization },
          { $set: { carrierId: carrier, updatedAt: now }, $inc: { lastEventSequence: 1 } },
          { returnDocument: 'after', session },
        );
        if (!updated) return null;

        await appendEvent(session, {
          shipment: updated,
          eventType: 'shipment.carrier_assigned',
          carrierId: carrier,
          note,
          actorId,
          correlationId,
          occurredAt: now,
        });

        await appendAudit(session, {
          organizationId: organization,
          actorId,
          action: 'shipment.carrier_assigned',
          resourceId: id,
          reason: note,
          correlationId,
          occurredAt: now,
          metadata: {
            carrierId: String(carrier),
            previousCarrierId: previous.carrierId ? String(previous.carrierId) : null,
          },
        });

        return updated;
      });
    },

    async listAuditLogs({ organizationId, shipmentId, limit = 100 }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return [];

      const capped = Math.min(Math.max(Number(limit) || 100, 1), 200);
      return auditLogs
        .find({ organizationId: organization, resourceType: 'shipment', resourceId: id })
        .sort({ occurredAt: 1, _id: 1 })
        .limit(capped)
        .toArray();
    },

    async listEvents({ organizationId, shipmentId, limit = 100 }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(shipmentId);
      if (!organization || !id) return [];

      const capped = Math.min(Math.max(Number(limit) || 100, 1), 200);
      return trackingEvents
        .find({ organizationId: organization, shipmentId: id })
        .sort({ sequence: 1 })
        .limit(capped)
        .toArray();
    },
  };
}

function buildFilter(organization, filters) {
  const filter = { organizationId: organization };

  if (filters.status) filter.status = filters.status;
  if (filters.mode) filter.mode = filters.mode;
  if (filters.carrierId) filter.carrierId = filters.carrierId;

  if (filters.updatedAfter || filters.updatedBefore) {
    filter.updatedAt = {};
    if (filters.updatedAfter) filter.updatedAt.$gte = filters.updatedAfter;
    if (filters.updatedBefore) filter.updatedAt.$lte = filters.updatedBefore;
  }

  if (filters.search) {
    filter.referenceNormalized = { $regex: escapeRegex(normalizeReference(filters.search)) };
  }

  if (filters.freshness) applyFreshness(filter, filters.freshness, new Date());

  return filter;
}

// Classifies from locationObservedAt at the server's clock, mirroring
// freshnessState() in frontend/src/map/markers.js. A shipment without a
// current location, or with a location but no observation time, is `unknown`.
function applyFreshness(filter, freshness, now) {
  if (freshness === 'unknown') {
    filter.$or = [{ currentLocation: null }, { locationObservedAt: null }];
    return;
  }

  const agingCutoff = new Date(now.getTime() - FRESHNESS_THRESHOLDS_MS.aging);
  const staleCutoff = new Date(now.getTime() - FRESHNESS_THRESHOLDS_MS.stale);
  filter.currentLocation = { $ne: null };

  if (freshness === 'fresh') {
    filter.locationObservedAt = { $gte: agingCutoff };
    return;
  }

  if (freshness === 'aging') {
    filter.locationObservedAt = { $gte: staleCutoff, $lt: agingCutoff };
    return;
  }

  filter.locationObservedAt = { $lt: staleCutoff };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withTransaction(db, work) {
  return db.client.withSession((session) => session.withTransaction(() => work(session)));
}

function mapDuplicateReference(error) {
  if (error?.code === 11000) {
    return new HttpError(
      409,
      'SHIPMENT_REFERENCE_TAKEN',
      'A shipment with this reference already exists for this mode.',
    );
  }
  return error;
}
