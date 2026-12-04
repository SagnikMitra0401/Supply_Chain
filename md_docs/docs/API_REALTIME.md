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

## 2. Suggested endpoint groups

Identity:
- `POST /auth/login`
- `POST /auth/logout`
- `POST /auth/refresh` (if refresh-token flow is used)
- `GET /auth/session`

Shipments:
- `GET /shipments`
- `POST /shipments`
- `GET /shipments/:shipmentId`
- `PATCH /shipments/:shipmentId` (only explicitly allowed fields)
- `POST /shipments/:shipmentId/assign-carrier`
- `POST /shipments/:shipmentId/reroute`
- `GET /shipments/:shipmentId/events`

Map:
- `GET /map/shipments` (bounded viewport/filter query)
- `GET /map/hubs`
- `GET /map/exceptions`

Analytics:
- `GET /analytics/overview`
- `GET /analytics/throughput`
- `GET /analytics/carriers`
- `GET /analytics/exceptions`

Simulation:
- `POST /simulations`
- `POST /simulations/:id/start`
- `POST /simulations/:id/pause`
- `POST /simulations/:id/resume`
- `POST /simulations/:id/step`
- `POST /simulations/:id/stop`

Integrations:
- Provider-specific webhook endpoints under `/integrations/:provider/webhook`.
- Authenticate webhook signatures where provider supports them.
- Never expose integration secrets to frontend.

These are proposed route names, not permission to implement all routes at once. Each endpoint needs request/response schemas and authorization tests.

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

### Tracking event resource

`GET /shipments/:shipmentId/events` returns each event with `occurredAt` (source time),
`receivedAt` (ingestion time), `sourceType` (`carrier`, `gps`, `operator`, `simulation`) and
`location` (`{ point, type }` or `null`), alongside the existing `sequence`, `fromStatus`,
`toStatus`, `note` and `actorType` fields. `receivedAt` is never collapsed into `occurredAt`.


## 3. WebSocket contract

Use Socket.IO rooms only after server-side authorization. Suggested room namespaces:
- `org:{organizationId}` for authorized organization-wide operational events.
- `shipment:{shipmentId}` only after object-level access check.
- `scenario:{scenarioId}` only for authorized simulation participants.

Suggested server-to-client events:
- `shipment:event`
- `shipment:snapshot`
- `shipment:exception`
- `simulation:state`
- `connection:resync-required`

Suggested client-to-server events:
- `shipment:subscribe`
- `shipment:unsubscribe`
- `events:resume`

Do not let a client join a room by sending an arbitrary room string. Server resolves and authorizes the resource.

## 4. Reconnect and gap recovery

Client stores last acknowledged event cursor/sequence per relevant scope. On reconnect:
1. Re-authenticate connection.
2. Re-authorize subscriptions.
3. Send last-seen cursor.
4. Server returns missed events or tells client to fetch a fresh snapshot if cursor is too old.
5. Client deduplicates by event ID and applies events in domain order.
6. Client updates its cursor only after successful application.

## 5. WebSocket security

- Authenticate handshake using a secure session/token strategy.
- Validate Origin against an allowlist.
- Enforce object-level authorization for subscriptions.
- Validate event schemas and message size.
- Rate-limit connection attempts and messages.
- Set heartbeat, idle timeout and maximum connection policies.
- Avoid sensitive data in broadcast payloads.
- Revoke or disconnect sessions when access is revoked.
- Use TLS in deployed environments.

## 6. Versioning

- Version REST API path.
- Include event schema version in persisted/transported events.
- Make clients tolerate additive optional fields.
- Breaking event changes require versioning and migration plan.
- Keep contracts in this file and schema definitions in code synchronized.
