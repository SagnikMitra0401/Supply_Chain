# Architecture

## 1. Architectural style

Use a **modular monolith** for the first release:
- One Node.js codebase.
- Express API entry point.
- Socket.IO real-time gateway.
- Separately runnable worker entry point.
- Shared domain modules and contracts.
- MongoDB as system of record.
- Redis/BullMQ for asynchronous work and coordination.

This keeps deployment and debugging approachable while preserving clear module boundaries. Extract services only when independent scaling, security isolation or team ownership justifies it.

### 1a. Infrastructure decisions (Phase 2 — settled)

Phase 2 infrastructure is decided and recorded:

1. **Transport** — **Socket.IO** (ADR 0016). One gateway inside the Express process, the
   cookie session reused, the Redis adapter optional and off by default.
2. **Redis provisioning** — **optional** (ADR 0018). No Docker and no reachable TCP 6379 on
   the development machine; the usable provider is REST-only. Redis is never on the
   correctness path.
3. **Operator write path** — events are still written **synchronously and transactionally**,
   and the same transaction writes an **outbox** row. Delivery is asynchronous (ADR 0017).
4. **Outbox relay host** — runs **inside the API process** on an interval, written so it can
   be started as its own entry point later (ADR 0017).

The planning intent was BullMQ on Redis. That is **not** what is built: 6379 is blocked on
the development network and Upstash REST cannot do blocking pops, so the queue is a MongoDB
outbox with an atomic claim. See ADRs 0016–0018 for the reasoning and the rejected
alternatives. `backend/src/worker.js` does not exist; the relay module does.

Current verified state: MongoDB Atlas (replica set, transactions verified), Socket.IO
installed, outbox relay implemented, Redis absent by design.

## 2. Logical components

### Frontend
React + Vite application deployed on Vercel.
- Map workspace and map interaction state.
- Shipment/exception panels and timelines.
- Charts and filters.
- Authentication/session handling.
- Socket.IO client and reconnect/cursor recovery.
- No database credentials or privileged provider secrets.

### API and real-time backend
Node.js + Express + Socket.IO on Render.
- Authentication and authorization.
- Request validation.
- Shipment commands and query endpoints.
- Carrier and hub management.
- Map/geospatial query endpoints.
- WebSocket authentication, subscriptions and event delivery.
- Health/readiness endpoints.
- Outbox relay or coordination with worker.

### Worker
Delivery processing runs as an **outbox relay on MongoDB** (ADR 0017), started inside the
API process. The relay module is written so it can later run as a separate entry point.
- Event normalization and domain processing.
- Outbox dispatch (atomic claim, retry, dead-letter).
- Analytics materialization.
- Integration polling/webhook follow-up.
- Simulation event generation (simulation namespace only).

For a free-tier demonstration where a separate Render background worker is unavailable or uneconomic, run a worker process in a clearly separated process mode on an eligible service or use a local worker. Do not pretend a sleeping single web service is continuously processing jobs. Verify current Render plan support before deployment.

### Persistence
- MongoDB Atlas: organizations, users, shipments, tracking events, outbox, carriers, hubs, audit records, scenario metadata and aggregate snapshots.
- **Fulfillment (Phase 3+): product catalogue, stock batches, the inventory movement ledger, orders, allocations, network zones and hub hierarchy, transport services, the derived order journey, returns, production sites, seasonal factors and reorder policies (`DATA_MODEL.md`).**
- Redis: BullMQ queue state, short-lived cache, rate-limit counters and Socket.IO adapter if/when multiple backend instances are deployed.
- Redis is not the authoritative event store.
- Do not add PostgreSQL in the MVP. Revisit only for a concrete relational workload.

### External providers
- Carrier API adapter(s).
- GPS/telematics adapter(s).
- Geocoding adapter.
- Routing/directions adapter.
- Map tile provider.
All provider-specific code is isolated behind interfaces so providers can be replaced.

## 3. Main data flow

1. A carrier webhook, GPS connector, operator command or simulator submits an observation.
2. API authenticates source, validates payload, resolves organization and normalizes the event envelope.
3. In one MongoDB transaction, persist the immutable tracking event and an outbox record.
4. The in-process outbox relay claims pending records with an atomic conditional update.
5. The relay publishes the event to authorized Socket.IO rooms and marks the record published.
6. The relay records the processing outcome; failures back off and eventually dead-letter.
7. An authorized real-time publisher emits a minimal update to relevant Socket.IO rooms.
8. Client updates marker, route, timeline and affected chart state or invalidates the relevant query.
9. On reconnect, client requests events after its last acknowledged event cursor.

If MongoDB transaction support is unavailable in a chosen environment, do not silently fall back to a non-atomic dual write. Use a documented alternative and add reconciliation tests.

## 3a. Fulfillment flow (Phase 3+)

1. A customer order is placed with a destination and one or more product lines.
2. The allocation step ranks candidate hubs by distance, available stock, pooled storage-area capacity and batch freshness, and records the reason for each choice (`allocation.score`, `allocation.reason`).
3. When no single hub can serve a line, the order splits across hubs; each split becomes an allocation with its own reservation.
4. Reservations are committed atomically against the ledger; a movement that would oversell is rejected.
5. Each transfer (hub → hub) and delivery (hub → consumer) is a shipment leg; legs publish through the same event pipeline and appear on the map.
6. Dispatch chooses batches by FEFO for perishable products, stamps the order's service
   level and pinned transport service on each leg, and sets the promised time (ADR 0021).
7. Stock is never a counter: on-hand, reserved and available are folded from `inventoryMovements`, and a reconciliation job can rebuild them (ADR 0011).
8. Returns enter quarantine and only re-enter available stock after inspection and disposition (ADR 0014).
9. Geographic zones own the hub hierarchy (ADR 0020): one major per zone, minors inside
   their coverage, satellites reporting to one major. Allocation refuses a minor/satellite
   outside its coverage; only a major serves cross-zone demand. The physical hub-to-hub
   legs for that demand are planned at dispatch (`orderLegPlans`) and executed with
   `transfer_out`/`transfer_in` behind an idempotent receive gate (workstream N5).
10. Order progress is a read model over allocations and legs (ADR 0022): the API derives
    stages (`placed → allocated → dispatched → in_transit → at_hub → delivered`) and the
    UI shows them; no stage counter exists to drift from the records.

## 4. Consistency model

- Tracking event history is append-only in normal operation.
- Shipment document is a materialized current-state snapshot.
- Event occurrence time and ingestion time are distinct.
- Out-of-order events remain in history; domain rules decide whether they alter current state.
- Duplicate event IDs are idempotently ignored or return the original result.
- Snapshot can be rebuilt from accepted event history using a replay/rebuild tool.
- Client delivery is eventually consistent; client must tolerate duplicate updates and recover gaps by cursor.

## 5. Deployment topology

- Vercel: React static/frontend deployment.
- Render: Node API + Socket.IO service (runs the in-process outbox relay).
- MongoDB Atlas: primary database.
- Redis provider: optional, REST-only; never on the correctness path (ADR 0018).
- Local development: frontend, API (with the relay), MongoDB Atlas development database or local MongoDB. No Redis required.

Do not store uploads or persistent state on Render's ephemeral local filesystem.

## 6. Scaling path

MVP:
- One API instance.
- One worker process.
- One MongoDB cluster.
- One Redis instance.
- One frontend deployment.

Growth:
- Multiple API/WebSocket instances.
- Redis Socket.IO adapter and appropriate load-balancer/session-affinity configuration for selected transport.
- Multiple workers with queue concurrency limits.
- MongoDB indexes and workload profiling.
- Separate analytics read model if needed.
- Provider-specific ingestion isolation.
- Dedicated observability and alerting.

High availability:
- Paid multi-instance hosting and managed HA services.
- Tested backups and restore procedures.
- Defined RPO/RTO.
- Multi-zone/region strategy where required.
- Load and failover tests.
- Incident response ownership.

## 7. Failure boundaries

| Failure | Expected behaviour |
|---|---|
| Browser disconnect | Reconnect; fetch missed events by cursor |
| API restart | Reconnect clients; durable events remain in MongoDB |
| Worker crash | Pending jobs/outbox records remain retryable |
| Redis unavailable | Do not acknowledge durable event as fully processed; apply backpressure/retry from outbox |
| MongoDB unavailable | Reject or defer durable writes; never claim event accepted |
| Carrier API unavailable | Retry with backoff; mark integration degraded |
| Map provider unavailable | Preserve operational list/timeline; show map degraded state |
| Analytics worker unavailable | Core shipment ingestion continues; analytics show stale timestamp |
| Duplicate webhook | Idempotency prevents duplicate logical processing |

## 8. Architecture quality attributes

Prioritize:
1. Correctness and auditability of event history.
2. Tenant isolation and security.
3. Recoverability after transient failures.
4. Clear map-first operator experience.
5. Observability.
6. Simplicity and maintainability.
7. Performance based on measured workloads.
