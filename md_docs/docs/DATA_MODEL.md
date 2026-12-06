# Data Model — MongoDB

## 1. Data principles

- MongoDB is the system of record for the MVP.
- Use explicit organization ownership on tenant-scoped records.
- Use immutable IDs for events and audit records.
- Store timestamps in UTC.
- GeoJSON coordinates use `[longitude, latitude]`.
- Keep event history separate from current shipment snapshot.
- **Stock is derived from an append-only movement ledger, never a bare counter** (ADR 0011). Any cached projection must be rebuildable.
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

A shipment is one **transport leg**, not the fulfillment aggregate (ADR 0012).

- `_id`
- `organizationId`
- `reference`
- `kind`: `transfer | delivery | return` (default `delivery` for pre-fulfillment records)
- `orderId` (nullable; set when the leg fulfils an order)
- `fromHubId`, `toHubId` (nullable per kind: a transfer has both, a delivery has `fromHubId`, a return has `toHubId`)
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
- `exception` (nullable): operational evidence about the current exception, not a stock or status authority
  - `state`: `open | acknowledged | resolved`
  - `openedAt`, `openedBy` (actor id, nullable)
  - `acknowledgedAt`, `acknowledgedBy` (nullable)
  - `resolvedAt`, `resolvedBy` (nullable)
  - `resolutionNote` (required string when resolved, otherwise nullable)
- `lastEventSequence`
- `createdAt`, `updatedAt`

The `exception` block is `null` on creation. A status transition into `exception` opens a fresh
record (`state: 'open'`, `openedAt` = now, `openedBy` = actor) in the same transactional update;
a transition out of `exception` leaves it untouched, and a later transition back in replaces it.
Acknowledge and resolve mutate only this block and append to `trackingEvents`; they never change
`status`, quantity or location. Resolve is allowed from `open` or `acknowledged`, and its
`note` is copied into `resolutionNote`.

Indexes:

- Unique `{ organizationId: 1, reference: 1, mode: 1 }` (confirm reference reuse policy).
- `{ organizationId: 1, status: 1, updatedAt: -1 }`.
- `{ organizationId: 1, carrierId: 1, status: 1 }`.
- `{ organizationId: 1, orderId: 1 }` for order → legs.
- `2dsphere` on `currentLocation` if geospatial queries are used.
- Additional indexes only from measured query patterns.

### `trackingEvents`

Written by `appendEvent` in `backend/src/store/shipments.js` for operator actions:

- `_id`
- `organizationId`
- `shipmentId`
- `eventId` (generated UUID; globally unique within organization)
- `eventType` (`shipment.created`, `shipment.status_changed`, `shipment.carrier_assigned`,
  `shipment.note_added`, `shipment.exception_acknowledged`, `shipment.exception_resolved`)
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
- `tier`: `major | local` (ADR 0012). Major hubs feed local hubs; local hubs serve consumers. The model allows more levels later without a schema change.
- `region`: region code used by production and replenishment (ADR 0013)
- `status`: `active`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, name: 1 }` (existing).
- `2dsphere` on `location` (existing).
- `{ organizationId: 1, tier: 1 }` for network queries.

### `hubZones`

Capacity is pooled per zone, not per product (ADR 0014). A hub has one or more.

- `_id`
- `organizationId`
- `hubId`
- `name` (for example `ambient`, `cold`, `hazardous`)
- `capacityUnits`: integer, total units the zone can hold across all products
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, hubId: 1, name: 1 }` unique.

### `products`

- `_id`
- `organizationId`
- `sku`
- `name`
- `categoryId`
- `unit` (for example `kg`, `each`)
- `zoneName`: which hub zone this product is stored in (`ambient`, `cold`, …)
- `shelfLifeDays` (nullable for non-perishables)
- `shelfLifeBufferRatio`: fraction of shelf life before which a batch is "at risk" (ADR 0014)
- `serialised`: boolean
- `status`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, sku: 1 }` unique.
- `{ organizationId: 1, categoryId: 1 }`.

### `productCategories`

- `_id`, `organizationId`, `name`, `parentCategoryId` (nullable, for a category tree)

### `stockBatches`

Physical stock identity. A product's stock is the sum of its batches.

- `_id`
- `organizationId`
- `hubId`, `zoneName`
- `productId`
- `lotCode` (nullable)
- `serialCode` (nullable; present only for serialised products)
- `quantity`: current physical quantity **derived** from ledger movements
- `expiryAt` (nullable)
- `receivedAt`
- `status`: `available | quarantine | expired | written_off`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, hubId: 1, productId: 1, expiryAt: 1 }` for FEFO.
- `{ organizationId: 1, productId: 1, lotCode: 1 }`.
- `{ organizationId: 1, serialCode: 1 }` unique when `serialCode` is present.

### `inventoryMovements`

The append-only ledger (ADR 0011). Every stock change is one row. Never update or delete; correct with a compensating movement.

- `_id`
- `organizationId`
- `mode`: `live | simulation` — **part of the ledger key**, so simulated and live stock never fold together
- `hubId`, `zoneName`
- `productId`, `batchId`
- `type`: `receipt | reservation | reservation_release | allocation | transfer_out | transfer_in | dispatch | return_quarantine | return_restock | write_off`
- `quantity`: signed integer (in/out direction is implied by `type`)
- `refType`, `refId` (order, shipment, transfer or return that caused it)
- `reason` (for `write_off`: `expired | damaged | obsolete`)
- `actorId`, `correlationId`
- `effectiveAt` (clock-aware, ADR 0013), `occurredAt`
- `createdAt`

Ledger key for folding: `(organizationId, mode, hubId, productId, batchId)`.

Indexes:

- `{ organizationId: 1, mode: 1, hubId: 1, productId: 1, createdAt: 1 }` for folds.
- `{ organizationId: 1, mode: 1, batchId: 1, createdAt: 1 }`.
- `{ organizationId: 1, type: 1, occurredAt: 1 }`.

### `customerOrders`

The fulfillment aggregate (ADR 0012).

- `_id`
- `organizationId`
- `reference`
- `destination`: GeoJSON Point + address reference (personal data — see `SECURITY_COMPLIANCE.md`)
- `requestedDeliveryFrom`, `requestedDeliveryTo`
- `status`: `placed | allocating | partially_allocated | allocated | fulfilled | cancelled | closed`
- `mode`: `live | simulation`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, reference: 1 }` unique.
- `{ organizationId: 1, status: 1, createdAt: -1 }`.

### `orderLines`

- `_id`, `organizationId`, `orderId`, `productId`, `quantity`, `allocatedQuantity` (derived)

### `allocations`

- `_id`
- `organizationId`
- `orderLineId`, `orderId`
- `hubId`, `zoneName`, `productId`, `batchId`
- `quantity`
- `status`: `proposed | reserved | dispatched | cancelled`
- `score` and `reason` (the explainable ranking that chose this hub — ADR 0015)
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, orderId: 1 }`.
- `{ organizationId: 1, batchId: 1, status: 1 }`.

### `returns` (RMA)

- `_id`, `organizationId`
- `rmaNumber` (unique per organization)
- `orderId`, `orderLineId`, `shipmentId`
- `reasonCode`: structured (`damaged`, `defective`, `wrong_item`, `not_as_described`, `late`)
- `requestedResolution`: `return | exchange | deny`
- `status`: `requested | approved | in_transit | received | inspected | closed | denied`
- `windowOpensAt`, `windowClosesAt` (policy window captured at authorisation)
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, rmaNumber: 1 }` unique.
- `{ organizationId: 1, status: 1, createdAt: -1 }`.

### `returnInspections`

- `_id`, `organizationId`, `returnId`
- `grade`: `saleable | repairable | scrap`
- `disposition`: `restock | repair | write_off | return_to_vendor` (return_to_vendor is Phase 4+)
- `notes`, `actorId`, `inspectedAt`

### `productionSites`

Regional source of goods (ADR 0013).

- `_id`, `organizationId`
- `name`
- `region`
- `location` (GeoJSON Point)
- `products`: `[{ productId, weeklyCapacity, leadTimeWeeks }]`
- `status`, `createdAt`, `updatedAt`

### `seasonalFactors`

- `_id`, `organizationId`, `region`, `productId`
- `weeklyFactor`: map or array of `{ weekOfYear, factor }`
- `createdAt`, `updatedAt`

### `productionRateChanges`

Every rate change is explainable (ADR 0013).

- `_id`, `organizationId`, `siteId`, `productId`
- `fromRate`, `toRate`
- `reason`: `seasonal | disruption | recovery | manual`
- `sourceEventId` (nullable)
- `effectiveFrom`, `effectiveTo` (nullable)
- `actorId`, `createdAt`

### `reorderPolicies`

- `_id`, `organizationId`, `hubId`, `productId`
- `reorderPoint`, `targetLevel`
- `supplyFrom`: `production | hub` with `sourceSiteId` or `sourceHubId`
- `createdAt`, `updatedAt`

### `requestPolicies` (straight-through rules — ADR 0015)

- `_id`, `organizationId`
- `requestType`: `allocation | transfer | replenishment | return | adjustment`
- `autoApprove`: boolean
- `thresholds`: type-specific limits (max quantity, max value-free units, max distance)
- `samplingRate`: fraction of auto-approved requests to review later
- `createdAt`, `updatedAt`

### `outbox`

- `_id`
- `eventId`
- `organizationId`
- `topic`
- `payloadReference`
- `status`: `pending | claimed | published | deadLetter`
- `attempts`
- `nextAttemptAt`
- `claimedBy`, `claimedAt`
- `publishedAt`
- `lastErrorCode` (`MAX_ATTEMPTS_EXCEEDED` on dead-letter; avoid sensitive payloads)
- `createdAt`, `updatedAt`

Indexes:

- Unique `{ organizationId: 1, eventId: 1, topic: 1 }`.
- `{ status: 1, nextAttemptAt: 1, createdAt: 1 }` for the relay claim.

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
- **Customer order data, including delivery addresses — the first personal data introduced by fulfillment (see `SECURITY_COMPLIANCE.md`).**
- **Inventory movement ledger and stock batches.** The ledger is append-only and is the audit trail for every stock figure, so it is retained at least as long as the shipments and orders it explains. Personal identifiers must not be written into movement rows.
- **Return (RMA) records**, including reason codes and inspection outcomes.
- Precise location history.
- Integration payloads.
- Security/audit logs.
- Simulation records.

Use purpose limitation and minimization. Retention periods must be decided with the business/legal context; do not invent a universal number. Provide deletion/anonymization workflows where legally appropriate, including treatment of backups and audit requirements. When a customer order is deleted or anonymized, scrub the destination and customer reference while keeping the non-identifying fulfillment facts the ledger needs.

## 4a. Deriving stock from the ledger

- Physical quantity of a batch = `sum(quantity)` over its movements where the
  `type` adds stock (`receipt`, `transfer_in`, `return_restock`) minus those that
  remove it (`dispatch`, `transfer_out`, `write_off`, `return_quarantine`).
- `reserved` = open `reservation` minus `reservation_release`.
- `available` = `onHand − reserved − allocated`.
- A projection collection (for example `stockLevels`) may cache these values for
  read speed, but it is always rebuildable. A reconciliation job re-folds the
  ledger and reports drift; a non-zero drift is an incident, not a rounding error.
- A movement that would drive `available` below zero is rejected by the domain, not
  clamped. This is enforced inside a transaction or an atomic conditional update.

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
- `orderFillRate` — fulfilled quantity ÷ ordered quantity
- `splitOrderRate` — orders served from more than one hub
- `stockOnHandByHubZone` — occupancy against pooled capacity (ADR 0014)
- `writeOffRateByProduct` — spoilage and obsolescence over a window
- `batchExpiryRisk` — batches inside the shelf-life buffer
- `allocationDistanceByOrder` — how far goods travel to reach a consumer
- `hubZoneUtilisation` — occupancy ÷ capacity over time

Each pipeline must:

- Apply organization scope first.
- Apply `mode` explicitly.
- Apply time bounds.
- Use indexed `$match` fields early where possible.
- Return bounded result sets.
- Handle empty/null values.
- Have fixture-based correctness tests.
- Include freshness metadata if reading precomputed results.
