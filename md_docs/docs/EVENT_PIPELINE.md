# Event Ingestion and Processing Pipeline

## 1. Canonical event envelope

All sources (carrier, GPS, operator and simulator) are normalized into a common envelope before domain processing.

Illustrative shape (not a final API schema):

```json
{
  "eventId": "stable-source-or-generated-id",
  "idempotencyKey": "organization-source-event-key",
  "organizationId": "org-id",
  "shipmentId": "shipment-id",
  "eventType": "shipment.location_updated",
  "sourceType": "carrier",
  "sourceId": "carrier-integration-id",
  "mode": "live",
  "occurredAt": "2026-12-03T10:15:00.000Z",
  "receivedAt": "2026-12-03T10:15:02.000Z",
  "sequence": 42,
  "location": {
    "type": "Point",
    "coordinates": [88.3639, 22.5726]
  },
  "locationType": "gps",
  "payload": {}
}
```

Payload is illustrative. Validate with a versioned schema. Do not trust a client-provided organization ID, source identity or mode without server-side authentication/authorization.

### 1a. Full event vocabulary (Phase 2 must cover all of these)

The pipeline is built once, against the vocabulary the product needs — not against
`shipment.*` only, because fulfillment cannot be retrofitted without a schema
version bump (ADR 0011, ADR 0012). Namespaced event types:

- `shipment.created`, `shipment.status_changed`, `shipment.carrier_assigned`, `shipment.note_added`, `shipment.exception_acknowledged`, `shipment.exception_resolved`, `shipment.location_updated`
- `order.placed`, `order.allocated`, `order.partially_allocated`, `order.fulfilled`, `order.cancelled`
- `inventory.received`, `inventory.reserved`, `inventory.reservation_released`, `inventory.dispatched`, `inventory.transferred`, `inventory.written_off`, `inventory.adjusted`
- `batch.expired`, `batch.at_risk`
- `transfer.dispatched`, `transfer.received`

Order progress adds **no** event type: the journey is derived from allocations and legs
(ADR 0022), so there is no `order.stage_changed` to keep consistent. Hub-to-hub execution
(workstream N5) publishes `shipment.created` for every leg it creates,
`shipment.status_changed` when a transfer is received, and `inventory.dispatched` /
`inventory.transferred` for the fulfillment side; the receive action needs no bespoke
event type.
- `return.requested`, `return.approved`, `return.received`, `return.inspected`, `return.closed`, `return.denied`
- `replenishment.proposed`, `replenishment.approved`, `replenishment.rejected`
- `production.rate_changed`, `production.disruption_started`, `production.disruption_recovered`
- `capacity.threshold_reached`, `capacity.exceeded`

Rules:
- Every stock change is expressed as a movement event whose payload names the
  `movementId`, so the ledger and the event stream cannot diverge.
- Events carry `effectiveAt` (clock-aware) in addition to `occurredAt` and
  `receivedAt`, because the replenishment engine may run on an accelerated clock (ADR 0013).
- A return event chain is terminal: `return.closed` and `return.denied` are the
  only end states, and neither may be followed by another event for the same RMA.

**Phase 1 status.** Only the operator path is implemented: a shipment mutation writes a
`trackingEvents` document synchronously in its MongoDB transaction
(`appendEvent` in `backend/src/store/shipments.js`). There is no carrier/GPS ingestion,
outbox relay, BullMQ consumer or replay yet. The actual Phase 1 fields are listed in
[`DATA_MODEL.md`](DATA_MODEL.md) `trackingEvents`; `idempotencyKey`, `sourceId`,
`processedAt`, `processingStatus` and `normalizedPayload` in the envelope above are Phase 2.

## 2. Event lifecycle

1. Authenticate source/user.
2. Apply rate and payload-size limits.
3. Validate schema and timestamp bounds.
4. Resolve organization and shipment authorization.
5. Normalize provider-specific status and coordinates.
6. Persist event and outbox record.
7. Relay outbox item to BullMQ using deterministic job ID.
8. Process idempotently.
9. Apply domain state transition and update shipment snapshot.
10. Publish minimal authorized real-time update.
11. Mark processing outcome and metrics.
12. Retain/retry failed work according to policy.

## 3. Delivery guarantees

Design for **at-least-once delivery**. A queue or network can redeliver a message. The consumer must be idempotent.

Do not promise exactly-once end-to-end delivery.

## 4. Idempotency

- Require a stable event identifier from providers where possible.
- Otherwise derive a documented idempotency key from source identity and provider event identity; avoid fragile hashing of arbitrary JSON if field order/format can change.
- Enforce uniqueness in MongoDB.
- A duplicate should return/resolve to the original logical event.
- BullMQ job ID should be deterministic from the event identity.
- Worker must still verify processing state; queue job IDs alone are not the correctness boundary.

## 5. Ordering and stale events

- Store `occurredAt`, `receivedAt` and `processedAt` separately.
- Prefer provider sequence/version when reliable.
- Do not assume arrival order equals occurrence order.
- Keep late events in history.
- Apply state transitions through domain rules.
- Do not regress a delivered shipment to in-transit because a delayed scan arrived later.
- Location freshness is separate from lifecycle status.
- If source has no reliable sequence, use explicit precedence rules and flag ambiguous events for review.

## 6. Outbox pattern

Persist the tracking event and an outbox record in the same MongoDB transaction where supported.

A relay:
- Claims pending outbox records atomically.
- Enqueues BullMQ jobs with deterministic IDs.
- Retries transient failures with exponential backoff and jitter.
- Marks successful publication.
- Stops retrying after configured attempts and routes to a dead-letter workflow.
- Is safe to run more than once.

If transaction support is not available in a target cluster/configuration, document and test the alternative. Never perform an unprotected "write database, then publish queue" dual write and call it reliable.

## 7. Retry and dead-letter policy

Retry transient errors such as network timeouts, rate limits and temporary provider outages. Use bounded exponential backoff with jitter.

Do not endlessly retry permanent validation failures. Store a safe error code, quarantine the event and expose it for operator/developer review.

Dead-letter records must support:
- Search by event/shipment/source.
- Failure reason and attempt count.
- Controlled replay after correction.
- Audit of replay action.
- No exposure of secrets or unnecessary PII.

## 8. Replay and rebuild

Provide a restricted maintenance command to:
- Replay a selected event range or shipment.
- Rebuild a shipment snapshot from accepted event history.
- **Rebuild stock projections by re-folding `inventoryMovements` (ADR 0011).**
- Recompute derived analytics.
- Run in dry-run mode first.
- Emit audit/maintenance logs.
- Avoid external side effects during replay.

Replay must be idempotent and must not resend customer/carrier notifications unless explicitly requested and authorized.

## 9. Simulation pipeline

Simulation generator creates canonical events and submits them through the same validation/processing pathway. Simulation mode is assigned server-side from the scenario context.

Simulation must not invoke live provider adapters. Use a deterministic random seed when repeatability is required.

Simulation and live share **one clock** (ADR 0013). A scenario accelerates time; real operation runs the clock at factor 1. The event envelope carries `effectiveAt` from that clock so a replayed scenario and a real run produce the same derived stock. A simulated order must never allocate from a live batch: mode is enforced on the ledger key as well as on the order.

## 10. Backpressure

- Bound queue concurrency and job payload size.
- Monitor queue depth and oldest pending job age.
- Pause or slow ingestion when downstream systems are overloaded where possible.
- Return retryable responses to upstream sources when durable acceptance is impossible.
- Never acknowledge a webhook as durably accepted before the event is persisted.
