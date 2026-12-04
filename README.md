# Supply Chain Control Tower

Product, architecture and design documentation is the source of truth and lives in
[`md_docs/`](md_docs/README.md). Start there before changing code.

## Current state: Phase 1 through M6

Authentication and tenancy, shipment/carrier/hub models, the Leaflet + OpenFreeMap map shell,
map-driven shipment creation, the shipment detail panel with its lifecycle timeline, carrier
assignment, guarded status transitions and audit records, and filtered and viewport-bounded
shipment queries exist. A signed-out visitor sees only the sign-in screen; the workspace opens
after sign-in with an organization membership. Charts, real-time updates and simulation
controls are not built yet.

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

Shipment mutations write the shipment, its timeline event and the audit record in one MongoDB
transaction, so a replica-set deployment is required (Atlas, or the local `docker compose`
setup).

Node loads `backend/.env`, but variables already set in the shell take precedence. That is how
Render injects `PORT` in production. If a local value seems ignored, check `unset PORT` and the
other names first.

## Local MongoDB and Redis

`docker-compose.yml` runs MongoDB as a single-node replica set (required for multi-document
transactions) and Redis:

```bash
docker compose up -d
```

Docker is installed on the development machine, but its daemon was not running during the
Phase 0 setup, so this path has not been started or verified there yet.

### Fallback when Docker is unavailable

Transactions matter to the event/outbox design from Phase 2, not to Phase 0. Never silently
replace the transactional outbox with a database-write-then-publish dual write. In order of
preference:

1. Start Docker Desktop and use `docker compose up -d` (single-node replica set).
2. Point `MONGODB_URI` at a MongoDB Atlas development cluster (Atlas clusters are replica sets)
   with a least-privilege database user. Atlas network access must allow the IP you connect
   from, and the password belongs in `backend/.env`, never in source control or this file.
3. Run a standalone local `mongod` for UI/API work only. Multi-document transactions are
   unavailable there, so outbox work stays out of scope until a replica-set deployment is used,
   and the alternative must be documented and reconciliation-tested before Phase 2 is done.

Redis is not used until Phase 2; it is provisioned in the compose file for setup only.
