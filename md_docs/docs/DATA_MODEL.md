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

### `customerAccounts` (ADR 0023)

- `organizationId`, `code` (unique per organization via `codeNormalized`), `name`,
  `status` (`active|suspended`), `contacts[]` (`name`, `email`, `phone`), `defaultDestination`
  (`point` GeoJSON + `label`) or `null`, timestamps.
- A customer account is data, not an identity. It holds no permission; a portal user
  reaches it only through `memberships.customerAccountId`.

### `memberships` customer scope (ADR 0023)

- `customerAccountId` (nullable ObjectId). Set only for `role: 'customer'`; null on every
  operator membership. The portal reads it from the session on each request.

### `customerAccountAddresses` (C9)

- `organizationId`, `customerAccountId`, `label`, `point` (GeoJSON Point),
  `contactName`/`contactPhone` (nullable), `isDefault` (boolean), timestamps.
- One document per saved delivery site. The account scope is part of every query, so an
  address of another customer is not found. The first site is the default; setting another
  default is one write that clears the old flag and updates
  `customerAccounts.defaultDestination`, so the tower reads the same site.
- A portal response carries the label and contact, never the point. At most 20 sites per
  account (`MAX_ADDRESSES`).

### `carts` (C7)

- `organizationId`, `customerAccountId`, `mode` (`live`), `lines[]`
  (`productId`, `quantity`, `updatedAt`), `version` (whole number, starts at 0), timestamps.
  Unique per organization, account and mode.
- One cart per account. A save replaces every line and increments `version`; a save that
  carries an older version changes nothing. Checkout reads the stored cart, never the
  browser's copy, then clears it.

### `customerOrders` customer fields (ADR 0023)

- `customerAccountId` (nullable; `null` means an operator-placed order),
  `customerReference` (the customer's own PO, optional), `placedVia`
  (`portal|operator|simulation`), `acceptance { state: pending|accepted|declined, at, by,
  reason }`. Operator orders are stored `accepted`, so no migration is needed.
- `customerAddressId` (nullable; the saved site the portal order was placed for) and
  `deliveryAddress { label, point }` — a copy made at placement, so editing or removing the
  address later never rewrites the order. `destination` stays the planner's input.

### `shipments`

A shipment is one **transport leg**, not the fulfillment aggregate (ADR 0012).

- `_id`
- `organizationId`
- `reference`
- `kind`: `transfer | delivery | return` (default `delivery` for pre-fulfillment records)
- `orderId` (nullable; set when the leg fulfils an order)
- `legPlanId` (nullable): the `orderLegPlans` hop this leg is one part of
- `stockTransferId` (nullable): the `stockTransfers` document this leg belongs to (I2, ADR 0026)
- `hopIndex` (nullable): 0-based hop of the transfer route this leg is part of (I2)
- `sourceBatchId` (nullable, stock transfer legs): the batch the units left from, so the receipt carries lot and expiry
- `partIndex`, `partCount` (1-based; `partCount` is 1 when the hop was not split)
- `quantity`: the units this leg carries
- `receivedBatchId` (nullable): on a received transfer, the batch the units landed in; the
  next hop dispatches from exactly these batches
- `fromHubId`, `toHubId` (nullable per kind: a transfer has both, a delivery has `fromHubId`, a return has `toHubId`)
- `mode`: `live | simulation`
- `sourceId` or scenario reference when simulated
- `status`
- `carrierId`
- `origin`: GeoJSON Point + label/address reference
- `destination`: GeoJSON Point + label/address reference
- `currentLocation`: GeoJSON Point or null. A dispatched order leg starts at its hub's
  coordinates with `locationType: operator_reported`, because the operator has just handed the
  stock over there; it is never an estimate.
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
- `{ organizationId: 1, stockTransferId: 1 }` for stock transfer legs (I2).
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
- Unique partial `{ organizationId: 1, shipmentId: 1, sequence: 1 }` where
  `shipmentId` is an ObjectId. Fulfillment events (`order.placed`, `inventory.received`, …)
  carry `shipmentId: null` and `sequence: 0`, so they must not collide with each other.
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
- `tier`: `major | local` (ADR 0012, legacy). Kept in sync with `networkRole` for older readers.
- `networkRole`: `major | minor | satellite` (ADR 0020). Absent until an operator places the hub; the API exposes `effectiveRole`, which maps legacy `tier` to a role.
- `networkZoneId`: geographic zone (`networkZones`); required for major/minor, `null` for satellite.
- `parentHubId`: satellite only; must reference a major hub.
- `coverageRadiusKm`: optional minor/satellite delivery coverage; forbidden for a major (it covers the whole zone).
- `region`: region code used by production and replenishment (ADR 0013)
- `status`: `active`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, name: 1 }` (existing).
- `2dsphere` on `location` (existing).
- `{ organizationId: 1, tier: 1 }` for legacy network queries.
- `{ organizationId: 1, networkZoneId: 1 }` named `network_zone_members`.
- Unique partial `{ organizationId: 1, networkZoneId: 1 }` named `network_one_major_per_zone`, where `networkRole = 'major'` and `networkZoneId` is an ObjectId (ADR 0020: exactly one major per zone).

### `networkZones`

The **geographic** zone (ADR 0020). Not the storage area below: a network zone owns the
hub hierarchy and the delivery extent, never capacity. "Zone" without a qualifier means
this geographic zone; the storage concept was renamed to `storageAreas` by N6.

- `_id`
- `organizationId`
- `name` (organization-defined, for example `West`), unique per organization
- `maxDeliveryRadiusKm` (number or `null`): the zone's extent; the API derives `estimatedAreaKm2 = πr²`
- `boundary` (optional GeoJSON `Polygon` or `null`, N7a): one closed ring in
  longitude/latitude order, no holes. The destination zone is decided by containment when
  the zone has a boundary and a major; otherwise the nearest major decides
  (`zoneBasis: 'boundary' | 'nearestMajor'`). Organization boundaries may not overlap.
- `notes` (nullable)
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, name: 1 }` unique.
- `2dsphere` on `boundary` (documents without a boundary are not indexed).

The major/minor/satellite hubs of a zone are read from `hubs.networkZoneId`; there is no
denormalized member list.

### `storageAreas` (ADR 0019; renamed from `zones` by N6)

Capacity is pooled per storage area, not per product (ADR 0014). ADR 0019 supersedes the
older fixed `ambient|cold|hazardous` enum: a storage area is an organization-owned named
area and its capacity is optional (`null` means uncapped). A hub can belong to several
storage areas. "Zone" without a qualifier means a geographic `networkZone`.

- `_id`
- `organizationId`
- `name` (organization-defined, for example `Kolkata Ambient`)
- `capacityUnits` (integer or `null`; total units across all products)
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, name: 1 }` unique.

### `hubStorageAreas` (membership; renamed from `hubZones` by N6)

- `_id`, `organizationId`, `hubId`, `storageAreaId`, `createdAt`

Indexes:

- `{ organizationId: 1, hubId: 1, storageAreaId: 1 }` unique.
- `{ organizationId: 1, storageAreaId: 1 }`.

N6 also renamed the field on `allocations`, `stockBatches`, `stockLevels` and
`inventoryMovements` (`zoneId` → `storageAreaId`), `products.defaultZoneId` →
`defaultStorageAreaId`, and `orderLegPlans.fromZoneId|toZoneId` →
`fromStorageAreaId|toStorageAreaId`. The one-way migration
(`backend/scripts/migrate-storage-areas.js`) renames the two collections and these fields;
it never changes a movement's meaning, so the ledger folds to the same totals. Because the
API creates `storageAreas` and `hubStorageAreas` when it starts, the migration also
**merges** the old documents into an existing target and then drops the legacy collection
(the migration test asserts both the rename and the merge case, with equal folds).

### `transportServices`

Organization-owned transport catalogue (ADR 0021). Services are reference data, not a
money system: no tariffs, invoices or settlement live here.

- `_id`, `organizationId`
- `code` (unique per organization, upper case, `ROAD-24`)
- `name`
- `mode`: `road | rail | air | sea`
- `serviceLevel`: `standard | express | scheduled`
- `transitHours` (door-to-door transit for one leg; the only computed-promise input)
- `capacityUnits` (integer or `null`; per-leg capacity, enforced when order dispatch splits legs — workstream N4)
- `active` (boolean), `notes`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, code: 1 }` unique.

### `products`

- `_id`
- `organizationId`
- `sku`
- `name`
- `categoryId`
- `unit` (for example `kg`, `each`)
- `defaultStorageAreaId` (nullable; optional placement hint, ADR 0019; renamed by N6)
- `shelfLifeDays` (nullable for non-perishables)
- `shelfLifeBufferRatio`: fraction of shelf life before which a batch is "at risk" (ADR 0014)
- `reorderPointUnits` (integer or `null`, N7b): the initial low-stock policy. A hub whose
  available stock for the product is below this point gets a replenishment suggestion.
  `null` means the product never asks for one. The per-hub point of ADR 0013 can layer on
  top later; there is still no stored suggestion. I1 uses the same point for the network
  stock overview and flags a hub × product line low only when the hub holds the product
  in that mode and its available stock is below the point.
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
- `hubId`, `storageAreaId`
- `productId`
- `lotCode` (nullable)
- `serialCode` (nullable; present only for serialised products)
- `quantity`: current physical quantity **derived** from ledger movements; never stored on the batch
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
- `hubId`, `storageAreaId`
- `productId`, `batchId`
- `type`: `receipt | reservation | reservation_release | allocation | transfer_out | transfer_in | dispatch | return_quarantine | return_restock | write_off`
- `quantity`: signed integer (in/out direction is implied by `type`)
- `refType`, `refId` (order, shipment, transfer or return that caused it)
- `reason` (for `write_off`: `expired | damaged | obsolete`)
- `actorId`, `correlationId`
- `effectiveAt` (clock-aware, ADR 0013), `occurredAt`
- `createdAt`

Ledger key for folding: `(organizationId, mode, hubId, storageAreaId, productId, batchId)`.

Fold rules (ADR 0011/0019): `onHand` changes only for physical types; `openHolds =
max(0, reservations - releases - allocations)`; `committed = max(0, allocations -
dispatches - transfer_outs - releases)`; `available = onHand - openHolds - committed -
quarantined`. An allocation records both a `reservation` row and an `allocation` row, so
the hold becomes a commitment exactly once. A cancellation or expiry writes
`reservation_release`. A `transfer_out` settles the commitment the same way a `dispatch`
does, because the units are leaving this hub on another leg; the receiving hub books them
in with `transfer_in` (ADR 0022, workstream N5).

Indexes:

- `{ organizationId: 1, mode: 1, hubId: 1, productId: 1, createdAt: 1 }` for folds.
- `{ organizationId: 1, mode: 1, batchId: 1, createdAt: 1 }`.
- `{ organizationId: 1, type: 1, occurredAt: 1 }`.

### `customerOrders`

The fulfillment aggregate (ADR 0012).

- `_id`
- `organizationId`
- `reference`
- `orderNumber`: `ORD-<YYYY>-<6 digits>`, the customer-facing identifier (C11). Unique per organization; absent on orders made before the backfill.
- `destination`: GeoJSON Point + address reference (personal data — see `SECURITY_COMPLIANCE.md`)
- `requestedDeliveryFrom`, `requestedDeliveryTo`
- `serviceLevel`: `standard | express | scheduled` (default `standard`, ADR 0021)
- `transportServiceId` (nullable): a pinned active `transportServices` document; its level must match `serviceLevel`
- `status`: `placed | allocating | partially_allocated | allocated | fulfilled | cancelled | closed`
- `cancellation { reasonCode, note, by, at }` (C14): set when the order is cancelled. `reasonCode` is one of the fixed portal reasons (`ordered_mistake | wrong_items | no_longer_needed | duplicate | other`) or `operator` for a tower cancel; `note` is optional (500 characters at most); `by` is the acting user; `at` is the cancel time. Absent on orders cancelled before C14 and on declined requests (those carry `acceptance.reason`).
- `mode`: `live | simulation`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, referenceNormalized: 1 }` unique (the typed `reference` is preserved).
- `{ organizationId: 1, orderNumber: 1 }` unique when `orderNumber` is a string, so orders without a number do not collide.
- `{ organizationId: 1, status: 1, createdAt: -1 }`.

### `counters`

- `_id`: `<organizationId>:<YYYY>`
- `organizationId`, `year`
- `sequence`: the last number given in that organization and year. `$inc` on allocation; a failed order leaves a gap, never a repeat.

### `orderLines`

- `_id`, `organizationId`, `orderId`, `productId`, `quantity`, `allocatedQuantity` (derived)

### `allocations`

- `_id`
- `organizationId`
- `orderId`, `orderLineId`
- `hubId`, `storageAreaId`, `productId`, `batchId`
- `quantity`
- `status`: `proposed | reserved | dispatched | cancelled`
- `score` and `reason` (the explainable ranking that chose this hub — ADR 0015)
- `reservedUntil` (reservation expiry), `dispatchedAt`
- `createdAt`, `updatedAt`

Indexes:

- `{ organizationId: 1, orderId: 1 }`.

### `orderLegPlans` (ADR 0022, workstream N5)

The ordered hop plan for an order, written at dispatch. It is evidence, not a second
source of truth: the journey still recomputes from allocations and legs. Before dispatch
`GET /orders/:id/route-plan` computes the same chain from the allocations and writes no
row, so the plan can be read without leaving a trace in this collection.

- `_id`, `organizationId`, `orderId`, `allocationId`, `orderLineId`, `productId`
- `sequence`: 1-based position in the order's plan (unique per order)
- `hopIndex`, `hopCount`: position in, and length of, this allocation's chain
- `kind`: `transfer | delivery`
- `quantity`
- `fromHubId`, `fromZoneId`, `toHubId` (null for a delivery), `toZoneId` (the receiving
  storage area; null for a delivery)
- `batchId`: the batch the hop's stock starts from (the reservation for the first hop, the
  arrival batch for later hops). The parts themselves record `receivedBatchId`, which is how
  a split hop's next leg knows exactly which batches to dispatch from
- `serviceLevel`, `transportServiceId`
- `status`: `planned | created | received`; a split hop stays `created` until its last part
  arrives (its undelivered parts are the record of what is still open)
- `shipmentId` (the first leg of the hop), `shipmentIds` (every part), `receivedAt`
- `createdAt`, `updatedAt`

Indexes: `{ organizationId: 1, orderId: 1, sequence: 1 }` unique;
`{ organizationId: 1, shipmentId: 1 }`.

Planning (ADR 0020 §4): stock at the zone's major with a destination inside a minor's
coverage → transfer major → that minor, then delivery; cross-zone → transfer major →
major, then delivery; a minor or satellite consolidates at its own major first; a hub can
only receive a transfer when a storage area is attached to it. With no network zone
configured the plan is a single delivery leg, which is the pre-N5 behaviour.

### `stockTransfers` (I2, ADR 0026)

The replenishment / surplus aggregate: one product moved between two hubs, with no
customer, order, reservation or money record. The first hop leaves at creation; later
hops are released by the receive gate.

- `_id`, `organizationId`, `mode` (`live | simulation`)
- `reference`: `ST-<YYYY>-<6 digits>`, unique per organization and mode
  (`referenceNormalized`); a failed write leaves a gap in the counter, never a repeat
- `productId`, `quantity`
- `fromHubId`, `toHubId`, `status` (`in_transit | received`; `planned` and `cancelled` are
  reserved), `currentHopIndex`
- `hops[]`: `{ index, fromHubId, toHubId, fromStorageAreaId, toStorageAreaId, status:
  'planned' | 'in_transit' | 'received', shipmentIds[], receivedAt }`
- `transportServiceId` (nullable), `suggestionBasis` (nullable, for example
  `BELOW_REORDER_POINT`), `createdBy`
- `createdAt`, `updatedAt`, `receivedAt` (nullable)
- The legs are ordinary `shipments` documents (`kind: 'transfer'`, `orderId: null`,
  `stockTransferId`, `hopIndex`, `partIndex`, `partCount`, `quantity`, `sourceBatchId`)
  and appear on the Shipments map and list. `POST /shipments/:id/receive` branches on
  `stockTransferId` to release the next hop; `inventory.transferred` is written on
  departure and receipt.

Indexes:

- `{ organizationId: 1, mode: 1, referenceNormalized: 1 }` unique.
- `{ organizationId: 1, mode: 1, createdAt: -1 }`.
- `{ organizationId: 1, 'hops.fromHubId': 1, 'hops.toHubId': 1 }` for the hub transfer list.

### Order journey (derived, no collection)

Progress is a read model over `customerOrders`, `allocations`, `shipments` legs and hubs
(ADR 0022). Stages: `placed → allocated → dispatched → in_transit → at_hub → delivered`,
with `at_hub` present only when a transfer leg exists. `GET /api/v1/orders/:id/journey`
returns the stages, percent, legs, source hubs, destination zone and the `legPlans`
evidence. Nothing stores a stage counter, and no event must be replayed to repair it.
- `{ organizationId: 1, batchId: 1, status: 1 }`.
- `{ organizationId: 1, status: 1, reservedUntil: 1 }` for expiry sweeps.
- `{ organizationId: 1, orderId: 1, status: 1 }` for dispatch/cancel scans.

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
- A read that must see the transaction's own earlier writes passes the session to the
  cursor: `find(filter, { session })`. The driver ignores an options argument on
  `toArray`, so `toArray({ session })` reads outside the transaction and a multi-step
  hand-off (arrival plus next hop) would be checked against stale rows.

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
- `hubToHubVolume` — transfer legs by origin/destination role and zone (Phase 3.6)
- `zoneCoverageGaps` — destinations served by a major because no minor covered them (Phase 3.6)

Each pipeline must:

- Apply organization scope first.
- Apply `mode` explicitly.
- Apply time bounds.
- Use indexed `$match` fields early where possible.
- Return bounded result sets.
- Handle empty/null values.
- Have fixture-based correctness tests.
- Include freshness metadata if reading precomputed results.
