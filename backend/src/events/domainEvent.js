import { buildEnvelope } from './envelope.js';
import { enqueueOutbox } from './outbox.js';
import { insertEventOnce } from './store.js';

// Fulfillment events are not shipment timeline rows: they carry an order id but
// no shipment id. The trackingEvents unique index is partial on shipmentId so
// these rows do not collide with each other (see db/indexes.js).
export async function appendDomainEvent(
  session,
  {
    organizationId,
    eventType,
    mode,
    orderId = null,
    actorId = null,
    occurredAt = new Date(),
    payload = {},
  },
) {
  const event = buildEnvelope({
    organizationId,
    orderId,
    eventType,
    sourceType: 'operator',
    mode,
    occurredAt,
    effectiveAt: occurredAt,
    receivedAt: new Date(),
    sequence: 0,
    location: null,
    locationType: 'unknown',
    actorId,
    payload,
    schemaVersion: 1,
  });

  const existing = await insertEventOnce(session, event);
  if (existing.inserted) await enqueueOutbox(session, existing.event);
  return existing.event;
}
