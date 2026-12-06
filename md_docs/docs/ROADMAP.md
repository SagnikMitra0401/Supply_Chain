# Delivery Roadmap

Do not build every capability at once. Complete each phase's exit criteria before advancing.

> **Scope discipline (2026-12-06).** Phases 3–7 describe a fulfillment platform far larger than
> the current codebase. The repository today is Phase 1 plus zero Phase 2: no Redis, no outbox,
> no worker, no Socket.IO. The fulfillment documents are a **design target, not a build queue**.
> Ship Phase 1 close-out and Phase 2 first. Do not let Phase 3–6 detail pull effort away from
> them, and do not treat a document existing as permission to start that phase.

## Phase 0 — Repository and foundation

- Inspect existing repository and preserve useful work.
- Agree folder structure and package manager.
- Create frontend/backend health skeleton.
- Configure lint, formatting, environment validation and test runner.
- Add CI build/test workflow.
- Create architecture decision records.
- Establish local database/Redis setup.

Exit: clean local start, build and test commands; no secrets committed.

## Phase 1 — Map-first MVP

Decisions: ADR 0007 (tile provider), 0008 (session transport), 0009 (membership and roles),
0010 (reference uniqueness). **Phase 1 is closed as of 2026-12-06** — see the exit criteria
below. Fulfillment work re-numbers the later phases; the decisions that shape it are
ADRs 0011–0015.

Work the milestones in order. Each one ends with lint, tests, formatting and a report of what
passes, what does not and what remains.

- M0 — Decisions recorded: ADR 0007–0010 and the exit criteria below. (complete)
- M1 — Identity and tenancy: users, organizations, memberships, sessions, Argon2id hashing,
  session cookie and CSRF, permission middleware, tenant scope on every query.
- M2 — Domain models and indexes: carriers, hubs and shipments; validation of coordinates, modes
  and statuses; unique reference per organization and mode; geospatial indexes.
- M3 — Map shell: Leaflet canvas, single tile adapter (OpenFreeMap default, OSM raster for
  development), origin/destination/current-location/hub markers, legend, non-map fallback.
  (complete)
- M4 — Shipment creation via map: origin and destination selected on the map, reference
  validation, duplicate rejection, and the new shipment appears in both map and list. A minimal
  sign-in surface and the bounded list/read endpoints support the browser flow; carrier
  assignment stays in M5. (complete)
- M5 — Detail panel and timeline: shipment context, location provenance and freshness,
  lifecycle timeline, carrier assignment, guarded status transitions and audit records.
  (complete)
- M6 — Filters, search and map/list synchronization: status, carrier, mode and time window;
  viewport-bounded map queries; selection preserved under filtering. Dense sets are aggregated
  in screen space into status-split cluster badges; a same-point cluster opens its shipments
  as a list, a spread cluster zooms to expand. (complete)
- M7 — Aggregation-backed charts: named pipelines with organization, mode and time bounds plus
  freshness metadata; overview and throughput charts. (complete: `shipmentCountsByStatus` and
  `shipmentThroughputByDay` under `/api/v1/analytics`, bucketed in the requested zone and
  zero-filled per day; every response carries its range, zone, mode and pipeline name.)
- M8 — Hardening and release gate: cross-tenant authorization matrix, general and login rate
  limits, CSRF and Origin checks, security headers, session revocation, dependency and secret
  scans in CI, and CI integration tests against a disposable MongoDB replica set.
  (implemented: security headers, general and login rate limits, org-switch audit, tenant matrix,
  dependency vulnerability scan, secret scan, the freshness-filter contract, and the exception
  surface; no Phase 1 gap remains.)

Exit (met on 2026-12-06; **Phase 1 closes with this batch**):

- An operator can create, inspect and manage sample shipments with map context, and map and list
  selection agree under filtering.
- A user in organization A cannot read or mutate organization B's shipment by ID, and cannot
  switch active organization without a membership.
- Every shipment mutation is permission-checked on the server, validated, and audit logged where
  privileged.
- A duplicate reference in the same organization and mode is rejected with `409`; the same
  reference is allowed in simulation mode.
- A shipment without a valid location appears in the list but is not plotted at a fabricated
  coordinate; location source and freshness are visible.
- Each chart traces to a named aggregation pipeline, applies organization, mode and time bounds,
  and reports its range, timezone, mode and freshness.
- Lint, tests, formatting and build pass; no secret appears in built frontend assets; CI runs
  without Atlas credentials.
- The design gaps in [`DESIGN_GAPS.md`](DESIGN_GAPS.md) are closed or explicitly deferred.
  As of 2026-12-06 every `[F]` and `[F+B]` gap is **closed**, including gap 26 (the exception
  surface, built rather than deferred), and the only Open entry is **25**, a standing
  analytics-contract guard that is not a defect.

**Phase 1 close-out (2026-12-06).** Gap 26 was implemented rather than deferred: the exception
surface now has backend `exception.acknowledge` / `exception.resolve` commands (permission-gated,
CSRF-protected, audited, with a tracking event each) and a detail-rail panel that shows the
evidence and records acknowledgement and resolution with a required reason. Evidence: backend
`npm test` 217 passed, frontend `npm test` 239 passed across 32 files, lint/format/build green in
both packages, and the browser suite 25 passed (3 new exception assertions plus the 21 existing
specs and the screenshot capture). Both Phase 1 close-out options in the prior plan are satisfied
by the first option; the Phase 1.5 deferral is withdrawn. Phase 2 may now start from a closed
Phase 1.

Deferred: real-time delivery (Phase 2), simulation scenario controls and route/hand-off
visualisation (Phase 4), routing and geocoding providers, and carrier/GPS ingestion. The
`mode` field and live-only defaults are
implemented now so that isolation does not need retrofitting. Live WebSocket updates and
simulation controls are not Phase 1 even though `PROJECT.md` §5 lists them among MVP capabilities,
because the event pipeline has to exist first.

**Fulfillment re-plan (2026-12-06).** Decision ADRs 0011–0015 move the product from a shipment
viewer to a fulfillment control tower: inventory as a ledger, orders as the aggregate with
multi-leg shipments, pooled hub capacity with FEFO spoilage, regional production on one clock,
and AI as an advisor only. Phase 2's event pipeline must therefore be built against the full
vocabulary in `EVENT_PIPELINE.md` §1a from the start. The old "Phase 3 simulation" work is now
Phase 4, and intelligence moved to Phase 6 so it can be trained on real movement history.

## Phase 2 — Event pipeline and real-time

Built to the **full event vocabulary** in `EVENT_PIPELINE.md` §1a (shipment, order,
inventory, return, replenishment, production, capacity), not shipment-only, so
fulfillment does not need a schema-version rewrite.

- Canonical event schema with `effectiveAt` (clock-aware) alongside occurrence/ingestion time.
- Carrier/operator/simulator ingestion adapters.
- Immutable event collection.
- Idempotency and ordering rules.
- Outbox relay on MongoDB with an atomic claim (ADR 0017), not BullMQ.
- Socket.IO authorization and delivery (ADR 0016).
- Cursor-based reconnect/resync.
- Redis optional and off the correctness path (ADR 0018).

Exit: duplicate, late and out-of-order events are handled correctly; relay restart recovery
is demonstrated; an authorized client receives an event without polling.

## Phase 3 — Fulfillment domain (ADRs 0011, 0012, 0014)

- Product catalogue, categories, batches (lot/serial/expiry).
- The inventory movement ledger and rebuildable stock projections.
- Orders, order lines, allocations with split support and atomic reservations.
- Pooled hub-zone capacity checks and partial-fill handling.
- Multi-leg shipments (`transfer`, `delivery`, `return`), FEFO dispatch, write-off.
- Return (RMA) flow with quarantine, inspection and disposition.
- Fulfillment analytics: fill rate, split rate, stockout, write-off, zone utilisation.

Exit: an order needing two hubs is split, reserved atomically, moved on the map, delivered,
and every stock figure reconstructs from the ledger; `available` never goes negative under concurrent load.

## Phase 4 — Supply simulation and reliability (ADR 0013)

- Production sites, seasonal factors and disruption events.
- Reorder policies and replenishment proposals.
- Straight-through request policy (ADR 0015): auto-approve, route, sample.
- Scenario controls on one accelerated clock: start, pause, resume, speed, step, stop.
- Route legs, hub hand-offs, deterministic replay.
- Failure drills, dead-letter workflow, observability, load baseline.

Exit: a region's production can be disrupted in a scenario and the network visibly re-balances,
with replay producing identical derived stock; simulation never touches live inventory.

## Phase 5 — Real integrations and security hardening

- Select one carrier/device integration based on accessible API and credentials.
- Implement signature/authentication and normalization.
- Complete security test checklist, including order/address PII and returns.
- Data retention and privacy workflows.
- Backup/restore and incident runbooks.
- Production-like deployment configuration.

Exit: one real source can safely deliver events; security and operational gaps are documented and reviewed.

## Phase 6 — Intelligence (deterministic-first, ADR 0015)

Runs only after Phase 3–4 produce real movement history.

- Establish baselines: ETA, demand, production rate, spoilage.
- Add forecasting and spoilage-risk models only where they beat the baseline.
- Add anomaly detection.
- Add the read-only, propose-only AI advisor behind a feature flag, with budget cap and kill switch.
- Add controlled natural-language analytics only if useful.

Exit: every model is measured against a baseline, can be disabled, and none can mutate fulfillment state.

## Phase 7 — Scale and high availability

Only when measured need exists:

- Multiple API/WebSocket instances.
- Redis adapter and load-balancer configuration.
- Multiple workers and queue partitioning.
- Stronger database tier and backup policies.
- Dedicated monitoring/alerting.
- RPO/RTO and disaster recovery exercises.
- Consider extracting services or adopting a higher-throughput broker.

Exit: documented load, recovery and availability objectives are tested on infrastructure that can actually support them.
