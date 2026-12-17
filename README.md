# Supply Chain Control Tower

A map-first, multi-tenant supply chain & fulfillment control tower built with **React + Vite**, **Express + Socket.IO**, and **MongoDB** (replica set).

Product, architecture, and design documentation lives in [`md_docs/`](md_docs/README.md) (including ADRs `0001`–`0022` and [`DEPLOYMENT.md`](md_docs/docs/DEPLOYMENT.md)).

---

## Implemented Capabilities

- **Identity, Tenancy & Security** (`backend/src/auth/`)
  - Cookie-based sessions (`sc_session`) with `SameSite=Lax` and double-submit CSRF protection (`sc_csrf`).
  - Argon2id password hashing (12-character minimum policy), role-based permissions (`org_admin`, `ops_manager`, `dispatcher`, etc.), organization switching, general & login rate limiters, security headers, and audit logging.
- **Map-First Workspace & Shipments** (`frontend/src/map/`, `backend/src/http/routes/shipments.js`, `map.js`)
  - Leaflet + MapLibre GL canvas using OpenFreeMap tiles by default (`VITE_MAP_PROVIDER=openfreemap`).
  - Map-driven shipment creation, screen-space clustering, viewport-bounded queries (`/api/v1/map/shipments`), filtering & search, carrier assignment, guarded status transitions, lifecycle timeline, and exception handling (`acknowledge` / `resolve` with required reason and audit trail).
- **Fulfillment, Inventory & Network** (`frontend/src/fulfillment/`, `frontend/src/network/`, `frontend/src/storageAreas/`)
  - **Products & Categories** (`/api/v1/products`, `/api/v1/product-categories`)
  - **Inventory Ledger** (`/api/v1/inventory`) with batch/FEFO tracking and pooled capacity
  - **Orders** (`/api/v1/orders`) with multi-leg shipment planning and transfers
  - **Network, Hubs, Storage Areas & Transport Services** (`/api/v1/network`, `/api/v1/network-zones`, `/api/v1/hubs`, `/api/v1/storage-areas`, `/api/v1/transport-services`)
- **Real-Time Event Pipeline** (`backend/src/outbox/`, `backend/src/realtime/`)
  - In-process MongoDB outbox relay (`OUTBOX_ENABLED=true`) publishing domain events to authenticated Socket.IO rooms (`/events` namespace) with cursor-based resync.
  - Frontend real-time updates are controlled by `VITE_REALTIME` (`0` by default for 15s polling; `1` to enable Socket.IO).
- **Aggregation-Backed Analytics** (`backend/src/analytics/`, `frontend/src/analytics/`)
  - Named pipelines under `/api/v1/analytics` (status counts, daily throughput, network analytics) reporting range, timezone, mode, and freshness metadata.
- **Live vs. Simulation Isolation**
  - Shipments and operational views carry a `mode` (`live` / `simulation`) and default to live data. Simulation writes are controlled by `ALLOW_SIMULATION` (defaults to `true` in development/test and `false` in production).

---

## Repository Structure

```text
.
├── backend/                  # Express 5 API, domain logic, MongoDB stores, outbox relay, Socket.IO
│   ├── scripts/              # seed-dev.js, seed-demo-network.js, migrate-storage-areas.js, scan-secrets.js, CI/test helpers
│   ├── src/
│   │   ├── analytics/        # MongoDB aggregation pipelines
│   │   ├── auth/             # Sessions, CSRF, Argon2id, RBAC, rate limiting
│   │   ├── config/           # Environment loader & validation (env.js)
│   │   ├── db/               # Mongo client, indexes, transactions, migrations
│   │   ├── domain/           # Core business rules (shipments, orders, inventory, network, geo)
│   │   ├── events/           # Domain event envelopes, ordering, outbox store
│   │   ├── http/             # Express app, middleware, resources, and v1 routes
│   │   ├── outbox/           # In-process MongoDB outbox relay
│   │   ├── realtime/         # Socket.IO gateway, rooms, publisher, cursor resync
│   │   └── store/            # MongoDB persistence layer
│   └── test/                 # node:test unit & integration suites
├── frontend/                 # React 19 + Vite 8 SPA
│   ├── src/
│   │   ├── analytics/        # AnalyticsPanel & query helpers
│   │   ├── api/              # Same-origin fetch client & rate-limit handling
│   │   ├── fulfillment/      # OrdersView & InventoryView
│   │   ├── map/              # MapView, ShipmentList, ShipmentDetail, ShipmentCreate, FilterBar, ExceptionPanel
│   │   ├── network/          # NetworkView
│   │   ├── realtime/         # Socket.IO client & state merge helpers
│   │   ├── session/          # LoginScreen, allowedModes, organizationSwitch
│   │   ├── shell/            # Header & workspace shell
│   │   └── storageAreas/     # StorageAreaManager
│   ├── test/                 # Vitest unit, jsdom component, and design-token tests
│   ├── vercel.json           # Same-origin rewrites (/api/*, /ready) to Render backend + SPA fallback
│   └── vite.config.js        # Dev proxy (/api, /ready -> 127.0.0.1:4000) & Vitest config
├── e2e/                      # Playwright end-to-end browser tests
├── md_docs/                  # Architecture, ADRs (0001–0022), roadmap, and deployment docs
├── .github/workflows/ci.yml  # CI: lint, tests, format check, npm audit, secret scan, frontend build
└── docker-compose.yml        # Optional local MongoDB 7 (rs0 replica set) & Redis 7
```

---

## API Overview

| Prefix / Endpoint | Purpose |
| --- | --- |
| `GET /health` | Process liveness (no DB dependency) |
| `GET /ready` | Readiness check (`200` when MongoDB responds, `503` otherwise) |
| `/api/v1/auth` | Sign-in, sign-out, session inspection, organization switching |
| `/api/v1/shipments` | CRUD, filtering, carrier assignment, status transitions, timeline, audit, exceptions |
| `/api/v1/map` | Viewport-bounded map queries (`bbox`) |
| `/api/v1/carriers` | Organization carrier directory |
| `/api/v1/hubs` | Fulfillment/logistics hubs |
| `/api/v1/storage-areas` | Hub storage areas (`/api/v1/zones` kept as deprecated alias) |
| `/api/v1/products`, `/api/v1/product-categories` | Product catalog & categories |
| `/api/v1/inventory` | Inventory ledger, batches, stock movements |
| `/api/v1/orders` | Multi-leg orders & transfers |
| `/api/v1/network`, `/api/v1/network-zones` | Network topology & organization-owned zones |
| `/api/v1/transport-services` | Transport service definitions |
| `/api/v1/analytics` | Overview, throughput, and network aggregation pipelines |

---

## Local Development

**Prerequisites:** Node.js **22+** (CI runs Node 24) and a **MongoDB replica set** (required for multi-document transactions).

1. **Install dependencies:**
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```

2. **Configure environment files:**
   Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`.

3. **Provide MongoDB (pick one):**
   - **Option A — MongoDB Atlas:** Create a free M0 cluster (all Atlas clusters are replica sets) and set `MONGODB_URI` in `backend/.env`.
   - **Option B — Docker Compose:** Run a local single-node replica set (`rs0`) and optional Redis:
     ```bash
     docker compose up -d
     ```
     *(Redis is optional and not required by the application.)*

4. **Seed the initial admin user & organization:**
   Set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (12+ chars), and `SEED_ORGANIZATION_NAME` in `backend/.env` (or shell env), then run:
   ```bash
   npm --prefix backend run seed
   ```

   **Optional demo network.** To get two zones, five hubs, real hub stock, a customer
   account and an operator plus a portal login, set `SEED_OPERATOR_PASSWORD` and
   `SEED_CUSTOMER_PASSWORD` (12+ chars, plus optional `SEED_OPERATOR_EMAIL`,
   `SEED_CUSTOMER_EMAIL`, `SEED_ORGANIZATION_NAME`) and run:
   ```bash
   npm --prefix backend run seed:demo
   ```
   The script is idempotent. It stocks `DEMO-VALVE-1` only in Coimbatore Minor (Tamil
   Nadu) and saves two delivery sites for the buyer: Durgapur site (default, West Bengal)
   and Chennai site (Tamil Nadu). One Durgapur order walks Coimbatore → Chennai → Kolkata
   → Durgapur → customer; the portal picker can show a different plan for Chennai. No
   password is written to a file.

5. **Start the API and frontend:**
   ```bash
   npm --prefix backend run dev     # http://127.0.0.1:4000
   npm --prefix frontend run dev    # http://localhost:5173
   ```
   Open **<http://localhost:5173>** (not `127.0.0.1:5173`) so the origin matches `CLIENT_ORIGIN` for cookies and CSRF checks. Vite proxies `/api` and `/ready` to the backend.

---

## Tests, Linting & Builds

### Backend (`backend/`)
Database-backed tests require `MONGODB_URI` pointing to a replica set and only write to databases whose name ends in `_test` (without `MONGODB_URI`, DB-backed tests are skipped):
```bash
npm --prefix backend test
npm --prefix backend run lint
npm --prefix backend run format:check
node backend/scripts/scan-secrets.js .
```

### Frontend (`frontend/`)
```bash
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix frontend run lint
npm --prefix frontend run format:check
```

### End-to-End (`e2e/`)
Playwright browser tests drive the real frontend against the real API and a disposable `*_test` database. See [`e2e/README.md`](e2e/README.md) for setup and execution steps.

---

## Deployment (MongoDB Atlas + Render + Vercel)

1. **MongoDB Atlas:** Provision a cluster, create a least-privilege DB user, and configure Network Access (`0.0.0.0/0` or Render outbound IPs).
2. **Render (Backend Web Service):**
   - **Root Directory:** `backend` | **Build:** `npm install` | **Start:** `npm start` | **Health Check:** `/ready`
   - **Env Vars:** `NODE_ENV=production`, `MONGODB_URI`, `CLIENT_ORIGIN` (bare Vercel origin, no trailing `/`), `LOG_LEVEL=info`, `ALLOW_SIMULATION=false`, `OUTBOX_ENABLED=true`.
   - Run `npm run seed` once against the production `MONGODB_URI` to create the initial admin user.
3. **Vercel (Frontend):**
   - **Root Directory:** `frontend` | **Framework:** `Vite` | **Build:** `npm run build` | **Output:** `dist`
   - **Env Vars:** `VITE_MAP_PROVIDER=openfreemap`, `VITE_REALTIME=0` (leave `VITE_API_BASE_URL` unset so [`frontend/vercel.json`](frontend/vercel.json) proxies `/api/*` and `/ready` same-origin to Render for `SameSite=Lax` cookies).

See [`md_docs/docs/DEPLOYMENT.md`](md_docs/docs/DEPLOYMENT.md) for the full operational checklist.
