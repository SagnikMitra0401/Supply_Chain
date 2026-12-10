# Hand-off prompt — Phase 3.6 next slice (N4 capacity split → N7 boundaries)

Use the block below as the next agent's opening prompt. It is written to be
self-contained; the surrounding notes explain how to use it. Everything named here is
in the working tree **uncommitted** on branch `master` at `399d9dc` (Phase 3, ADR 0019,
Phase 3.5 and slice N5 all ride in the same dirty worktree).

## What just landed (N5 — hub-to-hub transfer execution)

- `backend/src/domain/legPlan.js` — pure planner: destination zone = nearest major;
  stock at the zone major with a destination inside a minor's coverage → transfer
  major → that minor, then delivery; cross-zone → transfer major → major; a minor or
  satellite consolidates at its own major first. Only hubs with an attached storage area
  can receive. No network zone configured → single delivery leg (old behaviour).
- `backend/src/store/orders.js` — `dispatch` writes the plan to `orderLegPlans` and
  creates only the first hop (transfer writes `transfer_out` + a `transfer` leg;
  delivery keeps `dispatch` + a `delivery` leg). New `receiveTransfer` books a transfer
  in with `transfer_in`, marks the leg delivered and releases the next planned hop in the
  same transaction. Second receipt → `409 TRANSFER_ALREADY_RECEIVED`.
- `backend/src/http/routes/shipments.js` — `POST /api/v1/shipments/:shipmentId/receive`
  (`shipment.update` + CSRF).
- `backend/src/domain/stockFold.js` — `committed` subtracts `transfer_out` as well as
  `dispatch`, so a fully allocated batch can leave its hub without going negative.
- `backend/src/db/indexes.js` — `orderLegPlans` unique `(organizationId, orderId, sequence)`
  and `(organizationId, shipmentId)`.
- `frontend/src/fulfillment/OrdersView.jsx` + `frontend/src/api/client.js` — a Receive
  action on transfer legs; dispatch notice names the transfers.
- Tests: `backend/test/domain/legPlan.test.js`, `backend/test/fulfillment/transfer-api.test.js`,
  and a transfer-out fold case in `backend/test/domain/inventory.test.js`.
- Docs: ADR 0022 §5, DATA_MODEL (`orderLegPlans`, fold rule), API_REALTIME (receive route,
  dispatch plan), REQUIREMENTS FR-JRN-07/08, ROADMAP Phase 3/3.6, ARCHITECTURE §3a,
  PROJECT, EVENT_PIPELINE, WORKSTREAM (N5 ✅ and the coverage matrix).

## How to use this

1. Start a new session with the copy-paste prompt in §"Copy-paste prompt".
2. Do **one** slice (recommended: N4) end to end, including docs and tests.
3. Do not commit or push unless the owner asks.
4. Re-read the owner documents listed in the prompt before changing contracts.

## Copy-paste prompt

```text
You are continuing the Supply Chain Control Tower in D:\Supply_Chain (React + Vite
frontend, Node/Express + MongoDB backend, JavaScript only, no new dependencies without
justification). The repository docs are the contract. Read them before editing, keep
them in sync in the same change, and do not commit or push unless asked.

TASK
Implement slice N4 "per-service capacity split" from
md_docs/WORKSTREAM_PHASE3_5_NETWORK.md, end to end (backend, UI, tests, docs).
N5 (hub-to-hub transfer execution) is already delivered; do not rebuild it.

READ FIRST, IN THIS ORDER
1. md_docs/WORKSTREAM_PHASE3_5_NETWORK.md — ordered slices N1–N8, contracts and the
   phase-coverage matrix. N4 is the planned slice; N6 and N7 are later.
2. md_docs/docs/adr/0021-transport-services.md — service catalogue, service levels and
   what `capacityUnits` is supposed to mean.
3. md_docs/docs/adr/0022-order-journey-and-progress.md §5 — how a hop becomes a leg and
   why the plan (`orderLegPlans`) precedes the legs.
4. md_docs/docs/adr/0020-network-zones-and-hub-hierarchy.md — hub roles and flow rules the
   planner implements.
5. md_docs/docs/DATA_MODEL.md (orderLegPlans, shipments, movements) and
   md_docs/docs/API_REALTIME.md (orders, journey, receive).
6. Code: backend/src/domain/legPlan.js, backend/src/store/orders.js (dispatch and
   receiveTransfer), backend/src/domain/journey.js, backend/src/http/resources/orders.js,
   frontend/src/fulfillment/OrdersView.jsx, frontend/src/api/client.js.

WHAT ALREADY EXISTS (do not rebuild)
- Geographic networkZones with one major per zone, minors and satellites; invariants in
  backend/src/store/network.js with named error codes.
- Network-aware allocation; transport-services catalogue; order serviceLevel and optional
  transportServiceId; ETA with a stated basis (requested|service|unknown).
- N5: planOrderLegs + orderLegPlans; dispatch creates only the first hop; a transfer leg
  is backed by transfer_out at the origin and transfer_in at the receiving hub;
  POST /api/v1/shipments/:shipmentId/receive releases the next hop and refuses a second
  receipt; the journey shows at_hub and then delivered.
- Tests: backend/test/domain/legPlan.test.js, backend/test/fulfillment/transfer-api.test.js,
  backend/test/domain/journey.test.js, network-api.test.js, fulfillment-api.test.js.

THE GAP N4 MUST CLOSE
`transportServices.capacityUnits` is stored and shown, but nothing enforces it: one
allocation becomes one leg no matter how many units the service can carry. The workstream
matrix says the catalogue is advisory until this slice lands.

SCOPE FOR THIS SESSION (do all of it, nothing beyond it)
1. When the order's service has `capacityUnits` and a hop's quantity exceeds it, dispatch
   creates `ceil(quantity / capacityUnits)` legs for that hop, each carrying
   `partIndex`/`partCount` and its own quantity; the parts must sum exactly to the hop
   quantity. No capacity configured → one leg, as today.
2. All parts share the hop's `orderLegPlans` row (`legPlanId`); the plan must stay the
   single ordered chain and must not fork into duplicate sequences.
3. The journey must not read `delivered` until every part of every delivery hop is
   delivered, and progress must count legs honestly rather than assuming one leg per hop.
4. A transfer hop that splits into parts must still write exactly one `transfer_out` per
   part and must release the next hop only when every part has been received; a second
   receipt of the same part stays refused.
5. UI: the journey leg list and the delivery-leg list show `part i/n`; nothing else about
   the Orders view changes.
6. Tests: domain test for the split arithmetic; API test with capacity 4 and quantity 10
   → 3 parts (4/4/2) whose sum is 10, plus a capacity-null case → 1 leg. Reuse the N5
   harness in transfer-api.test.js where it fits.
7. Docs in the same change: ADR 0021 (enforcement section), DATA_MODEL (shipment part
   fields, orderLegPlans), API_REALTIME (leg fields), REQUIREMENTS FR-TSP-05 status,
   WORKSTREAM N4 exit + coverage matrix row, ROADMAP Phase 3.6. Do not claim returns or
   analytics.

DELIBERATELY OUT OF SCOPE
- N6 storage-area rename, N7 polygons/replenishment/analytics, returns, Phase 4 simulation.
- Do not change ADR 0011/0012/0014/0019/0020 semantics, the ledger fold, FEFO, or the
  N5 receive gate. Do not add a stored order stage or new dependencies.

DEFINITION OF DONE
- A service's per-vehicle capacity is enforced, the parts sum to the hop quantity, and the
  journey stays honest until every part has arrived. Evidence in the final message:
  commands run and their results.

CHECKS
cd backend && npm run lint
cd backend && node --env-file-if-exists=.env --test test/domain/legPlan.test.js
cd backend && node --env-file-if-exists=.env --test test/domain/journey.test.js
cd backend && node --env-file-if-exists=.env --test test/fulfillment/fulfillment-api.test.js
cd backend && node --env-file-if-exists=.env --test test/fulfillment/transfer-api.test.js
cd frontend && npm test && npm run lint && npm run build

API tests need a reachable MongoDB (MONGODB_URI in backend/.env). On 2026-12-07 the
configured Atlas cluster refused TLS connections and Docker Desktop could not start
because WSL2 is not installed, so the DB-backed suite could not run here. Verify the
database is reachable before blaming the code, and report skipped checks as skipped.
One known flake: test/components/selection.test.jsx occasionally misses a map marker in
the full run and passes alone.

ENVIRONMENT (local, Windows + Git Bash)
- API: `cd backend && PORT=4000 node --env-file-if-exists=.env src/api.js` (the parent shell
  sets PORT=0, so always pass PORT=4000). Health is /health, not /api/v1/health.
- Vite: http://localhost:5173; reuse it if it runs.
- Dev org "Demo Logistics", admin@example.test (local seed password).
- Click-test data: network zone "Deccan" (300 km) with Pune Major, Nashik Minor (80 km)
  and Goa Satellite (25 km under Pune); transport service ROAD-12; order CTRL-NET-1.
- Mongo rejects two indexes with the same key pattern and different options; the hierarchy
  uses the single partial index `network_one_major_per_zone`. `orderLegPlans` already has
  its two indexes — extend, do not duplicate.
- UI tokens only: no raw colours/font sizes, no 10px padding/margin/gap (design tests fail).

TERMINOLOGY (do not conflate)
- `networkZones` / `networkZoneId` = geographic zone.
- `storageAreas` / `storageAreaId` = storage area with pooled capacity (ADR 0019),
  renamed from `zones` by N6. `/zones` paths are deprecated aliases for one release.
- `orderLegPlans` = the planned hop chain; `shipments` = legs that exist. A plan row is
  evidence, never a second source of truth for the journey.

REPORT AT THE END
State what changed, which slice exit criteria are met, which remain (N6, N7, returns,
analytics), the checks actually run with results, and anything not verified (no committed
branch, no deployed environment). Do not claim unverified UI behaviour.
```

## Notes for the owner

- Recommended next-session budget: **N4 only**. It is small but touches dispatch, the
  journey derivation, the leg resource and the UI, so it should not share a session with
  the wide N6 rename.
- After N4, N7 (boundaries, hierarchy-only replenishment, analytics) is the slice that
  actually closes the Phase 3.6 exit; N6 is mechanical but wide and should stay isolated.
- Returns and fulfilment analytics are still open items of Phase 3; the coverage matrix in
  `WORKSTREAM_PHASE3_5_NETWORK.md` is the source of truth for what can be claimed.
- N5's API test could not be executed in the 2026-12-07 environment because no MongoDB was
  reachable; run it first in the next session.
- Nothing in the worktree is committed. Commit only when the owner asks.
