# API and Real-Time Contract

## 1. API conventions

- Base path: `/api/v1`.
- JSON request/response bodies.
- UTC ISO 8601 timestamps.
- Stable resource IDs.
- Consistent error envelope.
- Validate all request bodies, query parameters and path parameters.
- Apply organization scope from authenticated server-side context.
- Use cursor pagination for event histories and large lists.
- Include `requestId`/`correlationId` in responses and logs.

Example error envelope:

```json
{
  "error": {
    "code": "SHIPMENT_NOT_FOUND",
    "message": "Shipment was not found.",
    "requestId": "request-id"
  }
}
```

Do not expose stack traces, MongoDB errors, secrets or internal provider payloads to clients.

### Response security headers

Every response from the API carries:

- `Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-site`
- `X-Frame-Options: DENY`
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` — **production only**

The frontend is a separately hosted SPA, so this policy does not constrain how the SPA renders.
`X-Frame-Options` and `frame-ancestors` only forbid framing API responses.

### Rate limiting

Two independent limiters exist:

- **Sign-in limiter** — **10 failed attempts per 15 minutes per email address**, in memory, reset
  on any successful sign-in. Only failures consume the budget, so an operator may sign in as often
  as they like (FR-ID-01); the counter exists to resist brute force (NFR-SEC). An unknown email is
  counted identically and still performs a dummy password verification, so neither the timing nor
  the lockout reveals whether the account exists.
- **General authenticated limiter** — keyed per **session** (not per IP), so a shared office NAT is
  not penalised collectively. Default: 600 requests per 60 seconds per session, configurable with
  `RATE_LIMIT_MAX` and `RATE_LIMIT_WINDOW_SECONDS`. Every authenticated request counts.

Both return `429` with code `RATE_LIMITED`, a `Retry-After` header **and** a matching
`error.retryAfterSeconds` in the JSON body:

```json
{
  "error": {
    "code": "RATE_LIMITED",
    "message": "Too many sign-in attempts. Try again later.",
    "retryAfterSeconds": 421,
    "requestId": "…"
  }
}
```

Both limiters are in-memory, so they reset on restart and do not coordinate across instances. That
is the documented Phase 1 limitation.

### Session payload

`POST /auth/login`, `GET /auth/session` and `POST /auth/session/active-organization` return the same
payload:

```json
{
  "user": { "id": "…", "email": "…", "displayName": null },
  "activeOrganizationId": "…",
  "organizations": [{ "id": "…", "name": "…", "role": "org_admin" }],
  "allowedModes": ["live", "simulation"],
  "csrfToken": "…"
}
```

`allowedModes` is derived server-side from `ALLOW_SIMULATION`; it is `["live"]` when the deployment
disables simulation. The client reads it to hide simulation controls and never sends it.

## 2. Authoritative routes

### Implemented in Phase 1 (current)

Health (root, unversioned):

- `GET /health` — API liveness (`200`)
- `GET /ready` — MongoDB readiness (`200` ok with latency, `503` degraded)

Identity (`/api/v1/auth`):

- `POST /auth/login` — email/password sign-in, sets `HttpOnly` session cookie + CSRF token
- `GET /auth/session` — returns active session payload (`user`, `activeOrganizationId`, `organizations`, `allowedModes`, `csrfToken`)
- `POST /auth/session/active-organization` — switches active organization (membership-checked + audit logged)
- `POST /auth/logout` — revokes session (`requireAuth` + CSRF)

Shipments (`/api/v1/shipments`):

- `GET /shipments` — bounded list (max 50), supports `status`, `carrierId`, `mode`, `updatedAfter`, `updatedBefore`, `freshness`, `search`
- `POST /shipments` — creates shipment (`shipment.create` + CSRF + server-derived mode policy)
- `GET /shipments/:shipmentId` — single shipment resource (includes optional `plannedRoute` `LineString` or `null`)
- `POST /shipments/:shipmentId/status` — guarded lifecycle transition (`shipment.update` + CSRF; `409` on invalid/stale transition)
- `POST /shipments/:shipmentId/notes` — appends operational note (`shipment.update` + CSRF; records `shipment.note_added` event and audit log)
- `POST /shipments/:shipmentId/assign-carrier` — assigns/changes organization carrier (`shipment.assignCarrier` + CSRF)
- `POST /shipments/:shipmentId/exception/acknowledge` — acknowledges the open exception (`exception.acknowledge` + CSRF; `409 EXCEPTION_NOT_OPEN` when there is no open exception)
- `POST /shipments/:shipmentId/exception/resolve` — resolves an open or acknowledged exception with a required note (`exception.resolve` + CSRF; `409 EXCEPTION_NOT_OPEN` when already resolved)
- `GET /shipments/:shipmentId/events` — chronological tracking timeline (`shipment.read`)
- `GET /shipments/:shipmentId/audit` — shipment audit trail (`audit.read`)

Carriers and hubs (`/api/v1`):

- `GET /carriers` (`shipment.read`)
- `POST /carriers` (`carrier.write` + CSRF)
- `GET /hubs` (`shipment.read`) — 200 `{ "hubs": [Hub] }` (used directly by the map hubs layer)
- `POST /hubs` (`hub.write` + CSRF) — 201 `Hub`, `Location: /api/v1/hubs/{id}`
- `GET /hubs/:hubId/zones` (`shipment.read`) — 200 `{ "zones": [HubZone] }`
- `POST /hubs/:hubId/zones` (`hub.write` + CSRF) — 201 `HubZone`; `409 HUB_ZONE_TAKEN` for a duplicate name, `404 HUB_NOT_FOUND` when the hub is unknown or belongs to another organization

`Hub` resource shape:

```json
{
  "id": "65f1…",
  "name": "Mumbai DC",
  "location": { "type": "Point", "coordinates": [72.8777, 19.076] },
  "tier": "major",
  "region": "west",
  "status": "active",
  "createdAt": "2026-12-05T09:00:00.000Z",
  "updatedAt": "2026-12-05T09:00:00.000Z"
}
```

`tier` is `major` or `local` (ADR 0012). A hub created before tiers existed reads as `local`,
because only a local hub may serve a consumer directly.

`HubZone` resource shape (ADR 0014 — capacity is pooled per zone, across all products):

```json
{
  "id": "65f1…",
  "hubId": "65f1…",
  "name": "cold",
  "capacityUnits": 250,
  "createdAt": "2026-12-06T09:00:00.000Z",
  "updatedAt": "2026-12-06T09:00:00.000Z"
}
```

Map (`/api/v1/map`):

- `GET /map/shipments` — viewport-bounded query (`bbox=west,south,east,north`, max 200 rows, reports `truncated`); accepts the same filters as `GET /shipments`, including `freshness`

Analytics (`/api/v1/analytics`):

- `GET /analytics/overview` — `shipmentCountsByStatus` pipeline (`analytics.read`)
- `GET /analytics/throughput` — `shipmentThroughputByDay` pipeline (`analytics.read`)

### Shipment filters

`GET /shipments` and `GET /map/shipments` accept the same parameters:

| Parameter                       | Values                                                                    | Meaning                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `status`                        | `created`, `in_transit`, `delayed`, `exception`, `delivered`, `cancelled` | Lifecycle status. `status=exception` is the exception filter (FR-MAP-05); there is no separate `hasException` parameter. |
| `carrierId`                     | object id                                                                 | Active organization's carrier.                                                                                           |
| `mode`                          | `live`, `simulation`                                                      | Data mode; omitted means both modes.                                                                                     |
| `updatedAfter`, `updatedBefore` | ISO 8601                                                                  | Bounds on `updatedAt`.                                                                                                   |
| `freshness`                     | `fresh`, `aging`, `stale`, `unknown`                                      | Location freshness, computed **from server time** against `locationObservedAt` (see below).                              |
| `search`                        | ≤64 characters                                                            | Case-insensitive reference prefix match.                                                                                 |

`freshness` thresholds match the map legend and marker ring
(`frontend/src/map/markers.js`):

- `fresh` — `locationObservedAt` within the last **15 minutes** (includes the boundary).
- `aging` — older than **15 minutes** and at most **2 hours**.
- `stale` — older than **2 hours**.
- `unknown` — `currentLocation` is `null`, or it exists without a usable `locationObservedAt`.

The classification is a server-side decision: the client sends only the enum value, never
a cutoff timestamp. An unrecognised value is rejected with `400 INVALID_INPUT`.

`freshness` applies to both list and map queries with the same meaning. Because
`GET /map/shipments` also requires the shipment to fall inside the viewport, `freshness=unknown`
there can only match a shipment that has a location but no usable `locationObservedAt`; a
shipment with no location at all is only visible via `GET /shipments?freshness=unknown`.

### Planned for Phase 2–4 (not yet mounted)

- `POST /shipments/:shipmentId/reroute` (Phase 3)
- `GET /map/exceptions` (Phase 1.5 / Phase 3)
- `GET /analytics/carriers`, `GET /analytics/exceptions` (Phase 3+)
- `POST /simulations`, `POST /simulations/:id/{start,pause,resume,step,stop}` (Phase 4)
- `POST /integrations/:provider/webhook` (Phase 5)

These planned routes are not permission to implement all routes at once. Each endpoint requires request/response schemas and authorization tests before mounting.

### Planned fulfillment routes (Phase 3–4, ADR 0011/0012/0014)

Shape only; each needs its own schema and authorization tests before mounting.

- Catalogue: `GET|POST /products`, `GET|POST /product-categories`
- Stock: `GET /hubs/:hubId/stock`, `POST /inventory/receipts`, `POST /inventory/adjustments`, `POST /inventory/write-offs`
- Orders: `POST /orders`, `GET /orders/:orderId`, `POST /orders/:orderId/allocate`, `POST /orders/:orderId/cancel`
- Returns: `POST /returns`, `POST /returns/:rmaId/inspect`, `POST /returns/:rmaId/close`, `POST /returns/:rmaId/deny`
- Supply: `GET|POST /production-sites`, `GET|POST /reorder-policies`, `POST /replenishment/:id/{approve,reject}`
- Analytics: `GET /analytics/fill-rate`, `GET /analytics/write-offs`, `GET /analytics/zone-utilisation`

Zone capacity endpoints are already implemented (see the hub section above); the remaining
fulfillment routes are Phase 3 work.

Stock reads return derived values and must state the ledger `asOf` time. No endpoint
accepts a client-supplied absolute stock count; stock changes only through a movement.

### Data mode policy

`mode` is a server-derived authorization decision, not a client preference (`AGENT_RULES.md` §5).

- Write operations that accept a `mode` require `shipment.create`. A request cannot obtain
  simulation or live rights by sending the field alone.
- `live` writes are always allowed for an authorized actor.
- `simulation` writes are additionally gated by the deployment setting `ALLOW_SIMULATION`
  (`backend/src/domain/simulationPolicy.js`). The default is enabled in development and test and
  disabled in production. A refused simulation write returns `403` with code
  `SIMULATION_DISABLED` and persists nothing.
- Reads default to `live`. `mode=simulation` must be requested explicitly; the analytics endpoints
  already behave this way.

### Shipment exception resource

Every shipment resource carries an `exception` block, `null` until a status transition moves the
shipment into `exception`:

```json
{
  "exception": {
    "state": "acknowledged",
    "openedAt": "2026-12-06T09:00:00.000Z",
    "openedBy": "65f1…",
    "acknowledgedAt": "2026-12-06T09:15:00.000Z",
    "acknowledgedBy": "65f1…",
    "resolvedAt": null,
    "resolvedBy": null,
    "resolutionNote": null
  }
}
```

`state` is `open`, `acknowledged` or `resolved`; timestamps are ISO 8601 and every actor id is a
string or `null`. The block is operational evidence about the exception handling — it is not a stock
or status authority, and resolving an exception does not advance the shipment's `status`. The
operator still moves the lifecycle through `POST /shipments/:shipmentId/status`.

Command rules:

- `POST /shipments/:shipmentId/exception/acknowledge` takes `{ note? }` (optional, ≤500
  characters) and moves `open` → `acknowledged`, recording `shipment.exception_acknowledged` as a
  tracking event and an audit record. Any other state is `409 EXCEPTION_NOT_OPEN`.
- `POST /shipments/:shipmentId/exception/resolve` takes `{ note }` (required, 1..500 characters),
  moves `open` or `acknowledged` → `resolved`, stores the note as `resolutionNote`, and records
  `shipment.exception_resolved` as a tracking event and an audit record. An already resolved
  exception is `409 EXCEPTION_NOT_OPEN`.
- Both routes use organization-scoped lookup: an unknown or foreign-tenant shipment is `404
SHIPMENT_NOT_FOUND`, and a role without the permission is `403 PERMISSION_DENIED`. Viewers hold
  neither permission; a dispatcher may acknowledge but not resolve; `ops_manager` and `org_admin`
  hold both.
- Both are conditional writes inside a transaction, so two concurrent acknowledges cannot both
  succeed; the loser receives `409 SHIPMENT_CHANGED`.

### Tracking event resource

`GET /shipments/:shipmentId/events` returns each event with `occurredAt` (source time),
`receivedAt` (ingestion time), `sourceType` (`carrier`, `gps`, `operator`, `simulation`) and
`location` (`{ point, type }` or `null`), alongside the existing `sequence`, `fromStatus`,
`toStatus`, `note` and `actorType` fields. `receivedAt` is never collapsed into `occurredAt`.

## 3. WebSocket contract (Socket.IO)

> **Status: accepted** (ADR 0016, 2026-12-06). Socket.IO is the Phase 2 transport.

One Socket.IO server is attached to the same HTTP server as the REST API, on namespace
`/events`. It shares the cookie session middleware; there is no second token scheme.

### Handshake and Origin

- The handshake reuses the `sc_session` cookie (`ADR 0008`). The gateway loads the session,
  the user and the active-organization membership exactly as the HTTP middleware does.
- A handshake with no valid session is accepted at the transport level, sent
  `error { code: 'AUTH_REQUIRED', message }`, then disconnected.
- The `Origin` header must equal `CLIENT_ORIGIN` (or be absent, as from a same-origin
  non-browser client); any other Origin is refused before the connection opens.

### Client → server

`subscribe { scope: 'organization' | 'shipment', shipmentId? }`

The server derives the room itself; a `room` string sent by the client is ignored
(`FR-RT-02`).

| Scope          | Authorization                                                                                     | Room                    | Ack `cursor`                 |
| -------------- | ------------------------------------------------------------------------------------------------- | ----------------------- | ---------------------------- |
| `organization` | `shipment.read` in the active organization                                                        | `org:{organizationId}`  | current time in milliseconds |
| `shipment`     | `shipment.read` **and** the shipment belongs to the active organization (object-level `findById`) | `shipment:{shipmentId}` | that shipment's `sequence`   |

Ack: `{ ok: true, room, cursor }` on success, or
`{ ok: false, code: 'PERMISSION_DENIED' | 'INVALID_SCOPE' }`. A shipment that is unknown or
owned by another organization is `PERMISSION_DENIED`, never a distinct "not found", so the
socket cannot be used to probe for other tenants' ids.

`resume { cursor }`

Sent **after** the `subscribe` ack (the client subscribes, receives the ack, then resumes).
The server replays events newer than `cursor` for the rooms this socket already joined:

- `scope: 'shipment'` — `cursor` is the shipment `sequence`; replay uses the store's
  timeline read and is exact.
- `scope: 'organization'` — there is no global ordering across shipments. `cursor` is a
  `receivedAt` millisecond boundary; replay returns events with `receivedAt` greater than it,
  in `receivedAt` order, best effort.

A cursor older than the **24-hour** retention window, or a gap larger than the **200-event**
replay bound, produces `resync-required { reason }` instead of a replay. The client must then
refetch the affected data over REST. A missing `resume` is not an error; it means "no gap to
close".

### Server → client

- `tracking-event { cursor, event }`
  - `event` is the tracking-event resource from §2 (`GET /shipments/:id/events`) **plus**
    `shipmentId` (a string), so an organization-room client can attribute the event to a
    row without a second request. `shipmentId` is omitted only when the event has none.
  - `cursor` follows the subscription's cursor meaning: the shipment `sequence` for a
    shipment room, the event's `receivedAt` milliseconds for the organization room.
- `resync-required { reason }` — `CURSOR_TOO_OLD`, `REPLAY_LIMIT_EXCEEDED`,
  `SUBSCRIPTION_REVOKED`, `INVALID_SCOPE` or `INVALID_CURSOR`.
- `error { code, message }` — `AUTH_REQUIRED`, `SESSION_REVOKED` or `RATE_LIMITED`.

The client deduplicates by `event.id`; the server does not deduplicate delivery
(at-least-once, ADR 0017).

### Publication

The outbox relay marks a row `published` and calls `realtime.publish(event)` with the
persisted tracking-event document. The publisher emits only to the authorized rooms for that
event — `org:{organizationId}` always, and `shipment:{shipmentId}` when the event has one. It
never broadcasts to all sockets, is a no-op when no socket server is attached, and is
safe to call with no listeners in either room.

### Limits (`FR-RT-07`)

| Limit                      | Value                        |
| -------------------------- | ---------------------------- |
| Rooms per socket           | 20                           |
| Client messages per socket | 240 per 60 s                 |
| Message size               | 16 KiB (`maxHttpBufferSize`) |
| Replay bound               | 200 events per `resume`      |
| Cursor retention           | 24 hours                     |

Exceeding the message budget sends `error { code: 'RATE_LIMITED' }` and disconnects the
socket. Exceeding the room cap denies the extra subscription.

### Revocation

`gateway.disconnectSession(sessionId)` closes every socket authenticated by that session,
sending `error { code: 'SESSION_REVOKED' }` first. The integrator must call it wherever a
session is revoked (logout, role change, administrative revocation) so a revoked token stops
receiving events immediately. Every `subscribe` and `resume` also re-reads the session, so a
revoked session cannot resubscribe even if that call is missed.

### Scaling

The Socket.IO **Redis adapter is optional and off by default** (ADR 0016/0018). With no
`REDIS_URL` the gateway uses the in-memory adapter, which is correct for a single API
instance only. Multi-instance fan-out is a Phase 7 prerequisite, not a Phase 2 guarantee.

## 4. Reconnect and gap recovery

The client stores the last acknowledged cursor per subscription scope. On reconnect it:

1. Re-authenticates the connection (the cookie is presented again).
2. Re-authorizes the subscription with `subscribe` and reads the new ack `cursor`.
3. Sends `resume { cursor }` with its last applied cursor.
4. The server replays missed events, or answers `resync-required` when the cursor is outside
   the retained window; the client then refetches over REST.
5. Deduplicates by event id and applies events in domain order.
6. Updates its cursor only after successful application.

Cursor meaning is scope-dependent: shipment `sequence` for a shipment room,
`receivedAt` milliseconds for the organization room (see §3).

## 5. WebSocket security

- The handshake reuses the opaque `sc_session` cookie; no token is exposed to JavaScript.
- `Origin` is checked against `CLIENT_ORIGIN` before the connection opens.
- Every subscription is authorized server-side: `shipment.read` for the organization, and an
  object-level organization-scoped lookup for a shipment.
- Message size, rooms per socket and message rate are bounded (`FR-RT-07`).
- Broadcast payloads carry only the public tracking-event resource.
- Revoked sessions are disconnected with `gateway.disconnectSession(sessionId)`, and every
  `subscribe`/`resume` re-reads the session so a stale socket cannot resubscribe.
- TLS terminates at the platform in deployed environments.

## 6. Versioning

- Version REST API path.
- Include event schema version in persisted/transported events.
- Make clients tolerate additive optional fields.
- Breaking event changes require versioning and migration plan.
- Keep contracts in this file and schema definitions in code synchronized.
