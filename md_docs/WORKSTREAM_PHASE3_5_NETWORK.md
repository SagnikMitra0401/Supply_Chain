# Phase 3.5 / 3.6 workstream — network zones, transport services and order journey

> **Status 2026-12-09:** N1–N5 are implemented and click-tested, including the receipt
> action in the Shipments panel and the shared hub/zone labels in the order queue and
> detail. N7's analytics half (hub-to-hub volume, coverage gaps) and its boundary
> polygons (N7a), hierarchy-only replenishment (N7b) and satellite exceptions (N7c) are
> implemented. N7 is complete; returns remain the open Phase 3 item. N6 (storage-area rename) is done
> with a one-way migration. This document is the ordered plan the owner
> asked for. Each slice names what it contracts, where it lives, how it is proven and when
> it is done. Nothing here silently changes ADR 0011/0012/0014/0019 semantics.

Owner decisions this plan implements (verbatim intent, ADR 0020 §Context):

- A zone is a **geographic region** with strategically placed hubs.
- **One major hub per zone**, one or more **minors** covering the zone's extent; zone
  size varies by geography.
- Majors of different zones exchange supply and communication constantly and directly.
  Minors receive from **the nearest major of their own zone**.
- A small region that cannot form a zone gets a **satellite** hub that talks only to a
  major hub for orders.
- Transport service possibilities exist **per type of order**.
- An order's progress is tracked **to the customer and from hub to hub**.

## Contracts already frozen by this plan

| Contract | Owner |
|---|---|
| Geographic zone vs storage area, roles, invariants, coverage | ADR 0020 |
| `transportServices`, order service level, ETA basis | ADR 0021 |
| Journey stages, derived progress, leg shape | ADR 0022 |
| Collections, fields, indexes | `docs/DATA_MODEL.md` |
| Endpoints and resources | `docs/API_REALTIME.md` |
| Requirements FR-NET / FR-TSP / FR-JRN | `docs/REQUIREMENTS.md` |

## Slices, in order

### N1 — Network zones and hub hierarchy ✅ implemented

- `networkZones` collection (`name`, `maxDeliveryRadiusKm`, `notes`), unique per org.
- `hubs.networkRole` (`major|minor|satellite`), `networkZoneId`, `parentHubId`,
  `coverageRadiusKm`; `tier` kept in sync for legacy readers.
- Invariants: one major per zone (partial unique index + API), minors need a major,
  satellite needs a major parent, sole major cannot leave while dependants exist.
- `GET /api/v1/network`; `POST/PATCH /api/v1/network-zones`;
  `PATCH /api/v1/hubs/:hubId/network`.
- Network view: create zone (with extent), add hub, place hub as major/minor/satellite,
  coverage estimate, hierarchy cards and unassigned hubs.
- Proof: `backend/test/fulfillment/network-api.test.js`.

**Exit:** an operator can build a zone with exactly one major, place minors under it,
place a satellite under a major, and every illegal placement is refused with a named
error code.

### N2 — Network-aware fulfilment ✅ implemented

- Allocation refuses a destination outside a configured minor/satellite coverage and
  records the hub's role in the allocation reason.
- A major remains the only role that can serve across zones.
- Proof: `network-api.test.js` (eligibility rules) and `fulfillment-api.test.js`
  (existing split still allocates).

**Exit:** a minor cannot absorb demand outside its coverage; the reason string shows
which role served the order.

### N3 — Transport services and order journey read model ✅ implemented

- `transportServices` catalogue (mode, level, transit hours, capacity, active), unique
  code per org, list/create/update endpoints.
- Orders carry `serviceLevel` and optional pinned `transportServiceId`; legs are stamped
  at dispatch; promise = requested window, else service transit, with `eta.basis`.
- `GET /api/v1/orders/:id/journey` and `progress` summary on every order.
- Orders UI: service level + service selects, service catalogue panel, journey stages,
  progress bar, legs and source/zone route, queue shows `stage · percent`.
- Proof: `backend/test/domain/journey.test.js`, journey assertions in
  `fulfillment-api.test.js`; frontend build/lint/tests.

**Exit:** an operator can see an order move Placed → Allocated → Dispatched → In
transit → Delivered with per-leg evidence, and can explain the ETA's basis.

### N4 — Capacity split per transport service ✅ implemented

- `backend/src/domain/legSplit.js` is the pure rule: capacity 4 with quantity 10 gives
  `[4, 4, 2]`, and the parts always sum exactly to the hop quantity. No capacity (null,
  0, negative) keeps one leg.
- `createHopLegs` in `backend/src/store/orders.js` turns a hop into its legs for both
  dispatch and the receive-gate release. Parts share the hop's `orderLegPlans` row through
  `legPlanId` (the plan row records `shipmentIds`), so the chain never forks into duplicate
  sequences, and each part gets `partIndex`/`partCount`/`quantity` and its own reference
  (`…-T1-02A8P2`).
- The ledger records one movement per part, so a split is visible in the stock books.
- A part carries `receivedBatchId`; the released hop dispatches from exactly the batches
  its parts arrived in (`receivedBatchId` on each part), because each receipt books into its
  own batch. This is what keeps a split transfer from over-drawing one batch.
- The hop is `received` only when every part has arrived (its undelivered parts are what
  say it is still open);
  the next hop is released in the same transaction as the last part, and never before.
- Journey/progress do not assume one leg per hop: `delivered` waits for every delivery leg
  and progress stays stage-based, while each leg reports `part i/n` and its units.
- UI: journey legs and delivery legs read `hop 1/2 · part 2/3 · 4 units · …`.
- Proof: `backend/test/domain/legSplit.test.js` (arithmetic) and
  `backend/test/fulfillment/capacity-api.test.js` (capacity 4, quantity 10 → 3 legs 4/4/2
  summing to 10; partial receipt does not release the next hop; customer hop splits the
  same way; capacity null → 1 leg of 10).

**Exit:** met — a service's per-vehicle capacity is enforced, not merely stored.

### N5 — Hub-to-hub transfer execution ✅ implemented

The hierarchy decided **who may serve**; this slice makes the physical hub-to-hub
movement real, under ADR 0020's flow rules.

- `backend/src/domain/legPlan.js` plans the hub chain per allocation; the store persists
  it as `orderLegPlans` (`sequence`, `hopIndex`/`hopCount`, `kind`, `fromHubId`/`toHubId`,
  `fromZoneId`/`toZoneId`, `quantity`, service, `status`, `shipmentId`).
- Planning rules: destination inside a minor/satellite coverage and stock there → single
  delivery leg; stock at the zone's major → transfer major → serving minor, then delivery;
  cross-zone → transfer major → major, then delivery; a minor/satellite consolidates at
  its own major first. A hub can only receive into an attached storage area, so the
  planner never invents capacity. With no network zone configured the plan is the old
  single delivery leg.
- Dispatch creates only the first hop: a transfer writes `transfer_out` at the source and
  a `transfer` leg; a delivery keeps writing `dispatch`, as before.
- `POST /api/v1/shipments/:shipmentId/receive` writes `transfer_in` into the planned
  storage area at `toHubId` (as its own batch), marks the leg delivered and releases the
  next planned hop in the same transaction. A second receipt is refused with
  `TRANSFER_ALREADY_RECEIVED`; a hub without the storage area refuses with
  `HUB_STORAGE_REQUIRED`.
- Ledger fold: `committed` subtracts `transfer_out` as well as `dispatch`, so a fully
  allocated batch can leave a hub without going negative.
- Journey: `at_hub` becomes real with times; the transfer carries its own promise, and
  the customer leg is created by the receipt. Orders UI gains a Receive action.
- Files: `backend/src/domain/legPlan.js`, `store/orders.js`, `store/inventory.js`,
  `domain/stockFold.js`, `domain/journey.js`, `http/routes/shipments.js`,
  `db/indexes.js`, `frontend/src/fulfillment/OrdersView.jsx`, `frontend/src/api/client.js`.
- Proof: `backend/test/domain/legPlan.test.js` (planner cases) and
  `backend/test/fulfillment/transfer-api.test.js` (major → minor and cross-zone plans,
  `transfer_out`/`transfer_in`/`dispatch` movements, double-receive refusal, journey
  `at_hub` → `delivered`). The API test needs a reachable MongoDB.

**Exit:** met 2026-12-07 — an order served across hubs shows a real hub-to-hub leg backed
by two ledger movements, and the customer leg cannot start before the hub receives.

### N6 — Rename storage zones to `storageAreas` ✅ implemented

Two different things were called "zone" in code and API. This slice removes the
ambiguity without changing behaviour:

- `zones` → `storageAreas`, `hubZones` → `hubStorageAreas`; `zoneId` →
  `storageAreaId` on `stockBatches`, `inventoryMovements`, `stockLevels`, `allocations`
  and `hubStorageAreas`; `products.defaultZoneId` → `defaultStorageAreaId`;
  `orderLegPlans.fromZoneId|toZoneId` → `fromStorageAreaId|toStorageAreaId`.
- Code: `backend/src/store/storageAreas.js`, `http/routes/storageAreas.js`,
  `http/resources/storageAreas.js`, `domain/storageAreas.js`;
  `frontend/src/storageAreas/StorageAreaManager.jsx`. Permissions are
  `storage_area.read|write`; error codes are `STORAGE_AREA_NAME_TAKEN`,
  `STORAGE_AREA_NOT_FOUND`, `STORAGE_AREA_NOT_EMPTY`.
- API `/api/v1/storage-areas` (responses carry `storageAreas`); `/api/v1/zones` and
  `/api/v1/hubs/:hubId/zones` stay as deprecated aliases for one release
  (`API_REALTIME.md`). Hub stock resources expose `storageAreaId` and
  `storageAreaName`.
- One-way migration `backend/scripts/migrate-storage-areas.js` (dry run by default,
  `--apply` to change, needs only `MONGODB_URI`), implemented in
  `src/db/migrations/storageAreas.js`. It renames or **merges** into a target collection
  the app already created, then drops the legacy collection, so the order of "start the
  API" and "run the migration" does not matter.
- Guard: a database that still holds `zones` with no `storageAreas` documents answers
  `GET /storage-areas` with `migrationRequired: true` and a `migrationHint` that names the
  script (also on `GET /zones` and the hub-scoped list), and only when the list is empty,
  so a normal request adds no extra queries. The Storage areas tab shows that
  hint instead of an empty list, and Inventory says why stock cannot be received.
- Proof: `backend/test/store/storageAreasMigration.test.js` seeds the old shape, asserts
  the dry run changes nothing, applies the migration, checks every renamed field, and
  asserts the ledger folds to the same totals before and after.
  `backend/test/http/storageAreas.test.js` covers the three deprecated alias paths and the
  guard on an unmigrated database. The full backend and frontend suites pass.

**Exit:** met 2026-12-10 — no document or endpoint uses "zone" for a storage area;
"zone" without a qualifier means geography. The UI tab now reads **Storage areas**.

**Dev database migrated 2026-12-10:** 6 storage areas and 4 hub memberships moved from
`zones`/`hubZones`; the legacy collections are dropped and a second dry run reports no
steps. Other databases that hold pre-N6 data still need
`node --env-file-if-exists=.env scripts/migrate-storage-areas.js` (dry run), then again
with `--apply`.

### N7 — Zone boundaries and replenishment ✅ implemented

**Goal:** the destination zone is a fact, not a nearest-major guess, and every replenishment
edge is legal by the hierarchy itself, not by a caller's good behaviour. Three slices, in
this order. Each slice lands with its docs and its proof; do not start the next one first.

**Already done (2026-12-09):** `GET /api/v1/analytics/network` (`hubToHubVolumeByPair`)
counts transfer legs per hub pair with hub names joined and reports
`coverage: { hubsWithoutZone, zonesWithoutMajor }`. The analytics drawer shows both. Proof:
`backend/test/analytics/analytics-api.test.js` and `frontend/test/components/analyticsStates.test.jsx`.

#### N7a — Zone boundary polygons ✅ implemented 2026-12-12

Implemented: `networkZones.boundary` (one closed ring, no holes) is validated in
`domain/geo.js`, stored by `POST`/`PATCH /network-zones`, refused on overlap with
`409 ZONE_BOUNDARY_OVERLAP`, indexed with `2dsphere`, and returned with `hasBoundary`.
`resolveDestinationZone` in `domain/legPlan.js` uses containment when the zone has a
boundary and a major, falls back to the nearest major otherwise, and returns `zoneBasis`
only in the journey `route` (the plan rows do not duplicate it). The Network tab draws the
ring as a solid outline instead of the estimated circle, and the order detail names the
rule. The Network tab sets a boundary in place: **Set boundary**, click map corners,
**Save boundary** (or **Redraw**/**Clear**), with the draft ring and its corners drawn on
the map. Proof: `backend/test/domain/geo.test.js`, `backend/test/domain/legPlan.test.js`,
`backend/test/fulfillment/network-api.test.js`, and
`frontend/test/components/networkView.test.jsx`. Still planned below are the original
contract lines, kept as the reference.

- `networkZones.boundary`: optional GeoJSON `Polygon`, `null` means "no boundary set".
  Accept it on `POST /network-zones` and `PATCH /network-zones/:zoneId`, validate it in
  `backend/src/domain/network.js` (closed ring, at least four positions, first equals last,
  lon/lat in range, no ring crossing itself), and add a `2dsphere` index. The resource
  returns the ring unchanged, plus `hasBoundary`.
- Destination zone: `planOrderLegs` resolves the zone by point-in-polygon over the zones
  with a boundary. Nearest major stays as the fallback, and the plan records which rule it
  used (`zoneBasis: 'boundary' | 'nearestMajor'`) so the reason is visible, not guessed.
- `zoneOfHub` and the `coverageRadiusKm` check stay as they are; a polygon narrows the
  destination, it does not replace hub coverage.
- Overlapping polygons must be refused at write time per organization, because two zones
  that both contain a destination make the plan ambiguous.
- UI: Network tab draws the boundary as a token-coloured outline, and the order detail
  names the rule it used.
- Docs: ADR 0020 §6, `DATA_MODEL.md` (`networkZones`), `API_REALTIME.md`, `MAP_UX.md`.
- Proof: domain test with a point inside, a point outside, a boundary point, and a zone
  with no polygon; API test that a destination inside a polygon plans the leg chain of that
  zone; map test that the outline is drawn from the resource.

#### N7b — Hierarchy-only replenishment ✅ implemented 2026-12-12

Implemented: `GET /inventory/replenishment-suggestions?hubId=` folds both hubs' ledgers
and answers the legal source, the products below their reorder point, the quantity capped
by source stock and an optional service's `capacityUnits`, and a `basis` sentence.
`domain/replenishment.js` holds the rules (minor → its zone's major, satellite → its parent
major, a major is never replenished from below). The low-stock policy is the product's
`reorderPointUnits` for now; the per-hub point of ADR 0013 can layer on top without
changing the response. The Inventory tab lists the suggestions for the selected hub with
the reason and never creates a transfer. Proof: `backend/test/domain/replenishment.test.js`
and the stock case in `backend/test/fulfillment/network-api.test.js`. The original contract
follows.

- Read model, no new collection: `GET /api/v1/inventory/replenishment-suggestions?hubId=`
  answers `{ suggestions: [{ fromHubId, toHubId, productId, quantity, reason, basis }] }`
  for the active organization and one destination hub, derived from stock levels and hub
  roles.
- Legal edges only: major → minor in the same zone, major → satellite through its
  `parentHubId`. A minor is never a source for another minor, for a major or for a
  satellite, and no edge crosses a zone boundary. A destination hub with no legal source
  answers an empty list plus a reason (`NO_MAJOR_IN_ZONE`, `SOURCE_OUT_OF_STOCK`), never a
  chain that invents capacity.
- Quantity comes from the destination's shortfall against its reorder point, capped by the
  source's available stock and the transfer service's `capacityUnits` when the service is
  named. The response states the basis in words so the operator can check it.
- UI: Inventory tab shows suggestions for the selected hub with the reason and an action
  that pre-fills a transfer, not one that dispatches silently.
- Docs: ADR 0014/0020 consequences, `API_REALTIME.md`, `MAP_UX.md`, `DATA_MODEL.md`
  (says there is no stored suggestion).
- Proof: domain test over the full legality matrix (every role pair, same and other zone,
  satellite parent) and an API test that a cross-zone or minor-to-minor edge is impossible
  to obtain.

#### N7c — Satellite exceptions in analytics ✅ implemented 2026-12-12

Implemented: `GET /api/v1/analytics/network` answers one row per satellite with its parent
major, zone and coverage radius, plus `exceptionCount` and `delayedCount` from legs that
touch the satellite in the window (`satelliteExceptionsByHub` pipeline). `coverage` gains
`hubsWithoutParent`, and a satellite with a missing or non-major parent keeps a null parent
instead of being dropped. The analytics drawer has a satellite section after the hub
volume chart. Proof: the network case in `backend/test/analytics/analytics-api.test.js`
(grouping, parent name, zone, the new gap, organization scope) and
`frontend/test/components/analyticsStates.test.jsx` (populated and empty). The original
contract follows.

- Extend `GET /api/v1/analytics/network` with exceptions grouped per satellite and its
  parent major, and with `coverage.hubsWithoutParent`.
- UI: the analytics drawer gains one satellite section, exception first.
- Proof: API test for grouping, organization scope and the new coverage gap; component
  test for the empty and populated states.

**Non-goals:** no automatic transfer creation, no suggestions stored, no AI ranking
(ADR 0015 keeps AI as an advisor), no change to the ledger or to simulation isolation.

**Exit:** bounds are explicit, the plan names the rule it used, and every replenishment
edge is legal by construction.

**Verification:** `cd backend && npm test`, `cd frontend && npm test && npm run lint &&
npm run build`, plus the browser walk below with a polygon zone, a suggestion list and the
satellite analytics section.

### N8 — Documentation and coverage close-out ⏳ ongoing with each slice

- ADR index, ROADMAP phase status, PROJECT scope bullets, DATA_MODEL, API_REALTIME,
  EVENT_PIPELINE and MAP_UX are updated in the same change as the slice.
- The coverage matrix below is re-scored at each slice exit, never in advance.

### N9 — Tracing and activity UI (proposal, next build)

N4-era work already made one leg one table row in the journey and the order legs, so a
package is read left to right. The rest of the tracing surface is a full slice, not a
one-session edit: it touches the shell, the map, the order and shipment panels at once.
Common tracking dashboards (carrier portals, 3PL control towers) settle on the same four
ideas, and this project has the data for all four.

1. **One search box for any reference.** Today the filter bar searches shipments only, so
tracking an order number means opening the Orders tab first. Search should answer with the
order, its legs, the customer reference and the SKU lines, and select the match across
tabs. Needs a small resolver on the existing list endpoints; no new collection.
2. **One timeline per package.** The shipment panel has events and audit; the order has
   stages and legs. Show both in one chronological strip with `relative time` and the
   absolute time on hover, and mark gaps where a promised time passed without an event.
   The merge helper in `frontend/src/realtime/merge.js` is the natural base.
3. **A route strip above the detail.** `origin → hub (zone) → hub (zone) → customer`, with
   the open leg highlighted and each hop's part count. It replaces reading a list to find
   "where is it now"; the data already exists in `journey.legs` and `queueRoute`.
4. **Activity across the network.** One feed sorted exception first, then late, then new:
   shipments opened, legs received, exceptions raised, and orders placed. It reuses the
   analytics range and the exception panel, so no new endpoint is needed for a first version.

The slice also covers saved filters ("my exceptions") and the scan/keyboard entry path for
a reference. Every step keeps the design tokens, the map-first rule (ADR 0004) and the
simulation isolation; no new dependency. Update `docs/MAP_UX.md` and `docs/REQUIREMENTS.md`
in the same edit, and prove each step with a component test plus the existing browser click
walk in this document.

**Checked in the browser (2026-12-10):** the journey table reads in one direction at
1440 px and still fits inside its own scroll box at 760 px and 420 px; the page never
scrolls sideways. The check found one defect and it is fixed: the legs were listed twice,
and the lower copy had no hop or part. The journey is now the only leg table, and
**Order legs** appears only when the journey read fails, with a sentence saying the hop
position is missing.

### C1–C6 — Customer side and the three-tab tower ✅ implemented 2026-12-12

Owner decision: the control tower could not go further with invented orders, so the
**customer side** was built first. The warehouse side already exists as stock, receipts,
write-offs and transfers; it is now composed under Network instead of two more tabs.

- **C1 — Identity and scope.** `customerAccounts` (code-unique per organization),
  `memberships.customerAccountId`, role `customer` with `order.place` + `portal.read`,
  `customer.read` / `customer.write` for operators, and customer-account CRUD. No data
  migration: an order without an account is an operator order. ADR 0023.
- **C2 — Sourcing preview and acceptance.** `POST /orders/sourcing-preview` reads the
  same coverage rule as `allocate` and writes nothing; `POST /orders/:id/acceptance`
  accepts (runs allocation) or declines with a reason. `Incoming` shows the count.
- **C3 — Three tabs.** Shipments, Orders, Network. Storage areas and stock are sub-tabs of
  Network; Customers is a sub-tab of Orders. The views are composed, not rewritten.
- **C4 — Portal ordering.** The portal shell renders when the active role is `customer`.
  Catalogue with an availability band, saved destination, live sourcing preview, and a
  Place order button that stays disabled until the network can cover every line.
- **C5 — Portal tracking.** Six customer stages, a progress bar, a promise banner, line
  contents, per-shipment rows and a chronological history. One stage map, no internal
  vocabulary, no hub names.
- **C6 — Docs and demo.** ADR 0023, DATA_MODEL, API_REALTIME, REQUIREMENTS (FR-CUS-01..06),
  MAP_UX, DESIGN_SYSTEM and this note. `scripts/seed-customer-demo.js` is idempotent and
  creates one customer account, one portal user and up to three simulated orders.

**Proof:** `backend/test/domain/sourcing.test.js` (coverage, split, short line, promise),
`backend/test/domain/customerView.test.js` (every stage, delayed overlay, cancelled),
`backend/test/auth/permissions.test.js` (customer role), and
`backend/test/fulfillment/portal-api.test.js` (scope, 403 on tower reads, 404 on a foreign
order, preview writes nothing, accept allocates, decline needs a reason). Frontend:
`frontend/test/portal/portalState.test.js` and `portalApp.test.jsx`.

#### C7 — Standard cart, confirmed orders

Owner decision 2026-12-12: the customer side must work like a normal shopping portal.

- **One editable cart.** `carts` holds item, quantity and the product's unit for one
  account. `PUT /portal/cart` replaces every line in one write and increments `version`;
  `GET /portal/cart` returns the draft with product names and units. Units now include
  `metre` and `square_metre`, and a quantity is always a whole number of that unit, so the
  stock ledger keeps counting.
- **No lost update.** Every save carries the version the client last read. A stale save is
  `409 CART_VERSION_CONFLICT` with the current cart, and the browser keeps the local edits
  and adopts the new version, so the next save is an explicit choice. Checkout sends only
  the version: the order is built from the server cart, not from client state, and the cart
  is cleared afterwards.
- **Every edit is logged.** Each cart save appends a `customer.cart_updated` audit entry
  with the previous and new version and the line summary; each order appends
  `customer.order_placed` with the cart version it consumed.
- **Confirmed at placement.** There is no payment step, so a portal order is stored
  `accepted` and status `placed`. The acceptance command and `Incoming` view remain for
  any order that is pending, and now answer `409 ORDER_NOT_PENDING` for a confirmed one.
- **Customers sub-tab form.** An operator can create a customer account (code, name,
  address label) without leaving the Orders workspace.
- Cancellation, refund and exchange are **not** in this slice.

**Proof (no database needed):** `test/domain/cart.test.js` (duplicate line, whole quantity,
bound, version), `test/domain/acceptance.test.js` (accept/decline rules), and
`test/http/portalResources.test.js` (cart lines, stage mapping, leak guard). The
`portal-api.test.js` walk covers cart save, a stale save, checkout from the cart, and the
confirmed order.

**Known limit:** the API test needs a reachable MongoDB. If the database is unreachable
the test skips only when `MONGODB_URI` is unset; a live-but-unreachable cluster fails it.

## Phase-coverage matrix

"Complete" means the original phase's **written exit criteria** are met by N1–N8, not
that adjacent work is nice to have.

| Phase (ROADMAP) | Exit criteria | Covered by N1–N8? | Notes |
|---|---|---|---|
| Phase 1 — Foundation | clean start/build/test, no secrets | Already met | untouched |
| Phase 2 — Live data / events | duplicate, late, out-of-order events; relay recovery | Already met | journey adds no new event type |
| Phase 3 — Fulfillment domain | order split across hubs, reserved atomically, moved on map, **delivered**, returns, analytics | **Partially** | split/reserve/map movement, journey and **hub-to-hub transfer execution (N5)** are in place; **returns and analytics (N7) remain**. The Phase 3 exit sentence still needs those. |
| **Phase 3.5 — Network & transport** (this document) | zone hierarchy, coverage, transport catalogue, journey visibility | **Fully met by N1–N4** | N4 enforces `capacityUnits`, so the transport catalogue is no longer advisory. |
| **Phase 3.6 — Hub-to-hub movement** | transfer legs with ledger movements, receive gate, journey `at_hub` | **Fully met by N5 + N7** | N5 gives real transfer legs, `transfer_out`/`transfer_in`, the receive gate and `at_hub`; N4 splits legs by capacity; N7 completes boundaries, hierarchy replenishment and satellite analytics; N6 renamed storage areas. |
| Phase 4 — Supply simulation | scenario disrupts a region, network re-balances | Not covered | blocked on N5/N7 for a truthful re-balance; simulation itself untouched |
| Phase 5 — Reliability / real ingestion | one real source, documented gaps | Not covered | untouched |
| Phase 6 — Intelligence | measured against baseline, non-mutating | Not covered | untouched |
| Phase 7 — Scale | load/recovery objectives tested | Not covered | untouched |

**Answer to "which phases would be completely covered if this plan completes":**
Phase 3.5 is completely covered by N1–N3 (done). Phase 3 is completed once returns and
analytics join the delivered fulfillment work (N5 is done); N4 and N6 are quality gates,
not scope expansion. Phase 3.6 (hub-to-hub movement) is covered by N5 (done) + N7.
Phases 4–7 are not covered by this plan.

## Verification commands

```
cd backend && npm run lint
cd backend && node --env-file-if-exists=.env --test test/domain/journey.test.js
cd backend && node --env-file-if-exists=.env --test test/domain/legPlan.test.js
cd backend && node --env-file-if-exists=.env --test test/domain/inventory.test.js
cd backend && node --env-file-if-exists=.env --test test/fulfillment/network-api.test.js
cd backend && node --env-file-if-exists=.env --test test/fulfillment/transfer-api.test.js
cd backend && node --env-file-if-exists=.env --test test/fulfillment/fulfillment-api.test.js
cd frontend && npm test && npm run lint && npm run build
```

Browser click test (manual, recorded in the task): create a zone → place a major →
add a minor with coverage → add a satellite under the major → create a transport
service → place an order with that service → allocate → dispatch → open Journey and
confirm stage, percent, source hub/zone and leg ETA.

#### N7c refinement (2026-12-13)

The fresh-eyes pass removed three fields the drawer never read: `coverageRadiusKm`,
`zoneName` and `parentHubId` on each `satellites` row. The store no longer builds a zone
name map or projects `coverageRadiusKm`, and zones are fetched as ids only. The drawer now
renders all three ranked lists (status, hub pair, satellite) with one `ChartRow`, and the
satellite pipeline name is a constant instead of a hard-coded string. A number the operator
cannot act on is noise, so it is gone; `coverage.hubsWithoutParent` still carries the gap.

### C8 — Customer cancellation before dispatch ✅ implemented 2026-12-13

Owner decision 2026-12-13: the customer side needed the one action a normal shop has after
checkout.

- `POST /portal/orders/:orderId/cancel` (`order.place` + CSRF, body `{ reason }`) cancels an
  order of the caller's own account. A missing reason is `400 REASON_REQUIRED`; a foreign id
  is `404`, not `403`.
- It calls the same store `cancel` the tower uses, so every `reserved` allocation is
  released with `reservation_release` and the order becomes `cancelled`; a
  `customer.order_cancelled` audit entry keeps the reason.
- After dispatch the answer is `409 ORDER_ALREADY_SHIPPED` with a plain sentence. A return,
  a refund and an exchange stay out of scope (ADR 0024).
- The portal offers the action only while the stage is `received` or `preparing`.

**Proof:** `backend/test/fulfillment/portal-api.test.js` (missing reason, foreign order,
release of an allocated order, refusal after dispatch),
`frontend/test/portal/portalState.test.js` (which stages offer the action).

### C9 — Saved delivery addresses ✅ implemented 2026-12-14

Owner decision 2026-12-14: a customer orders to a site, not to one fixed account point.

- `customerAccountAddresses` holds the label, point, contact and `isDefault` for one
  account. The first site is the default; `PUT /portal/addresses/:id/default` moves the
  flag and sets `customerAccounts.defaultDestination` to the same point and label.
- The portal lists sites by name only (`GET /portal/addresses`), adds one
  (`POST /portal/addresses`, at most 20) and offers a picker above the catalogue. The
  catalogue bands and the sourcing preview follow the chosen `addressId`; a raw
  `destination` in a portal preview is `400 ADDRESS_SELECTION_REQUIRED`.
- Checkout takes `addressId` and copies the site onto the order as `customerAddressId` and
  `deliveryAddress { label, point }`. A foreign id is `404 ADDRESS_NOT_FOUND`; an account
  with no saved site falls back to its destination, so old accounts keep working.
- The operator order resource names the site, so the tower reads the same address the
  customer chose. The portal never returns a point or a hub name. ADR 0025.
- The demo seed saves two sites for the buyer: Durgapur (default) and Chennai, so the
  picker shows a different plan and a different promise from one account.

**Proof:** `backend/test/domain/customerAddresses.test.js` (validation, bound),
`backend/test/http/portalResources.test.js` (no point in the payload, copied label), and
`backend/test/fulfillment/portal-api.test.js` (first site default, foreign id 404, default
move updates the account, catalogue and preview follow the site, checkout copies it, a raw
point is refused). Frontend: `frontend/test/portal/portalState.test.js` (labels, fallback,
draft checks) and `frontend/test/components/portalApp.test.jsx` (picker sends `addressId`,
add-address form).

### C10 — Order again ✅ implemented 2026-12-14

- The portal order detail names every line by `productId` and the site as
  `deliveryAddress { id, label }`.
- **Order again** on a past order rebuilds the cart from the current catalogue at the cart
  version the portal last read. An item the catalogue no longer lists is dropped and named
  in the notice; the chosen site is kept when it is still saved.
- Nothing is placed: the customer lands on the cart review step. A stale cart version keeps
  the rebuilt lines as unsaved edits and shows the conflict, like any other save.
- Docs: `REQUIREMENTS` FR-CUS-12, `API_REALTIME.md`. No new endpoint.

**Proof:** `frontend/test/portal/portalState.test.js` (`reorderLines`: kept lines, dropped
name, empty) and `frontend/test/components/portalApp.test.jsx` (the button writes the cart
at the read version and names the missing item);
`backend/test/http/portalResources.test.js` carries `productId` and the site id.

### C15 — Storefront redesign ✅ implemented 2026-12-15

Owner request 2026-12-15: the customer side must read as a real shopping platform from the
first glance. References: Shopify Polaris patterns (<https://polaris.shopify.com/>),
EverShop (<https://evershop.io/>), SparkLayer B2B ordering (<https://www.sparklayer.io/>),
Baymard accounts and self-service guidance
(<https://baymard.com/research-articles/current-state-accounts-selfservice>).

- The portal is a light storefront with its own `--shop-*` and `--font-portal-*` tokens in
  `:root`; the dark tower theme is untouched. Tokens, contrast table and rules are in
  `DESIGN_SYSTEM.md` §11.
- Shell: top bar with brand and shop name; one nav with Shop, Cart (unit badge only),
  Orders and Account; avatar and Sign out. At ≤900 px it is a fixed bottom nav. A
  sticky dark cart bar shows units while the cart has items and the cart page is closed.
- Shop: hero with the delivery-site select, client-side search over name or SKU
  (`filterProducts`), product cards with `ProductArt` tiles. The demo catalogue has no
  photos: each product gets a flat tint (`productTone`, 4 tones) and a line glyph
  (`productGlyph`: valve, gasket, roll, fitting, box) from its name and SKU. A card shows
  **Add to cart**, then the quantity stepper in its place.
- Cart: line cards with stepper and remove; **Save cart** stays explicit (C7 versioning);
  summary with Check delivery result, optional reference and Place order. `submitOrder`
  adopts the cart the server cleared with the order, so the shop does not show placed
  lines until the read ends.
- Orders: order cards; the detail (tracker, items with Order again, shipments, history,
  address, cancel) replaces the list inside Orders and **All orders** goes back. Account:
  profile facts, saved addresses with the default action, add form.
- No API, domain or data change; no new dependency. No hub name, stock figure or internal
  code reaches the shell; the tests assert there is no "hub" text.
- Proof: `frontend/test/portal/portalState.test.js` (glyph, tone, search, initials, stage
  tone), `frontend/test/components/portalApp.test.jsx` (badge, cart bar, search, save,
  check, place, order again, order detail and back), `frontend/test/design/{contrast,
  typography}.test.js`, screenshots `screenshots/c15-*.png`. Frontend suite 365 tests pass.

### Customer-side plan 2026-12-15 (C11–C14, not built yet)

Owner request 2026-12-15: every order needs a customer-facing id, tracking must be a
clear place, and help needs a thread on the order. The plan follows what established
shops do: Shopify shows a human order number (`name`, e.g. `#1001`) and keeps the
internal `id` for lookups; tracking pages translate internal states into a few plain
stages with an estimate and a delay message; support tools keep one ticket thread per
order with a status. References:

- Shopify Order API, `name` vs `id`: <https://shopify.dev/docs/api/customer-account-ui-extensions/2026-04/target-apis/order-apis/order-api>
- Shopify order status pages: <https://help.shopify.com/en/manual/orders/status-tracking/order-status-overview>
- Baymard, accounts and self-service tracking: <https://baymard.com/research-articles/current-state-accounts-selfservice>
- Intercom ticket states: <https://www.intercom.com/help/en/articles/9730130-how-ticket-states-work>
- 17TRACK, tracking pages that reduce support work: <https://www.17track.net/en/blog/order-tracking-pages-that-reduce-customer-support-work>

#### C11 — Order number (identity) ✅ implemented 2026-12-15

- `customerOrders.orderNumber` is `ORD-<YYYY>-<6 digits>`, unique per organization. A
  counter per organization and year gives the sequence; a failed order leaves a gap,
  never a repeat. A partial unique index is the second guard. `_id` stays internal;
  `reference` stays the operator reference.
- Portal list, detail, confirmation, cancel and reorder notices show the number. The
  tower list shows it next to the reference. A resource read returns it on both surfaces.
- Migration `scripts/add-order-numbers.js`: dry run by default, `--apply` numbers existing
  orders oldest first and repeats safely. Run it with `node --env-file-if-exists=.env
  scripts/add-order-numbers.js` (then add `--apply`) before the new version takes traffic,
  so old orders keep their place in the sequence.
- Deferred: a search box. The number is indexed and ready for it, but no surface has a
  search field yet; C13's support queue can add one.
- Proof: `backend/test/domain/orderNumber.test.js`, `backend/test/store/orderNumbers.test.js`
  (parallel allocation, per-year reset, backfill order and re-run),
  `backend/test/http/portalResources.test.js` and `backend/test/fulfillment/portal-api.test.js`
  (the number on the portal and tower reads), `frontend/test/components/portalApp.test.jsx`
  (the list shows the number and the reorder notice uses it).

#### C12 — Tracking view ✅ implemented 2026-12-15

- One **Track** card per order on the portal detail: the current stage, `estimate { at,
  basis }` with its plain basis sentence (`service` = transport service time, `requested` =
  the date the customer asked for), one next-step sentence, `latestAt` (latest milestone
  or cancel time), the progress bar, the six customer stages with their times, and the
  cancel entry with its reason and note when cancelled.
- `estimateFor` in `backend/src/http/resources/portalOrders.js` picks the latest leg date
  (split deliveries have one arrival), falls back to the requested window, then `null`.
  The summary `promiseAt` reads the same value. A missing estimate says plainly "No
  estimate yet" and explains when one appears.
- `viewFor` gives **Out for delivery** a time from the moving delivery leg (latest part
  wins). The timeline is built from the six customer stages only, so split parts and
  transfer legs read as one entry, never an internal stage.
- `nextStepNote` in `backend/src/domain/customerView.js` now states the next step for a
  delayed order by its stage and never promises a time.
- The separate History card is gone: the Track card is the one milestone list. An open
  order refreshes every 30 s while the tab is visible (`TRACK_REFRESH_MS`); a failed
  refresh keeps the last good view and shows no banner. No push (Phase 2).
- Two bugs found while proving the view: `GET /portal/orders/:id` passed `order.id`, which
  a hydrated order does not carry, so the journey was always `null` and no stage had a
  time; it now passes `String(order._id ?? order.id)`. The portal shipment row used the
  class `ship`, which is the tower's absolute map marker, so the row rendered outside its
  card; it is now `.shipitem` / `.shiplist`.
- Docs: `API_REALTIME.md`, `REQUIREMENTS` FR-CUS-14, `DESIGN_SYSTEM.md` §11.
- Proof: `backend/test/domain/customerView.test.js` (next-step sentence per stage, delayed
  stages, no promised time), `backend/test/http/portalResources.test.js` (estimate basis,
  missing estimate, `latestAt`, split legs as one milestone, no leaked internal fields),
  `backend/test/fulfillment/portal-api.test.js` (fresh order detail), plus
  `frontend/test/portal/portalState.test.js` (`estimateNote`) and
  `frontend/test/components/portalApp.test.jsx` (one Track panel, basis, empty estimate,
  30 s refresh only on a visible tab).

#### C13 — Help thread per order

- Collections: `supportThreads` (`organizationId`, `orderId`, `customerAccountId`,
  `status: open|closed`, `lastMessageAt`, unread counters) and `supportMessages`
  (`threadId`, `authorRole: customer|operator`, `authorId`, `body`, `createdAt`, `readAt`).
  One open thread per order.
- Portal: **Get help** on the order with a reason (`where is my order`, `damaged`, `wrong
  item`, `address`, `other`) and a message. The thread shows both sides, who wrote, when,
  and whether the team has read it. The customer can close it.
- Tower: a Support queue with unread counts, the order facts and a reply box. Replies are
  plain text, permission `order.write`; the customer scope is checked on every read.
- No internal vocabulary in the customer thread; no hub, stock or code names. Audit every
  open, reply and close. Email/SMS is out of scope for this slice; in-app unread is enough.
- Proof: domain tests for thread state and scope, API tests for foreign order 404, unread
  counts and close rules, component tests for the portal and the tower queue.

#### C14 — Cancellation hardening ✅ implemented 2026-12-15

- `cancellation { reasonCode, note, by, at }` is stored on the order by the shared
  `orders.cancel` store method. The customer sends a code from the fixed list in
  `backend/src/domain/cancellation.js` (`ordered_mistake`, `wrong_items`,
  `no_longer_needed`, `duplicate`, `other`) and an optional note of at most 500 characters;
  the tower cancel takes an optional note and stores `reasonCode: 'operator'`. The audit
  entry keeps `{ reasonCode, note }`. `FR-CUS-10` still allows a cancel only before a leg
  moves; a dispatched order is refused and nothing is stored.
- The portal detail carries `cancellation { reasonCode, reasonLabel, note, at }` and its
  timeline ends with `Cancelled: <reasonLabel>` plus the note when given. Older cancelled
  orders without a stored reason read plain `Cancelled`; a declined request keeps
  `acceptance.reason`.
- The tower order resource carries the same `cancellation`; the Orders queue row and the
  selected-order facts show `Cancelled: <reasonLabel> — <note>`, so support does not need
  the audit log. A declined portal order shows `Cancelled: Declined — <reason>`.
- The portal cancel card has the reason select and the optional note; the card and the
  post-cancel notice both say the held stock is released and nothing is charged.
- The storefront review in the same pass (C15) removed things that did not earn their
  place: the per-page uppercase kicker, the shop hero lead sentence, the order-count badge
  on the nav (the cart badge stays), the duplicate bag icon and the unused CSS.
- Proof: `backend/test/domain/cancellation.test.js`,
  `backend/test/http/portalResources.test.js` (portal timeline and tower resource),
  `backend/test/fulfillment/portal-api.test.js` (stored fields, portal and tower reads,
  operator cancel, audit), `frontend/test/portal/portalState.test.js` (reason list),
  `frontend/test/components/portalApp.test.jsx` (reason select, note, notice) and
  `frontend/test/components/ordersRoute.test.jsx` (tower queue and detail).
- Docs: `REQUIREMENTS` FR-CUS-10, `API_REALTIME.md`, `DATA_MODEL.md`, ADR 0024.

#### Execution order and open decisions

Build in this order, because each slice needs the one before it:

1. **C11** first: the order number is shown by C12, C13 and C14, and the search reads it.
   Intermediate work: counter collection and atomic allocation, unique index, backfill
   migration, resource field on every order response, portal and tower labels, search.
2. **C14** next: small and independent. It stores the cancellation reason that C13 shows in
   a help thread.
3. **C12** then: reads the journey and the order number; no new collection. Intermediate
   work: next-step sentences, estimate basis, milestone filter, 30-second refresh.
4. **C13** last: two collections, a portal thread and a tower queue with unread counts. It
   is the largest slice and needs its own permissions and audit tests.

Decisions to settle before the slice starts:

- Order number format (`ORD-<YYYY>-<6 digits>` proposed) and the starting number.
- Support response expectation shown to the customer (for example "within one working day").
- Can a customer reopen a closed thread, or open a second one on the same order? Proposal:
  one open thread, closed threads stay readable, a closed one cannot be reopened.
- Retention for support messages: keep with the order until the organization deletes it.
- Notification channel: in-app only for C13; email or SMS is a later slice.

#### Gaps this plan fills

Order identity (display vs internal), search by number, a single tracking surface, a
customer-visible cancellation reason, and one help thread per order with unread state.
Out of scope: refunds, payment, public tracking links, email/SMS, real-time push.

### N8 — The planned road before dispatch ✅ implemented 2026-12-13

`GET /orders/:orderId/route-plan` (`shipment.read`) runs the dispatch planner over the
order's reserved and dispatched allocations and returns the hops with hub names, zones,
roles and a status (`planned | active | received | delivered`). It writes nothing: no
`orderLegPlans` row and no leg. The Orders detail shows the chain and the open hop, so an
operator sees `Coimbatore Minor (Tamil Nadu) → Chennai Major (Tamil Nadu) → Kolkata Major
(West Bengal) → Durgapur Minor (West Bengal) → customer` before anything moves. The portal
never sees this read.

**Demo data:** `backend/scripts/seed-demo-network.js` (`npm run seed:demo`) builds that
exact network with real receipts, an operator login and a portal login. It is idempotent.

**Proof:** `backend/test/fulfillment/route-plan-api.test.js` walks the four hops, the
capacity split (two parts per hop), the receive gate and the final delivery, and asserts the
read wrote no plan row.
