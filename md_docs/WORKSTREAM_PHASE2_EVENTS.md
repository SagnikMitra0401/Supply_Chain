# Workstream Plan — Phase 2 (Event pipeline, built for fulfillment)

> Filename note: `WORKSTREAM_PHASE2.md` already exists for Phase 1 batch 2, so this newer
> plan uses `WORKSTREAM_PHASE2_EVENTS.md`. It is the **Phase 2** plan; the number after
> "PHASE2" is not a phase number.

Operating plan for the parallel streams that build **Phase 2** of
[`ROADMAP.md`](docs/ROADMAP.md). Read with [`AGENT_RULES.md`](AGENT_RULES.md); if they
conflict, `AGENT_RULES.md` wins. Decisions come from **ADR 0011–0015**; where this plan
and an ADR disagree, the ADR wins and this plan is corrected.

Phase 1 is **closed** (gap 26 was built, not deferred). Phase 2 may proceed because the
event pipeline does not depend on the exception surface. `WORKSTREAM.md` and `WORKSTREAM_PHASE2.md` are historical.
This plan covers only the event pipeline and the minimum scaffolding the fulfillment phase
behind it will need.

## 0. Why this phase exists, and the one rule that matters

Fulfillment (Phase 3) is: orders → allocation across hubs → reservations → transfers and
deliveries → FEFO dispatch → returns. Every one of those steps is **an event**, and every
stock change is **an append-only movement** (ADR 0011). If Phase 2 is built around
`shipment.status_changed` only, fulfillment cannot be added later without a schema rewrite.

**Therefore the pipeline is built once, against the full vocabulary in
[`EVENT_PIPELINE.md`](docs/EVENT_PIPELINE.md) §1a**, including order, inventory, return,
replenishment, production and capacity events — even though only the shipment events have a
producer at the end of this phase. Unknown event types must be _rejected by validation_, not
silently accepted.

## 1. Verified starting point (checked 2026-12-06, not assumed)

| Fact                 | State                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend dependencies | `argon2, cors, express, mongodb` — **no Redis, no BullMQ, no Socket.IO**                                                                                      |
| Worker entry point   | **Does not exist** (`backend/src/` has `api.js` only)                                                                                                         |
| `outbox` collection  | **Not created or indexed** (`db/indexes.js` has no outbox index)                                                                                              |
| Event writing        | Synchronous inside a transaction: `store/shipments.js` → `appendEvent()` writes `trackingEvents` with `schemaVersion: 1`, real `receivedAt`, no outbox record |
| Realtime             | **None.** Frontend polls every 15 s (`App.jsx:53 POLL_INTERVAL_MS`) and the header says "poll 15s"                                                            |
| Redis config         | **No `REDIS_URL` anywhere**; `config/env.js` has no Redis settings                                                                                            |
| CI                   | MongoDB service only; **no Redis service**                                                                                                                    |
| Deployment           | No `render.yaml` / `vercel.json`; worker deployment is undocumented                                                                                           |

So Phase 2 is a genuine build, not a wiring job. The plan below is ordered so that each
batch is independently mergeable and leaves the system working.

## 2. Decisions still open (need the owner before B1 starts)

These are not blocking the first batch, but they block later ones and must be recorded as
ADRs before the code that depends on them:

1. **Transport: Socket.IO vs SSE** — decide and record as **a new ADR, the next free
   number (currently 0016)**. The documented choice is
   Socket.IO; SSE is one-way and simpler. Whichever is chosen, the client must keep
   polling as a fallback.
2. **Redis provisioning** — Docker is unavailable on the dev machine. Choose one: local
   `redis-server` binary, a free managed tier, or install Docker. Record in
   `DEPLOYMENT.md`. No paid service without approval (`AGENT_RULES.md` §9).
3. **Operator writes: sync or async?** — today they are synchronous and transactional.
   Phase 2 must decide whether operator mutations become outbox-driven or stay synchronous
   _and also_ enqueue a notification. ADR 0003 constrains the answer but not the migration
   path. Record as **the following ADR (currently 0017)**.
4. **Outbox relay host** — same process as the API (simplest, no extra service) or a
   separate worker entry. This determines whether a `backend/src/worker.js` is needed now
   or later.

## 3. Streams and file ownership

| Stream                | Owns (may edit)                                                                                                     | Must not edit                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Backend A**         | `backend/src/{events,store,db,http}/**`, `backend/test/**`, `backend/src/config/**`                                 | `frontend/**`, `md_docs/docs/DESIGN_*.md`, `PROJECT.md`, `ROADMAP.md` |
| **Backend B (infra)** | `docker-compose.yml`, `.github/workflows/**`, `backend/src/worker.js` (new), `md_docs/docs/{DEPLOYMENT,TESTING}.md` | anything under `backend/src/events/**` (owned by Backend A)           |
| **Frontend**          | `frontend/**`                                                                                                       | `backend/**`, `md_docs/**` except `MAP_UX.md`                         |
| **Integrator**        | `README.md`, `md_docs/**` index + roadmap + ADRs, all `git`                                                         | —                                                                     |

Backend A and Backend B touch disjoint files. They may run in parallel **only** after the
event envelope shape (Batch A1) is agreed, because B depends on it for the worker.

New ADRs use the next free number from the `docs/adr/` directory (currently after 0015);
ask the integrator first, because two streams may propose one at the same time.

## 4. Batches

```
Backend A  A1 ──► A2 ──► A3 ──► A4
Backend B  B1 ──► B2 ──► B3
Frontend   C1 ──► C2                (C1 can start once A3 defines the delivery contract)
```

### Backend A1 — event envelope and validation (no behaviour change)

1. Add `backend/src/events/envelope.js`: a schema validator for the canonical envelope
   (`eventId`, `idempotencyKey`, `organizationId`, `shipmentId`/`orderId`, `eventType`,
   `sourceType`, `mode`, `occurredAt`, `effectiveAt`, `receivedAt`, `sequence`, `location`,
   `payload`, `schemaVersion`). `effectiveAt` is required (ADR 0013).
2. Add `backend/src/events/types.js`: the full vocabulary from `EVENT_PIPELINE.md` §1a as a
   frozen allowlist, namespaced. Unknown types are a validation error.
3. Refactor `appendEvent()` in `store/shipments.js` to build its document via the envelope
   validator instead of an inline literal, **keeping the current synchronous behaviour** and
   all existing fields. Existing tests must pass unchanged.
4. Tests: envelope accepts a valid shipment event, rejects an unknown `eventType`, rejects a
   missing `effectiveAt`, rejects a bad coordinate order, and is idempotent on a repeated
   `eventId` at the validator level.

**Exit:** `npm test` unchanged in count and all green; one new test file for the envelope.

### Backend A2 — idempotency and ordering (still synchronous)

1. Enforce the existing unique index on `{ organizationId, eventId }` and
   `{ organizationId, shipmentId, sequence }`; a duplicate insert resolves to the original
   event rather than throwing to the client.
2. Implement documented stale-event precedence: a late event does not regress a newer state
   (`EVENT_PIPELINE.md` §5). Unit-test the rule with a delivered→in-transit regression case.
3. Tests: duplicate submission is idempotent; out-of-order delivery does not regress status;
   paths still hit the same HTTP responses as today.

**Exit:** idempotency and ordering proven by tests against a replica set.

### Backend A3 — outbox and delivery contract

1. Add the `outbox` collection and its indexes
   (`{ eventId, topic }` unique; `{ status, nextAttemptAt, createdAt }`) in `db/indexes.js`.
2. In the same transaction that writes the event, write an outbox record. This is the
   change ADR 0003/A1 anticipated: **persist history before publishing.**
3. Define the **delivery contract** the frontend will consume: the event payload shape sent
   to clients, the `cursor` (sequence) semantics, and the resync request
   (`EVENT_PIPELINE.md`, `API_REALTIME.md` §3–4). Write it into `API_REALTIME.md`.
4. Do **not** implement transport yet (that is B3 + C). This batch only guarantees durable
   records exist to deliver.

**Exit:** an operator mutation writes event + outbox atomically; a crash between them is
impossible; a test asserts both records appear or neither does.

### Backend A4 — fulfillment scaffolding (types only, no UI)

Deliberately minimal, to de-risk Phase 3 without building it early:

1. Add the envelope variants for `order.*`, `inventory.*`, `return.*`, `replenishment.*`,
   `production.*`, `capacity.*` as validated types — **producers are not implemented**.
2. Add the `inventoryMovements` index set from `DATA_MODEL.md` (collection may stay empty).
3. Test: each new event type validates; an inventory movement event names a `movementId`.

**Exit:** the vocabulary is executable, so Phase 3 adds producers and consumers, not schema.

### Backend B1 — CI Redis and environment

1. Add a Redis service to `.github/workflows/ci.yml` (or proven equivalent) so queue tests
   can run with no paid service.
2. Add `REDIS_URL` to `config/env.js` with validation and a documented default, plus a
   `.env.example` line.
3. Tests: env rejects a malformed `REDIS_URL`; CI job starts Redis and a smoke test pings it.

**Exit:** CI runs Redis-dependent tests without Atlas credentials or paid services.

### Backend B2 — worker entry and relay

1. Create `backend/src/worker.js` (separate entry, per ADR 0001) that claims outbox records
   atomically, enqueues deterministic jobs, retries with backoff, and marks published.
2. Dead-letter after the configured attempts; store a safe error code only.
3. Tests: relay is safe to run twice; a crashed claim is recoverable; a permanent failure
   lands in dead-letter, not an infinite retry.

**Exit:** worker restart recovery is demonstrated (matches Phase 2 exit in `ROADMAP.md`).

### Backend B3 — transport

Depends on the transport ADR. Mount the chosen transport (Socket.IO or SSE), authorize every
subscription per organization and object, enforce Origin, rate and message-size limits, and
support cursor-based resync. Document in `API_REALTIME.md`.

**Exit:** an authorized client receives a shipment event without polling; an unauthorized
client cannot subscribe.

### Frontend C1 — consume delivery, keep the fallback

1. Read the delivery contract from A3. Add the client (Socket.IO client or `EventSource`)
   behind a flag, defaulting **off** until B3 lands.
2. On connect, request events after the last acknowledged cursor; dedupe by `eventId`.
3. Keep the 15 s poll as a fallback and keep the header honest: it must say "live" only when
   the stream is actually connected (`FR-RT-06`, anti-slop rule 12).
4. Component tests: connected shows live; disconnected falls back to poll text; a missed
   gap triggers a resync.

### Frontend C2 — fulfillment surfaces (read-only)

1. Add stock and zone-capacity panels that read the planned routes (mocked until Phase 3),
   so the UI shape is agreed before the data exists.
2. Do not build allocation or order screens yet; those wait for Phase 3.

## 5. Definition of done per batch

- `npm run lint`, `npm test`, `npm run format:check` pass in every touched package; frontend
  also `npm run build`.
- New behaviour has a test that fails without the change.
- No dependency added without a stated reason; no framework/database without an ADR.
- Contracts updated where they moved (`API_REALTIME.md`, `EVENT_PIPELINE.md`,
  `DATA_MODEL.md`, `DEPLOYMENT.md`).
- The report states what was **not** done and why.

## 6. Review gate

The integrator runs both unit suites, then the Playwright suite against a disposable Atlas
`_test` database (no Docker), including new assertions that:

- a mutation produces exactly one event and one outbox record;
- a duplicate submission does not duplicate state;
- the workspace shows an honest live/poll state and never fakes a stream.

## 7. Explicitly NOT in Phase 2

- Any fulfillment producer or UI: orders, allocation, reservations, transfers, returns.
  Those are Phase 3 and depend on this pipeline existing first.
- ML or LLM anything (Phase 6, ADR 0015).
- Redis as a source of truth (it never is).
- Route/geocoding providers and carrier integrations (Phase 5).
