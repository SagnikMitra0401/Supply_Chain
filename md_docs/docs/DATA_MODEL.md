# Data Model — MongoDB

## 1. Data principles

- MongoDB is the system of record for the MVP.
- Use explicit organization ownership on tenant-scoped records.
- Use immutable IDs for events and audit records.
- Store timestamps in UTC.
- GeoJSON coordinates use `[longitude, latitude]`.
- Keep event history separate from current shipment snapshot.
- Redis is not a durable business database.
- Avoid storing unnecessary personal data or raw provider payloads indefinitely.

## 2. Proposed collections

### `organizations`
- `_id`
- `name`
- `status`
- `createdAt`, `updatedAt`

### `users`
- `_id`
- `email` (normalized)
- `passwordHash` or external identity reference
- `status`
- `createdAt`, `updatedAt`

### `memberships`
- `_id`
- `organizationId`
- `userId`
- `role`
- `permissions` (only if justified; prefer role policy)
- `status`

Unique index: `{ organizationId: 1, userId: 1 }`.

### `shipments`
- `_id`
- `organizationId`
- `reference`
- `mode`: `live | simulation`
- `sourceId` or scenario reference when simulated
- `status`
- `carrierId`
- `origin`: GeoJSON Point + label/address reference
- `destination`: GeoJSON Point + label/address reference
- `currentLocation`: GeoJSON Point or null
- `locationType`
- `locationObservedAt`
- `locationAccuracyMeters` (optional)
- `plannedRoute` (optional geometry/provider reference)
- `expectedDeliveryAt`
- `deliveredAt`
- `lastEventSequence`
- `createdAt`, `updatedAt`

Indexes:
- Unique `{ organizationId: 1, reference: 1, mode: 1 }` (confirm reference reuse policy).
- `{ organizationId: 1, status: 1, updatedAt: -1 }`.
- `{ organizationId: 1, carrierId: 1, status: 1 }`.
- `2dsphere` on `currentLocation` if geospatial queries are used.
- Additional indexes only from measured query patterns.

### `trackingEvents`
Written by `appendEvent` in `backend/src/store/shipments.js` for operator actions:
- `_id`
- `organizationId`
- `shipmentId`
- `eventId` (generated UUID; globally unique within organization)
- `eventType`
- `sourceType`: `operator` (Phase 1 writes only operator events)
- `mode`: `live | simulation`
- `occurredAt` (domain time of the action)
- `receivedAt` (ingestion time)
- `sequence` (the shipment's `lastEventSequence` after the update)
- `fromStatus`, `toStatus` (nullable)
- `carrierId` (nullable)
- `location` (current snapshot GeoJSON Point or null)
- `locationType`
- `actorType`: `user | system`
- `actorId` (nullable)
- `note` (nullable)
- `correlationId`
- `schemaVersion` (`1`)

**Not written in Phase 1:** `idempotencyKey`, `sourceId`, `processedAt`, `processingStatus`,
`normalizedPayload`. Phase 1 has no carrier/GPS ingestion, outbox relay or asynchronous
consumer yet — every event is written synchronously inside the shipment mutation transaction
and applied immediately, so there is no pending/processing state and no provider payload to
retain. Add those fields (and the `{ organizationId: 1, processingStatus: 1, receivedAt: 1 }`
index) in the same change that starts the Phase 2 asynchronous pipeline. The indexes below
match `receivedAt`, the ingestion-order field that actually exists.

Indexes:
- Unique `{ organizationId: 1, eventId: 1 }`.
- Unique `{ organizationId: 1, shipmentId: 1, sequence: 1 }`.
- `{ organizationId: 1, shipmentId: 1, occurredAt: 1 }`.
- `{ organizationId: 1, receivedAt: 1 }` for ingestion-order scans.

### `carriers`
- `_id`
- `organizationId`
- `name`
- `integrationType`
- `integrationStatus`
- `createdAt`, `updatedAt`

### `hubs`
- `_id`
- `organizationId`
- `name`
- `location` (GeoJSON Point)
- `geofence` (optional geometry, not written in Phase 1)
- `status`: `active`
- `createdAt`, `updatedAt`

### `outbox`
- `_id`
- `eventId`
- `organizationId`
- `topic`
- `payloadReference`
- `status`: `pending | claimed | published | failed`
- `attempts`
- `nextAttemptAt`
- `claimedAt`
- `publishedAt`
- `lastErrorCode` (avoid sensitive payloads)
- `createdAt`, `updatedAt`

Indexes:
- Unique `{ eventId: 1, topic: 1 }`.
- `{ status: 1, nextAttemptAt: 1, createdAt: 1 }`.

### `auditLogs`
- `_id`
- `organizationId`
- `actorType`
- `actorId`
- `action`
- `resourceType`
- `resourceId`
- `reason` (where required)
- `correlationId`
- `occurredAt`
- minimal safe metadata

Audit records must not contain credentials or unnecessary personal data.

### `simulationScenarios`
- `_id`
- `organizationId`
- `name`
- `seed`
- `configuration`
- `status`
- `startedAt`, `endedAt`
- `createdBy`

### `dailyMetrics` (optional later)
- `organizationId`
- `mode`
- `date`
- `metricName`
- `dimensions`
- `value`
- `computedAt`

## 3. Event history versus shipment snapshot

`trackingEvents` is the historical record. `shipments` is the current read-optimized snapshot.

Do not use a mutable shipment document as the only record of what happened. Do not rewrite historical event timestamps to make events appear ordered.

## 4. Data retention

Before production, define retention by category:
- Account and membership data.
- Shipment operational data.
- Precise location history.
- Integration payloads.
- Security/audit logs.
- Simulation records.

Use purpose limitation and minimization. Retention periods must be decided with the business/legal context; do not invent a universal number. Provide deletion/anonymization workflows where legally appropriate, including treatment of backups and audit requirements.

## 5. Aggregation pipeline catalogue

Implement and test named pipelines:
- `shipmentCountsByStatus`
- `shipmentThroughputByDay`
- `onTimeDeliveryRate`
- `delayedShipmentsByCarrier`
- `averageTransitDuration`
- `exceptionCountsByRegion`
- `hubProcessingTime`
- `carrierPerformance`

Each pipeline must:
- Apply organization scope first.
- Apply `mode` explicitly.
- Apply time bounds.
- Use indexed `$match` fields early where possible.
- Return bounded result sets.
- Handle empty/null values.
- Have fixture-based correctness tests.
- Include freshness metadata if reading precomputed results.
