# Delivery Roadmap

Do not build every capability at once. Complete each phase's exit criteria before advancing.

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
0010 (reference uniqueness).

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
  dependency vulnerability scan, secret scan, and the freshness-filter contract; the remaining
  Phase 1 gap is the deferred exception surface, see below.)

Exit (must hold before Phase 1 closes; **Phase 1 is not complete yet**):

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
- The design gaps in [`DESIGN_GAPS.md`](DESIGN_GAPS.md) are closed or explicitly deferred. As of
  2026-12-06 the only open entries are **26** (the exception surface, a Phase 1.5 proposal that
  needs backend acknowledge/resolve commands) and **25** (a standing analytics-contract guard, not
  a defect). No open `[F]` or `[F+B]` defect remains.

Deferred: real-time delivery (Phase 2), simulation scenario controls and route/hand-off
visualisation (Phase 3), routing and geocoding providers, and carrier/GPS ingestion. The
`mode` field and live-only defaults are
implemented now so that isolation does not need retrofitting. Live WebSocket updates and
simulation controls are not Phase 1 even though `PROJECT.md` §5 lists them among MVP capabilities,
because the event pipeline has to exist first.

## Phase 2 — Event pipeline and real-time

- Canonical event schema.
- Carrier/operator/simulator ingestion adapters.
- Immutable event collection.
- Idempotency and ordering rules.
- Outbox and BullMQ worker.
- Socket.IO authorization and delivery.
- Cursor-based reconnect/resync.

Exit: duplicate, late and out-of-order events are handled correctly; worker restart recovery is demonstrated.

## Phase 3 — Simulation and reliability

- Scenario creation and controls.
- Deterministic route/event generator.
- Route legs and hub hand-offs: each leg's arrival scan, acknowledgement at the receiving hub
  and confirmed next hop, drawn on the map. Until this exists the map shows only each
  shipment's last known location and status, not the onward route.
- Clear simulation/live isolation.
- Failure drills and dead-letter workflow.
- Observability and audit events.
- Load-test baseline.

Exit: repeatable simulation can exercise normal and failure cases without touching live integrations.

## Phase 4 — Real integrations and security hardening

- Select one carrier/device integration based on accessible API and credentials.
- Implement signature/authentication and normalization.
- Complete security test checklist.
- Data retention and privacy workflows.
- Backup/restore and incident runbooks.
- Production-like deployment configuration.

Exit: one real source can safely deliver events; security and operational gaps are documented and reviewed.

## Phase 5 — Intelligence

- Establish ETA baseline and dataset quality.
- Add predictive ETA behind feature flag.
- Add anomaly detection.
- Evaluate risk scoring.
- Add controlled natural-language analytics only if useful.

Exit: model is measured against baseline and can be disabled safely.

## Phase 6 — Scale and high availability

Only when measured need exists:

- Multiple API/WebSocket instances.
- Redis adapter and load-balancer configuration.
- Multiple workers and queue partitioning.
- Stronger database tier and backup policies.
- Dedicated monitoring/alerting.
- RPO/RTO and disaster recovery exercises.
- Consider extracting services or adopting a higher-throughput broker.

Exit: documented load, recovery and availability objectives are tested on infrastructure that can actually support them.
