# Supply Chain Control Tower

Product, architecture and design documentation is the source of truth and lives in
[`md_docs/`](md_docs/README.md). Start there before changing code.

## Current state: Phase 1 complete (through M8)

Phase 1 is closed. Authentication and tenancy, shipment/carrier/hub models, the Leaflet +
OpenFreeMap map shell, map-driven shipment creation, the shipment detail panel with its
lifecycle timeline, carrier assignment, guarded status transitions, audit records, filtered
and viewport-bounded shipment queries, aggregation-backed charts, and the exception surface
(acknowledge/resolve with evidence and audit) all exist. A signed-out visitor sees only the
sign-in screen; the workspace opens after sign-in with an organization membership.

Charts are backed by named aggregation pipelines (`shipmentCountsByStatus`,
`shipmentThroughputByDay`) and each response reports its range, timezone, mode and freshness.

An `exception` status shipment carries an exception record that an authorized operator can
acknowledge and resolve with a recorded reason; every command is audited and appears on the
shipment timeline. Resolving an exception never changes the shipment's lifecycle status.

Real-time delivery is **not** built: there is no WebSocket in this phase, and the workspace
says so rather than implying pushed updates. Simulation _controls_ are deferred to Phase 4,
though shipments already carry a `mode` and live views exclude simulation by default.

Next is Phase 2 (event pipeline and real-time); see `md_docs/docs/ROADMAP.md`.

Operational views default to live data. Simulation shipments only appear when the operator
selects simulation, and the server can disable simulation entirely with `ALLOW_SIMULATION`
(off by default in production).

## Local development

Two independent npm packages, Node.js 22 or newer:

```bash
npm --prefix backend install
npm --prefix frontend install
```

Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`,
then run the API (default port 4000) and the frontend (port 5173):

```bash
npm --prefix backend run dev
npm --prefix frontend run dev
```

Open the frontend at <http://localhost:5173>, not `127.0.0.1:5173`: the API allowlists the
`localhost` origin for browser sign-in and CSRF checks. The Vite dev server proxies `/ready`
and `/api` to the API so the browser stays same-origin.

## Tests

```bash
npm --prefix backend test          # node:test; DB-backed tests skip without MONGODB_URI
npm --prefix frontend test         # Vitest: pure functions plus jsdom component tests
npm --prefix frontend run build
```

Database-backed backend tests need `MONGODB_URI` set and only ever write to a database whose
name ends in `_test`, which they derive from the configured URI. With no URI they are skipped
rather than failed, so a plain `npm test` runs in seconds.

Live browser click tests live in `e2e/` and drive the real API against a disposable database;
see [`e2e/README.md`](e2e/README.md). They are not part of the unit suites and are run
deliberately before a release review.

- `GET /health` — API liveness, no dependencies.
- `GET /ready` — 200 when MongoDB answers, 503 `degraded` when it does not.
- `GET /api/v1/shipments` — filters: `status`, `carrierId`, `mode`, `updatedAfter`,
  `updatedBefore` and `search` (reference substring); bounded to 50 rows.
- `GET /api/v1/map/shipments?bbox=west,south,east,north` — the same filters, limited to
  shipments whose current location falls inside the viewport; bounded to 200 rows and reports
  `truncated`.
- `POST /api/v1/shipments`, `GET /api/v1/shipments/:id` — session required; creation also
  needs the CSRF token and active organization.
- `GET /api/v1/shipments/:id/events` — the shipment's lifecycle timeline, oldest first.
- `GET /api/v1/shipments/:id/audit` — audit records; requires `audit.read` (organization
  administrators and operations managers).
- `GET /api/v1/carriers` — carriers in the active organization for assignment.
- `POST /api/v1/carriers` — creates a carrier; requires `carrier.write` (organization
  administrators and operations managers).
- `POST /api/v1/shipments/:id/status` — guarded status transition; invalid transitions and
  stale writes are rejected with `409`.
- `POST /api/v1/shipments/:id/assign-carrier` — assigns an organization carrier and records
  the change on the timeline.
- `POST /api/v1/shipments/:id/exception/acknowledge` — acknowledges the shipment's open
  exception (`exception.acknowledge`); `409` unless the record is `open`.
- `POST /api/v1/shipments/:id/exception/resolve` — resolves an open or acknowledged exception
  with a required reason (`exception.resolve`); does not change the shipment status. Each
  command writes one tracking event and one audit record.

Shipment mutations write the shipment, its timeline event and the audit record in one MongoDB
transaction, so a replica-set deployment is required. This repository uses an Atlas development
cluster, which is a replica set; Docker Compose is an equivalent local alternative (see below).

Node loads `backend/.env`, but variables already set in the shell take precedence. That is how
Render injects `PORT` in production. If a local value seems ignored, check `unset PORT` and the
other names first.

## Local MongoDB and Redis

A **replica set** is required because shipment mutations run in a multi-document
transaction. Two equivalent paths are documented; the Atlas path is the one used for the
checks in this repository, so it is listed first and needs no Docker.

### Option A — Atlas development cluster (no Docker; the verified path)

1. Create a free MongoDB Atlas cluster (Atlas clusters are replica sets) and a
   least-privilege database user.
2. Allow the IP you connect from in Atlas network access.
3. Put the connection string in `backend/.env` as `MONGODB_URI`. The password belongs
   there, never in source control or this file.

To run tests against a throwaway database, point `MONGODB_URI` at a name ending in
`_test` (for example `supply_chain_test`). The test helper appends a suffix itself, so
integration tests never touch your development data:

```powershell
# backend integration tests (needs a replica set, no Docker)
cd backend
$env:MONGODB_URI = '<your Atlas URI>'
$env:NODE_ENV = 'test'
npm test
```

The Playwright browser suite seeds and uses `supply_chain_e2e_test`; see `e2e/README.md`.

### Option B — Docker Compose

`docker-compose.yml` runs MongoDB as a single-node replica set and Redis:

```bash
docker compose up -d
```

Docker was not running on the development machine when this repository was set up, so the
compose path has not been verified there. It is an alternative, not a requirement.

**Redis is optional and not needed for Phase 2** (ADR 0017, ADR 0018). The event pipeline
uses a MongoDB outbox relay, and the in-process rate limiter needs no Redis. The compose
Redis service remains for anyone who has Docker; nothing in the app requires it, and the CI
workflow does not start it.
