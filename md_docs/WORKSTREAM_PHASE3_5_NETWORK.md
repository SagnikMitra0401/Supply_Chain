# Phase 3.5 / 3.6 workstream — network zones, transport services and order journey

> **Status 2026-12-09:** N1–N5 are implemented and click-tested, including the receipt
> action in the Shipments panel and the shared hub/zone labels in the order queue and
> detail. N7's analytics half (hub-to-hub volume, coverage gaps) is implemented; its
> polygons and replenishment half are still planned. N6 (storage-area rename) is done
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

### N7 — Zone boundaries and replenishment ⏳ partially implemented

**Goal:** the destination zone is a fact, not a nearest-major guess, and every replenishment
edge is legal by the hierarchy itself, not by a caller's good behaviour. Three slices, in
this order. Each slice lands with its docs and its proof; do not start the next one first.

**Already done (2026-12-09):** `GET /api/v1/analytics/network` (`hubToHubVolumeByPair`)
counts transfer legs per hub pair with hub names joined and reports
`coverage: { hubsWithoutZone, zonesWithoutMajor }`. The analytics drawer shows both. Proof:
`backend/test/analytics/analytics-api.test.js` and `frontend/test/components/analyticsStates.test.jsx`.

#### N7a — Zone boundary polygons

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

#### N7b — Hierarchy-only replenishment

- Read model, no new collection: `GET /api/v1/inventory/replenishment-suggestions?hubId=`
  answers `{ suggestions: [{ fromHubId, toHubId, productId, quantity, reason, basis }] }`
  for the active organization and one destination hub, derived from stock levels and hub
  roles.
- Legal edges only: major → minor in the same zone, major → satellite through its
  `parentHubId`. A minor is never a source for another minor, for a major or for a
  satellite, and no edge crosses a zone boundary. A destination hub with no legal source
  answers an empty list plus a reason (`NO_MAJOR_IN_ZONE`, `SOURCE_OUT_OF_STOCK`), never a
  chain that invents capacity.
- Quantity comes from the destination's shortfall against its threshold, capped by the
  source's available stock and the transfer service's `capacityUnits` when the service is
  named. The response states the basis in words so the operator can check it.
- UI: Inventory tab shows suggestions for the selected hub with the reason and an action
  that pre-fills a transfer, not one that dispatches silently.
- Docs: ADR 0014/0020 consequences, `API_REALTIME.md`, `MAP_UX.md`, `DATA_MODEL.md`
  (says there is no stored suggestion).
- Proof: domain test over the full legality matrix (every role pair, same and other zone,
  satellite parent) and an API test that a cross-zone or minor-to-minor edge is impossible
  to obtain.

#### N7c — Satellite exceptions in analytics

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

## Phase-coverage matrix

"Complete" means the original phase's **written exit criteria** are met by N1–N8, not
that adjacent work is nice to have.

| Phase (ROADMAP) | Exit criteria | Covered by N1–N8? | Notes |
|---|---|---|---|
| Phase 1 — Foundation | clean start/build/test, no secrets | Already met | untouched |
| Phase 2 — Live data / events | duplicate, late, out-of-order events; relay recovery | Already met | journey adds no new event type |
| Phase 3 — Fulfillment domain | order split across hubs, reserved atomically, moved on map, **delivered**, returns, analytics | **Partially** | split/reserve/map movement, journey and **hub-to-hub transfer execution (N5)** are in place; **returns and analytics (N7) remain**. The Phase 3 exit sentence still needs those. |
| **Phase 3.5 — Network & transport** (this document) | zone hierarchy, coverage, transport catalogue, journey visibility | **Fully met by N1–N4** | N4 enforces `capacityUnits`, so the transport catalogue is no longer advisory. |
| **Phase 3.6 — Hub-to-hub movement** | transfer legs with ledger movements, receive gate, journey `at_hub` | **Partially** | N5 is done: real transfer legs, `transfer_out`/`transfer_in`, receive gate, `at_hub`. N7 (boundaries, hierarchy replenishment, analytics) and the N6 rename remain; N4 capacity splitting is done. |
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
