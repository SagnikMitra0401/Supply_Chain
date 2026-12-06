# Workstream Plan — Phase 2 build (event pipeline and real-time)

Supersedes the transport/queue decisions in `WORKSTREAM_PHASE2_EVENTS.md` §2 and its
backend-batch split. Read with `AGENT_RULES.md`; if they conflict, `AGENT_RULES.md` wins.
Decisions now locked by **ADR 0016** (Socket.IO), **ADR 0017** (outbox relay on MongoDB),
**ADR 0018** (Redis optional, REST-only).

Phase 1 is closed. This plan builds Phase 2 only. Fulfillment producers and UI are Phase 3.

## 1. What changes from the old plan

| Old plan | Now | Why |
|---|---|---|
| BullMQ on Redis for the queue | MongoDB `outbox` relay with atomic claim | 6379 is blocked on the dev network; Upstash REST has no blocking pops (ADR 0017) |
| Redis required | Redis optional, never on the correctness path | ADR 0018 |
| Separate `worker.js` entry required | Relay module that runs in-process, runnable as its own entry later | Free-tier worker hosting is unverified; the module shape allows both (ADR 0017) |
| Transport undecided | Socket.IO, Redis adapter optional | ADR 0016 |
| `effectiveAt`, full vocabulary | Unchanged — still required | ADR 0013, `EVENT_PIPELINE.md` §1a |

## 2. Frozen contracts (all lanes build against these; do not change unilaterally)

### 2.1 Event envelope (backend owns; clients read)

```json
{
  "eventId": "uuid",
  "idempotencyKey": "org:source:sourceEventId",
  "organizationId": "ObjectId",
  "shipmentId": "ObjectId|null",
  "orderId": "ObjectId|null",
  "eventType": "shipment.created",
  "sourceType": "operator|carrier|gps|simulation|system",
  "sourceId": "string|null",
  "mode": "live|simulation",
  "occurredAt": "ISO", "effectiveAt": "ISO", "receivedAt": "ISO",
  "sequence": 1,
  "location": "GeoJSON Point|null",
  "locationType": "gps|carrier_scan|operator_reported|estimated|simulated|unknown",
  "actorType": "user|system",
  "actorId": "string|null",
  "payload": {},
  "schemaVersion": 1
}
```

`effectiveAt` is required (clock-aware, ADR 0013). Unknown `eventType` is rejected by
validation. Existing Phase 1 fields keep their meaning; Phase 1 documents gain
`idempotencyKey`, `effectiveAt`, `schemaVersion` (already 1), `payload`.

### 2.2 Outbox record (backend owns)

```json
{
  "_id": "ObjectId",
  "organizationId": "ObjectId",
  "eventId": "uuid",
  "topic": "trackingEvent",
  "status": "pending|claimed|published|deadLetter",
  "attempts": 0,
  "nextAttemptAt": "ISO",
  "claimedBy": "relay-id|null",
  "claimedAt": "ISO|null",
  "publishedAt": "ISO|null",
  "lastErrorCode": "string|null",
  "createdAt": "ISO"
}
```

Unique `{ organizationId: 1, eventId: 1, topic: 1 }`.
Claim query: `{ status: 'pending', nextAttemptAt: { $lte: now } }` → set `claimed`.
Lease reclaim: `status: 'claimed'` and `claimedAt < now - leaseMs` → back to `pending`.
Max attempts default 8, backoff `min(2^attempts * 500ms, 60s)` with jitter.

### 2.3 Server→client socket contract (realtime owns; frontend consumes)

Namespace `/events`. Handshake reuses the session cookie; an unauthenticated socket is
disconnected with `error: AUTH_REQUIRED`.

Client→server:
- `subscribe { scope: 'organization' | 'shipment', shipmentId? }` →
  ack `{ ok: true, room, cursor }` or `{ ok: false, code: 'PERMISSION_DENIED'|'INVALID_SCOPE' }`
- `resume { cursor }` → server emits missed events after `cursor`, or
  `resync-required { reason }` when the cursor is too old.

Server→client:
- `tracking-event { cursor, event }` where `event` is the public tracking-event resource
  (the same fields as `GET /shipments/:id/events`) **plus** these two fields the socket
  contract adds, because a client subscribed to the organization room must be able to
  attribute an event to a row without a second round trip:
  - `event.shipmentId` — string id, the shipment the event belongs to (always present for a
    tracking event); the timeline endpoint already scopes by shipment so its resource omits
    it, but the socket payload must include it.
  - `cursor` — the shipment's `sequence` for that event.

  Everything else is the existing resource: `id`, `eventType`, `occurredAt`, `receivedAt`,
  `sourceType`, `location`, `sequence`, `fromStatus`, `toStatus`, `note`, `actorType`.
- `resync-required { reason }`.
- `error { code, message }`.

Cursor semantics (settled):
- `cursor` is a **per-shipment** `sequence`. It is meaningful only for `scope: 'shipment'`.
- For `scope: 'organization'` the server does **not** guarantee a global ordering, so the
  ack's `cursor` is the highest `receivedAt` millisecond boundary seen at subscribe time and
  `resume` replays events with `receivedAt` greater than that value. A client must treat an
  organization-scope resume as best-effort replay and still dedupe by `eventId`.
- `resume` follows `subscribe`: the client subscribes, receives the ack, then sends
  `resume { cursor }`. The server replays after the ack so no gap opens between them.

Rooms: `org:{organizationId}` and `shipment:{shipmentId}`. The server derives the room; a
client-supplied room string is never trusted (`FR-RT-02`).

Publish trigger: the outbox relay, after marking a row `published`, calls
`realtime.publish(event)`; the gateway emits to `shop:...`/`org:...` rooms it already
authorized. Backend exposes `createRealtimePublisher()` so the relay does not import the
gateway directly.

## 3. Lanes and file ownership (disjoint)

| Lane | Owns | Must not edit |
|---|---|---|
| **Backend (data)** | `backend/src/events/**`, `backend/src/outbox/**`, `backend/src/store/shipments.js`, `backend/src/db/indexes.js`, `backend/test/{events,outbox,shipments}/**`, `backend/test/domain/**` | `backend/src/http/**`, `backend/src/realtime/**`, `frontend/**`, `md_docs/docs/{API_REALTIME,DESIGN_SYSTEM,DESIGN_GAPS}.md` |
| **Realtime** | `backend/src/realtime/**`, `backend/test/realtime/**`, `md_docs/docs/API_REALTIME.md` | `backend/src/events/**`, `backend/src/outbox/**`, `backend/src/store/**`, `frontend/**`, `md_docs/docs/DESIGN_*.md` |
| **Frontend** | `frontend/**`, `md_docs/docs/MAP_UX.md` | `backend/**`, `md_docs/docs/DESIGN_*.md`, `README.md` |
| **Integrator** | `backend/src/api.js`, `backend/src/http/app.js`, `backend/src/config/env.js`, `.env.example`, `docker-compose.yml`, `.github/workflows/**`, `md_docs/**` index + roadmap + ADRs, all `git` | — |

The integrator owns the two wiring files (`api.js`, `app.js`) and `env.js` so three lanes
never edit them. Each lane exports a factory; the integrator mounts it.

## 4. Batches

### Backend — event envelope, idempotency, outbox

1. `events/types.js`: frozen namespaced allowlist from `EVENT_PIPELINE.md` §1a.
2. `events/envelope.js`: `buildEnvelope(input)` + `parseEnvelope(input)` validation.
   Reject unknown type, missing `effectiveAt`, bad coordinate order, bad mode/sourceType.
3. `store/shipments.js` `appendEvent`: build via the envelope, keep synchronous write,
   add `idempotencyKey`, `effectiveAt`, `payload`; **do not change existing behaviour**.
4. `events/outbox.js`: `enqueueOutbox(session, event)`; same transaction as the event.
5. `db/indexes.js`: outbox indexes + tracking-event `{organizationId, eventId}` already
   exists; add `{organizationId, eventId, topic}` unique on outbox and
   `{status, nextAttemptAt, createdAt}`.
6. `outbox/relay.js`: `createOutboxRelay({db, publish, logger, config})` with `runOnce()`
   and `start()/stop()`, atomic claim, lease reclaim, backoff, dead-letter. Must be safe to
   run twice (idempotent claim).
7. Idempotency: duplicate `{organizationId, eventId}` resolves to the original instead of
   throwing; stale-event precedence rule (delivered never regresses).
8. Tests (DB-backed, `*_test`): envelope accept/reject matrix, duplicate event idempotent,
   out-of-order no regression, event+outbox appear together, relay crash-recovery,
   relay double-run safe, dead-letter after max attempts.

### Realtime — Socket.IO gateway

1. `realtime/gateway.js`: `createRealtimeGateway({httpServer, config, db, logger})`.
   Shares the cookie session middleware; authenticates the handshake.
2. Subscription authorization: `subscribe` resolves `organization` (needs `shipment.read`
   in the active org) and `shipment` (object-level check via the shipment store).
3. `resume` with cursor; `resync-required` when the cursor is older than the retained
   window.
4. `realtime/publisher.js`: `createRealtimePublisher(gateway)` with `publish(event)` that
   emits only to authorized rooms; never leaks another tenant's event.
5. Tests: unauthenticated socket rejected; subscribe to foreign shipment denied; an
   authorized client receives an event published for its org; a second org's client does
   not; resume after a gap.

### Frontend — consume delivery, keep the fallback

1. `src/realtime/socket.js`: connect behind a flag (`VITE_REALTIME=1` default off until the
   gateway is verified); dedupe by `eventId`; track cursor; `resume` on reconnect.
2. `App.jsx`: on `tracking-event`, merge into list/detail/timeline without breaking
   selection; keep the 15 s poll as fallback.
3. Honest header: `Push` shows `live` only when the socket is connected; otherwise
   `poll 15s` (`FR-RT-06`, anti-slop 12). No pulsing.
4. Tests: connected → `live`; disconnected → `poll 15s`; duplicate event applied once;
   gap → resync. Component tests with a fake socket, no network.

## 5. Definition of done per lane

- `npm run lint`, `npm test`, `npm run format:check` pass in every touched package;
  frontend also `npm run build`.
- New behaviour has a test that fails without the change.
- No new dependency without a stated reason in the report.
- Contract docs updated where a contract moved.
- Report states what is **not** done and why.

## 6. Integration gate (integrator)

1. Review every diff for ownership and contract drift.
2. Wire `api.js`/`app.js`/`env.js`; start API, relay and socket together.
3. Run backend suite against a throwaway `*_test` database; frontend suite; build.
4. Browser suite: a mutation produces exactly one event and one outbox row; a duplicate
   submission does not duplicate state; the header shows honest live/poll state.
5. Only then commit.
