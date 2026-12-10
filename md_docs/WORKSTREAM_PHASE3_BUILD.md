# Workstream Plan — Phase 3 (Fulfillment domain)

> **Next phase (2026-12-06):** network zones, transport services and the order journey
> are built and the remaining hub-to-hub/returns/analytics scope is planned in
> `WORKSTREAM_PHASE3_5_NETWORK.md` (ADRs 0020–0022). Read that plan for anything after
> the current Phase 3 build; this document remains the Phase 3 contract record.

Supersedes nothing; Phase 2 (`WORKSTREAM_PHASE2_BUILD.md`) is closed. Read with
`AGENT_RULES.md`; if they conflict, `AGENT_RULES.md` wins. Decisions come from **ADR 0011**
(inventory ledger), **ADR 0012** (order aggregate, shipment legs), **ADR 0014** (pooled
capacity, FEFO). `DATA_MODEL.md` owns the collections; this plan owns the batch order and
the frozen contracts the lanes build against.

**ADR 0019 overrides this plan where they differ.** Zones are organization-owned
(`zones` + `hubZones` membership); a product's optional `defaultZoneId` is not a fixed
zone enum; all movement/batch/allocation resources use `zoneId`, never `zoneName`.

**Scope guard.** Phase 3 is catalogue → ledger → orders → allocation → legs. Returns (RMA),
production/replenishment and straight-through policy are **Phase 3.5/4**; do not build them
now. Do not build production sites, seasonal factors or simulator scenarios.

## 0. Prerequisites already landed (commit `eb5ec78`)

- `hubs.tier` (`major|local`) and `hubs.region`, defaulting to `local` (ADR 0012).
- `POST|GET /hubs/:hubId/zones` with pooled `capacityUnits`, unique per hub (ADR 0014).
- `shipments.kind` (`transfer|delivery|return`), `orderId`, `fromHubId`, `toHubId`,
  defaulting to `delivery`, so Phase 1 rows and endpoints keep working (ADR 0012).

## 1. Frozen contracts

### 1.1 Domain vocabulary

```
PRODUCT_UNITS      = ['each', 'kg', 'litre', 'case']
// ADR 0019: zones are organization-owned and named; there is no fixed zone enum.
// `zoneId` refers to a `zones` document, and `hubZones` is its membership collection.
MOVEMENT_TYPES     = receipt | reservation | reservation_release | allocation
                   | transfer_out | transfer_in | dispatch
                   | return_quarantine | return_restock | write_off
MOVEMENT_DIRECTION = receipt +1, transfer_in +1, return_restock +1
                     reservation/ allocation/ transfer_out/ dispatch/
                     return_quarantine/ write_off  -1
                     reservation_release +1 (releases a held unit)
ORDER_STATUSES     = placed | allocating | partially_allocated | allocated
                   | fulfilled | cancelled | closed
ALLOCATION_STATUSES= proposed | reserved | dispatched | cancelled
BATCH_STATUSES     = available | quarantine | expired | written_off
RESERVATION_TTL_MS = 15 * 60 * 1000   (FR-FUL-13)
```

### 1.2 Fold (single source of truth for every stock number)

For a ledger key `(organizationId, mode, hubId, productId, batchId)`:

```
onHand    = sum(quantity * direction) for physical types only
            { receipt, transfer_in, return_restock, dispatch, transfer_out, write_off }
openHolds = max(0, reservation - reservation_release - allocation)
committed = max(0, allocation - dispatch - reservation_release)
quarantined = sum(return_quarantine)          (physical, but not promiseable)
available = onHand - openHolds - committed - quarantined
```

Rules that must hold and be tested:

- `available` never goes negative. A movement that would is rejected, never clamped.
- `mode` is part of the key: simulation stock never folds with live stock.
- A reservation and an allocation both reduce `available`, but **only once**: an
  allocation converts an open hold into a commitment for a specific order, so it must
  not lower `available` a second time. `committed` keeps the promise visible after the
  hold is consumed.
- Only physical movements change `onHand`. Dispatch is physical: the goods leave, and
  the dispatch quantity also settles the commitment.
- Worked example (asserted in the tests): receipt 100 → available 100; reserve 30 →
  70; allocate 30 → still 70 (it is now committed, not free); dispatch 30 → onHand 70,
  available 70. A second order therefore sees 70, never 100.
- A projection collection (`stockLevels`) may cache the fold but must be rebuildable by
  a function that re-folds the ledger and reports drift.

### 1.3 Resources

```
Product      { id, sku, name, categoryId|null, unit, defaultZoneId|null,
               shelfLifeDays|null, shelfLifeBufferRatio, serialised, status, timestamps }
Zone         { id, name, capacityUnits|null, hubCount, timestamps }
Batch        { id, hubId, zoneId, productId, lotCode|null, serialCode|null,
               expiryAt|null, receivedAt, status, timestamps }   // quantity is derived
Movement     { id, mode, hubId, zoneId, productId, batchId, type, quantity,
               refType|null, refId|null, reason|null, actorId|null,
               effectiveAt, occurredAt, createdAt }
StockLevel   { hubId, zoneId, productId, batchId, onHand, reserved, allocated,
               available, asOf, mode }
Order        { id, reference, destination{point,label}, requestedDeliveryFrom,
               requestedDeliveryTo, status, mode, lines[], allocations[],
               shipments[], timestamps }
OrderLine    { id, productId, quantity, allocatedQuantity }
Allocation   { id, orderId, orderLineId, hubId, zoneId, productId, batchId,
               quantity, status, score, reason, reservedUntil, timestamps }
```

Every resource is organization-scoped and every query carries `organizationId`.

### 1.4 HTTP surface (all under `/api/v1`, session + CSRF on writes)

| Method   | Path                        | Permission                          |
| -------- | --------------------------- | ----------------------------------- |
| GET/POST | `/products`                 | `shipment.read` / `inventory.write` |
| GET      | `/products/:productId`      | `shipment.read`                     |
| GET      | `/hubs/:hubId/batches`      | `shipment.read`                     |
| POST     | `/inventory/receipts`       | `inventory.write`                   |
| POST     | `/inventory/write-offs`     | `inventory.write`                   |
| POST     | `/inventory/rebuild-projections` | `inventory.write`              |
| GET      | `/hubs/:hubId/stock`        | `shipment.read`                     |
| GET/POST | `/orders`                   | `shipment.read` / `order.write`     |
| GET      | `/orders/:orderId`          | `shipment.read`                     |
| POST     | `/orders/:orderId/allocate` | `order.write`                       |
| POST     | `/orders/:orderId/dispatch` | `order.write`                       |
| POST     | `/orders/:orderId/cancel`   | `order.write`                       |
| POST     | `/orders/reservations/release-expired` | `order.write`             |
| POST     | `/orders`                   | `order.write`                       |
| GET      | `/orders/:orderId`          | `shipment.read`                     |
| POST     | `/orders/:orderId/allocate` | `order.write`                       |
| POST     | `/orders/:orderId/cancel`   | `order.write`                       |

New permissions: `inventory.write`, `order.write`. Matrix: org_admin and ops_manager
hold both; dispatcher holds `order.write` and `inventory.write` (a dispatcher receives
stock and places orders per `PROJECT.md` §3); viewer holds neither.

### 1.5 Existing shipment link

An allocation that is dispatched creates a `shipment` leg with `kind` from the allocation
(transfer when hub→hub, delivery when hub→destination), `orderId`, `fromHubId`/`toHubId`.
Phase 3 only needs the link and the resource fields; the map already renders any shipment.

## 2. Batches

```
Lane A (catalogue)   A1 ──► A2
Lane B (ledger)      B1 ──► B2 ──► B3
Lane C (orders)      C1 ──► C2        (waits for B2's reservation API)
Frontend             F1 ──► F2        (waits for A2 and C2 resources)
```

### Lane A — catalogue (backend)

**A1**: `products` + `productCategories` domain validators, store, routes, indexes.

- SKU unique per organization, trimmed/uppercased; unit from `PRODUCT_UNITS`; `zoneName`
  from `STOCK_ZONES`; `shelfLifeDays` nullable positive int; `shelfLifeBufferRatio` 0..1
  default 0.2; `serialised` boolean; `status` active/inactive.
- Tests: create/list/get, duplicate SKU 409, invalid unit/zone 400, cross-tenant 404/empty.

**A2**: `batches` store + routes under `/hubs/:hubId/batches`.

- A batch is created by a **receipt** (B2), not by a direct POST with a quantity, so A2 only
  exposes read (GET list, GET one) plus the internal `createBatch` used by B2. A direct
  quantity write would be a bare stock counter and violates ADR 0011.
- FEFO index `{organizationId, hubId, productId, expiryAt}`, serial uniqueness
  `{organizationId, serialCode}` when present.
- Tests: list by hub ordered by expiry, serialised batch requires serialCode, cross-tenant.

### Lane B — ledger (backend, the core)

**B1**: `inventoryMovements` domain + store.

- `appendMovement(session, movement)` validates type/direction/quantity and inserts.
- Pure `foldMovements(rows)` → `{ onHand, reserved, allocated, available }`, mirroring §1.2.
- Tests: pure fold table for every movement type, direction signs, `available` arithmetic,
  simulation and live do not mix.

**B2**: receipts and write-offs, atomically.

- `POST /inventory/receipts { hubId, productId, zoneName, quantity, lotCode?, serialCode?,
expiryAt? }` → creates the batch if new (or adds to an existing lot batch), appends a
  `receipt` movement, inside one transaction. Writes the `inventory.received` event + outbox
  in the same transaction (the Phase 2 pipeline is already wired).
- `POST /inventory/write-offs { batchId, quantity, reason }` with reason in
  `expired|damaged|obsolete`; rejects quantity > onHand; appends `write_off`.
- Pooled capacity check (ADR 0014): a receipt that would push the zone above
  `capacityUnits` is **rejected** with `409 ZONE_CAPACITY_EXCEEDED` — partial fill is
  allowed for allocation, not for a physical receipt of a known quantity.
- Batch `expiryAt < now` at receipt is rejected.
- Tests: receipt creates batch + movement; receipt over capacity 409; write-off reduces
  onHand; write-off over onHand 400; expired receipt 400; one event + one outbox row;
  concurrency: two receipts for the last capacity unit produce one 201 and one 409.

**B3**: stock reads and the projection.

- `GET /hubs/:hubId/stock` returns `StockLevel[]` folded from the ledger with `asOf`.
- `stockLevels` projection collection + `rebuildStockLevels(organizationId, mode?)`.
- Tests: read matches the fold; projection rebuild equals a direct fold (drift 0);
  simulation stock excluded from a live read.

### Lane C — orders and allocation (backend)

**C1**: `customerOrders` + `orderLines` domain, store, routes.

- `POST /orders { reference, destination, requestedDeliveryFrom?, requestedDeliveryTo?,
lines:[{ productId, quantity }] }` → status `placed`. Reference unique per organization.
- `GET /orders/:orderId` returns order with lines and `allocatedQuantity` folded from
  allocations.
- `POST /orders/:orderId/cancel` → `cancelled`, releases every `reserved` allocation through
  a `reservation_release` movement.
- Tests: create/get, duplicate reference 409, empty lines 400, cancel releases stock,
  cross-tenant 404.

**C2**: allocation with ranking, split and atomic reservation.

- `POST /orders/:orderId/allocate`:
  1. Rank candidate hubs by distance (shipment origin→order destination), available stock,
     pooled free capacity and batch freshness (FEFO); record `score` and `reason` on each
     allocation (FR-FUL-09).
  2. Split a line across hubs when no single hub can serve it (FR-FUL-10).
  3. Reserve atomically: a conditional write / transaction so two concurrent requests
     cannot reserve the last unit (FR-FUL-12). A movement that would make `available`
     negative is rejected.
  4. Status transitions: `placed → allocating → allocated` or `partially_allocated`.
  5. Reservations carry a TTL (`RESERVATION_TTL_MS`); `releaseExpiredReservations()` appends
     `reservation_release` for expired holds (FR-FUL-13).
- Tests: single-hub allocation; split across two hubs against capacity; concurrent
  allocate for the last unit → one succeeds, one 409; expired reservation released;
  reason/score recorded; simulation order never reserves live stock.

### Frontend — fulfillment surfaces (read + the minimum write)

Deliberately small and read-first, because `MAP_UX.md` §0 reserves fulfillment UX.

**F1**: catalogue + stock read.

- A `Stock` view listing hubs and their zones with utilisation (`onHand / capacityUnits`),
  and per-product stock from `GET /hubs/:hubId/stock`. Read-only; permission-gated.
- States: loading, empty ("no stock recorded"), error, permission-denied. Existing tokens
  only; no new palette.

**F2**: order creation + allocation preview.

- A create-order form (reference, destination picked on the map, lines) posting `POST /orders`.
- An allocation preview calling `POST /orders/:id/allocate` and showing the split with each
  allocation's hub, quantity and `reason` — the "why these hubs" explanation FR-FUL-09
  requires.
- Tests with a fake API; no new dependency.

## 3. Definition of done per lane

- `npm run lint`, `npm test`, `npm run format:check` pass; frontend also `npm run build`.
- Every stock number is asserted against a fold, never assumed.
- New behaviour has a test that fails without the change.
- No new dependency without a stated reason.
- Contract docs updated where a contract moved.
- Report states what is **not** done and why.

## 4. Integration gate

1. Review every diff for ownership and contract drift.
2. Wire any new routers in `app.js`.
3. Run backend against a throwaway `*_test` database; frontend suite; build.
4. Prove the Phase 3 exit criterion end to end: an order needing two hubs splits, reserves
   atomically, and every stock figure reconstructs from the ledger; `available` never goes
   negative under concurrent load.
5. Only then commit.
