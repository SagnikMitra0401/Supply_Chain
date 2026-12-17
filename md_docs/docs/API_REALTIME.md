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
- `GET /storage-areas` (`storage_area.read`) — 200 `{ "storageAreas": [StorageArea], "migrationRequired": false, "migrationHint": null }`
- `POST /storage-areas` (`storage_area.write` + CSRF) — 201 `StorageArea`; `409 STORAGE_AREA_NAME_TAKEN` for a duplicate organization name
- `PATCH /storage-areas/:storageAreaId` (`storage_area.write` + CSRF) — rename (`name`) and/or set `capacityUnits` (`null` = uncapped)
- `POST /storage-areas/:storageAreaId/hubs` (`storage_area.write` + CSRF) — `{ hubId }`; idempotent membership
- `DELETE /storage-areas/:storageAreaId/hubs/:hubId` (`storage_area.write` + CSRF) — 204; `409 STORAGE_AREA_NOT_EMPTY` while that hub holds stock in the area
- `GET /hubs/:hubId/storage-areas` (`shipment.read`) — 200 `{ "storageAreas": [StorageArea] }`
- Deprecated aliases, kept for one release (N6) and served by the same handlers: `GET|POST /zones`, `PATCH /zones/:zoneId`, `POST|DELETE /zones/:zoneId/hubs`, `GET /hubs/:hubId/zones`.

**Migration guard (N6).** A database that still holds the pre-rename `zones` collection but
no `storageAreas` documents answers `200` with an empty list, `"migrationRequired": true`
and a `migrationHint` that names the script. Read it as "this database is not migrated",
not as "this organization has no storage areas". `GET /zones` reports the same flag. The
check runs only when the list is empty, so a normal request adds no extra queries.

Network zones (ADR 0020 — **geographic** zones; distinct from the storage areas above):

- `GET /network` (`shipment.read`) — 200 `{ "zones": [NetworkZone], "unassigned": [Hub] }`; each zone carries `major`, `minors[]`, `satellites[]` and `hubCount`
- `POST /network-zones` (`zone.write` + CSRF) — `{ name, maxDeliveryRadiusKm?, boundary?, notes? }` → 201; `409 NETWORK_ZONE_NAME_TAKEN`, `409 ZONE_BOUNDARY_OVERLAP`
- `PATCH /network-zones/:zoneId` (`zone.write` + CSRF) — partial update of `name`, `maxDeliveryRadiusKm`, `boundary`, `notes`; `boundary: null` clears it
- `PATCH /hubs/:hubId/network` (`hub.write` + CSRF) — `{ role, networkZoneId?, parentHubId?, coverageRadiusKm? }` → `Hub`; refusals: `ZONE_MAJOR_TAKEN`, `ZONE_MAJOR_REQUIRED`, `NETWORK_ZONE_NOT_FOUND`, `PARENT_HUB_NOT_FOUND`/`PARENT_NOT_MAJOR`, `SATELLITE_PARENT_SELF`

`NetworkZone` resource:

```json
{
  "id": "65f1…",
  "name": "West",
  "maxDeliveryRadiusKm": 200,
  "estimatedAreaKm2": 125663.7,
  "boundary": {
    "type": "Polygon",
    "coordinates": [[[73.5, 18.2], [74.5, 18.2], [74.5, 19.4], [73.5, 19.4], [73.5, 18.2]]]
  },
  "hasBoundary": true,
  "major": { "id": "…", "name": "Pune Major", "networkRole": "major" },
  "minors": [{ "id": "…", "name": "Nashik Minor", "coverageRadiusKm": 80 }],
  "satellites": [],
  "hubCount": 2
}
```

`boundary` is one GeoJSON `Polygon` ring (at least four positions, first equals last, no
self-crossing, no holes) and is returned unchanged. A ring that overlaps, touches or
shares an edge with another zone's boundary in the same organization is refused with
`409 ZONE_BOUNDARY_OVERLAP`. `GET /orders/:id/journey` reports
`route.zoneBasis` (`boundary | nearestMajor | null`) so the client can name the rule.

A major covers its whole zone and cannot carry `coverageRadiusKm`; a minor/satellite is
eligible only inside its coverage when one is set. A satellite has no zone of its own
and reports to a major through `parentHubId`.

Transport services (ADR 0021):

- `GET /transport-services` (`shipment.read`) — active services by default; `?includeInactive=true` returns all
- `POST /transport-services` (`order.write` + CSRF) — `{ code, name, mode, serviceLevel, transitHours, capacityUnits?, notes? }`; `409 TRANSPORT_CODE_TAKEN`
- `PATCH /transport-services/:serviceId` (`order.write` + CSRF) — partial update, including `active: false`

`Hub` resource shape:

```json
{
  "id": "65f1…",
  "name": "Mumbai DC",
  "location": { "type": "Point", "coordinates": [72.8777, 19.076] },
  "tier": "major",
  "networkRole": "major",
  "effectiveRole": "major",
  "networkZoneId": "65f1…",
  "parentHubId": null,
  "coverageRadiusKm": null,
  "region": "west",
  "status": "active",
  "createdAt": "2026-12-05T09:00:00.000Z",
  "updatedAt": "2026-12-05T09:00:00.000Z"
}
```

`tier` is the legacy `major | local` label (ADR 0012) and is kept in sync with the role.
`networkRole` is `null` until an operator places the hub; `effectiveRole` maps a legacy
`tier` so old hubs keep working. A hub created before tiers existed reads as `local`/
`minor`.

`StorageArea` resource shape (ADR 0019 — organization-owned, capacity optional and pooled
across all products in that area):

```json
{
  "id": "65f1…",
  "name": "Kolkata Ambient",
  "capacityUnits": 250,
  "hubCount": 2,
  "createdAt": "2026-12-06T09:00:00.000Z",
  "updatedAt": "2026-12-06T09:00:00.000Z"
}
```

A hub joins a **storage area** through `POST /storage-areas/:storageAreaId/hubs` with
`{ hubId }` — the `hubStorageAreas` membership collection stores `organizationId`, `hubId`,
`storageAreaId`. `capacityUnits: null` means uncapped. Responses use the key
`storageAreas`; stock resources expose `storageAreaId` and `storageAreaName`.
`GET /zones` and `POST /zones/:zoneId/hubs` remain as deprecated aliases for one release
(N6). ADR 0020 owns the **geographic** zone (`networkZones`, `/api/v1/network`) — "zone"
without a qualifier means geography.

Map (`/api/v1/map`):

- `GET /map/shipments` — viewport-bounded query (`bbox=west,south,east,north`, max 200 rows, reports `truncated`); accepts the same filters as `GET /shipments`, including `freshness`

Analytics (`/api/v1/analytics`):

- `GET /analytics/overview` — `shipmentCountsByStatus` pipeline (`analytics.read`)
- `GET /analytics/throughput` — `shipmentThroughputByDay` pipeline (`analytics.read`)
- `GET /analytics/network` — `hubToHubVolumeByPair` pipeline (`analytics.read`). Counts
  transfer legs only, grouped by `fromHubId`/`toHubId`, with the hub names joined from
  `hubs`. Also returns `satellites` and `coverage: { hubsWithoutZone, zonesWithoutMajor,
  hubsWithoutParent }`, counted over the organization's hubs and network zones, not over
  the window. Each `satellites` row names `satelliteHubId`, `satelliteHubName`,
  `parentHubName`, `exceptionCount` and `delayedCount`; legs count when either end is the
  satellite and the status is
  `exception` or `delayed` in the window (`satelliteExceptionsByHub` pipeline). A
  satellite whose parent is missing or not a major keeps a null parent and adds to
  `hubsWithoutParent`. Same `days`, `mode`, `carrierId` and `timezone` parameters as the
  other charts.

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

### Fulfillment routes (Phase 3, mounted)

All paths are under `/api/v1`, require a session, and writes require CSRF and
`inventory.write` (catalogue/stock) or `order.write` (orders). Reads require
`shipment.read`.

- Catalogue: `GET|POST /products`, `GET /products/:productId`,
  `GET|POST /product-categories`. A product accepts optional `reorderPointUnits`
  (positive integer or `null`, N7b).
- Stock: `GET /hubs/:hubId/stock`, `GET /hubs/:hubId/batches`, `GET /hubs/:hubId/movements`,
  `POST /inventory/receipts`, `POST /inventory/write-offs`,
  `POST /inventory/rebuild-projections`
- Network stock overview (I1): `GET /inventory/overview?mode=live|simulation` returns
  `{ mode, asOf, totals{hubs, zones, products, onHand, available, lowStock, inTransitUnits},
  zones[{ id, name, hubs[], totals }], unassigned[], products[] }`. Each hub carries
  `{ id, name, role, zoneId, zoneName, onHand, available, lowStockCount, stockLines,
  inTransitUnits }`; each product carries `{ id, sku, name, unit, reorderPointUnits,
  totalOnHand, totalAvailable, hubs[{ hubId, onHand, reserved, allocated, available,
  stocked, low, reorderPointUnits, inTransitUnits }] }` and lists only hubs that hold the
  product or have stock inbound. Everything is folded from `inventoryMovements` for the
  requested mode; nothing is stored. **Low** means the hub has a folded level for the
  product in this mode, the product has a positive `reorderPointUnits`, and `available`
  is below it. **In transit** counts open `transfer` legs (not received) by the plan
  row's receiving hub and product, and stock transfer legs through `stockTransfers` (I2);
  delivery legs are not inbound stock. Reads require `shipment.read`.
- Hub ledger (I1): `GET /hubs/:hubId/movements?limit=25&mode=live|simulation` returns
  `{ hubId, hubName, mode, total, movements[] }`, newest first, with `{ id, type,
  direction, quantity, reason, productId, sku, productName, batchId, lotCode, serialCode,
  storageAreaId, storageAreaName, refType, refId, occurredAt, createdAt }`. `limit` is
  clamped to 1–200; an unknown or foreign hub answers `404 HUB_NOT_FOUND`.
- Replenishment (N7b): `GET /inventory/replenishment-suggestions?hubId=&transportServiceId=`
  returns `{ hubId, hubName, role, sourceHubId, sourceHubName, capacityUnits,
  productsBelowPoint, reason, reasonMessage, suggestions[] }`. Each suggestion carries
  `fromHubId`, `toHubId`, `productId`, `sku`, `quantity`, `reason: 'BELOW_REORDER_POINT'`,
  the reorder point, both stock figures and a `basis` sentence. A minor only reads from
  the major of its own zone, a satellite from its parent major; a major answers
  `reason: 'DESTINATION_IS_MAJOR'`. No legal source is `NO_MAJOR_IN_ZONE`; a source with no
  stock is `SOURCE_OUT_OF_STOCK`. The read stores nothing and creates nothing; sending the
  suggestion is the stock transfer write below (I2).
- Stock transfers (I2): `GET /inventory/transfers?hubId=&mode=live|simulation&limit=50`
  (`shipment.read`) returns `{ mode, transfers[] }`, newest first, for transfers that
  start or end at `hubId` (all transfers when omitted). Each transfer carries `{ id,
  reference, mode, status, productId, sku, productName, unit, quantity, fromHubId,
  fromHubName, toHubId, toHubName, transportServiceId, suggestionBasis, currentHopIndex,
  hops[{ index, fromHubId, fromHubName, toHubId, toHubName, status, shipmentIds,
  receivedAt }], legs[{ id, reference, status, hopIndex, partIndex, partCount,
  quantity, fromHubId, toHubId, expectedDeliveryAt, deliveredAt, createdAt }],
  createdBy, createdAt, updatedAt, receivedAt }`. `status` is `in_transit` until the
  last hop is received, then `received`. `POST /inventory/transfers` (`inventory.write`,
  CSRF) accepts `{ productId, fromHubId, toHubId, quantity, mode?, transportServiceId?,
  suggestionBasis? }` and answers `201` with the transfer resource. One product per
  transfer. Legal routes are the ADR 0020 edges only; a route needing several edges is
  planned as an ordered hop chain and only the first hop is created. The first hop leaves
  at creation: `transfer_out` is written from the source's FEFO batches and one `transfer`
  shipment leg per vehicle load is created in one transaction. Each leg carries
  `stockTransferId`, `hopIndex`, `partIndex`/`partCount`, `quantity`, `sourceBatchId` and
  appears on the Shipments map and list. Errors: `404 PRODUCT_NOT_FOUND`,
  `404 HUB_NOT_FOUND`, `404 TRANSPORT_SERVICE_NOT_FOUND`, `409 SAME_HUB`,
  `409 NO_TRANSFER_ROUTE`, `409 HUB_LOCATION_MISSING`, `409 HUB_STORAGE_REQUIRED`,
  `409 INSUFFICIENT_SOURCE_STOCK`, `409 ZONE_CAPACITY_EXCEEDED` (receipt). Mode-scoped
  like every stock write.
- Orders: `GET|POST /orders`, `GET /orders/:orderId`, `GET /orders/:orderId/journey`,
  `GET /orders/:orderId/route-plan`, `POST /orders/:orderId/allocate`,
  `POST /orders/:orderId/dispatch`, `POST /orders/:orderId/cancel`,
  `POST /orders/reservations/release-expired`
- Legs: `POST /shipments/:shipmentId/receive` — the hub-to-hub receive gate
  (`shipment.update`)

An order accepts `serviceLevel` (`standard|express|scheduled`, default `standard`) and an
optional `transportServiceId`. Legs copy both at dispatch; `expectedDeliveryAt` is the
requested window when given, otherwise dispatch + the service's `transitHours`.
`GET /orders` embeds `progress: { stage, percent }`.

`GET /orders/:orderId/journey` (ADR 0022, derived — no stored stage):

```json
{
  "order": { "id": "…", "reference": "ORD-1", "status": "fulfilled", "serviceLevel": "express" },
  "stage": "dispatched",
  "progressPercent": 60,
  "stages": [{ "key": "placed", "label": "Placed", "status": "done", "at": "…" }],
  "legs": [{ "id": "…", "reference": "ORD-1-L2-P1", "kind": "delivery", "status": "created",
             "hopIndex": 1, "hopCount": 2, "partIndex": 1, "partCount": 3, "quantity": 4,
             "serviceLevel": "express",
             "transportServiceId": "…",
             "fromHub": { "name": "Kolkata Major", "role": "major", "zoneName": "Bengal" },
             "toHub": null,
             "expectedDeliveryAt": "…", "deliveredAt": null }],
  "route": { "sources": [{ "name": "Pune Major", "role": "major", "zoneName": "Deccan" }],
             "destinationZone": { "name": "West", "majorHub": { "name": "Pune Major" } } },
  "eta": { "expectedAt": "…", "basis": "service" }
}
```

`at_hub` appears only when a transfer leg exists; `delivered` requires every delivery leg
to be delivered. The journey also echoes `legPlans` (the persisted hop plan written at
dispatch) as evidence.

`GET /orders/:orderId/route-plan` (`shipment.read`) answers `{ routePlan: { orderId,
zoneBasis, reason, message, hops[] } }`. It runs the same planner as dispatch over the
order's `reserved` and `dispatched` allocations, so an operator sees the whole road before
anything moves: `Coimbatore Minor (Tamil Nadu) → Chennai Major (Tamil Nadu) → Kolkata
Major (West Bengal) → Durgapur Minor (West Bengal) → customer`. A hop carries `sequence`,
`hopIndex`, `hopCount`, `kind`, `quantity`, `productId`, `allocationId`, `fromHub`,
`toHub` (null at the customer) and `status`: `planned` (no leg yet), `active` (a leg
exists), `received` (a transfer hop was booked in) or `delivered` (the customer leg is
done). Each hub summary carries `zoneName` and `role`. Before allocation the hop list is
empty; a route that cannot be planned returns `reason` and a plain `message`. The read
writes nothing: no `orderLegPlans` row and no leg is created.

A leg is the order's own record of movement: `hopIndex`/`hopCount` come from the plan, and
each hub summary carries `zoneName`, so a leg reads as cross-zone (Pune Major in Deccan →
Kolkata Major in Bengal) rather than as two bare names. `eta.basis` is `service` or
`requested` once the customer leg exists and `transfer` while the order is still sitting on
an open hub-to-hub leg, so an order never reports no ETA while one of its legs has a promise.

`POST /shipments/:shipmentId/receive` answers `{ shipment, orderId, stockTransferId?,
hopComplete, remainingParts }`. The shipment's source decides the chain: an order transfer
leg answers its `orderId` and releases the next order hop; a stock transfer leg (I2)
answers `orderId: null` and its `stockTransferId`, books `transfer_in` at the receiving
hub into a new batch that keeps the source lot and expiry, marks its hop received and
releases the next stock-transfer hop when one is planned (pooled capacity is checked at
receipt, `409 ZONE_CAPACITY_EXCEEDED`). With a capacity split (N4) a hop is received part
by part: `hopComplete` is `false` and `remainingParts` names how many parts are still in
transit, which is exactly when no next leg is released. Receiving the same part twice
stays `409 TRANSFER_ALREADY_RECEIVED`.

The generic status route keeps shipments and hub stock in step: a `transfer` leg never
accepts `delivered` (`409 TRANSFER_REQUIRES_RECEIPT` — the receive gate is the only way in)
and never accepts `cancelled` once it has left its hub (`409 TRANSFER_CANNOT_BE_CANCELLED`,
because the units are already out of the source hub). `allowedNextStatuses` on a transfer
resource therefore omits both. A transfer shipment resource also carries `stockTransferId`
(null on an order leg) and `hopIndex`.

Hub-to-hub movement (workstream N5, implemented):

- Dispatch plans the hub chain per allocation and creates only the first hop. A transfer
  hop writes `transfer_out` at the sourcing hub and creates a `transfer` leg; a delivery
  hop writes `dispatch` and creates a `delivery` leg, as before. Each hop is stored in
  `orderLegPlans`.
- `POST /shipments/:shipmentId/receive` books a transfer in: it writes `transfer_in` into
  the planned storage area at the receiving hub, marks the leg delivered, and creates the
  next planned hop (another transfer, or the customer delivery) in the same transaction.
  The customer leg therefore cannot exist before the receipt.
- Refusals: `404 SHIPMENT_NOT_FOUND`, `409 NOT_A_TRANSFER`, `409 TRANSFER_PLAN_MISSING`,
  `409 HUB_STORAGE_REQUIRED` (the hub is not attached to the planned storage area),
  `409 TRANSFER_ALREADY_RECEIVED` (a second receipt never repeats the movement),
  `409 TRANSFER_CANCELLED` (a cancelled transfer cannot be booked in).

Allocation is deterministic: candidate `(hub, storage area, batch)` rows are ranked by
distance to the destination plus freshness and area-occupancy penalties. When the nearest
hubs cannot
serve a line, the allocator continues down the ranking and splits the line across hubs.
Partial fills are returned as `partially_allocated`; they are never silently clamped.
Each reservation is an `inventory.reserved` event and two ledger rows (`reservation` then
`allocation`). Dispatch consumes each reserved allocation with a `dispatch` movement and
creates one `delivery` shipment leg per allocation, linked by `orderId`. Cancellation and
reservation expiry write `reservation_release`, which frees both open holds and allocated
commitments.

Allocation is network-aware (ADR 0020): a minor or satellite outside its configured
coverage is skipped, while a major can serve across zones.

Still Phase 3.6/4 work: per-service capacity splitting, returns/RMA, adjustments,
production/replenishment, analytics (`fill-rate`, `write-offs`, coverage gaps), and the
planned simulation/integration routes. See `WORKSTREAM_PHASE3_5_NETWORK.md`.

Stock reads return derived values and must state the ledger `asOf` time. No endpoint
accepts a client-supplied absolute stock count; stock changes only through a movement.

### Customer portal routes (ADR 0023, mounted)

Operator side:

- `GET /api/v1/customer-accounts` (`customer.read`), `POST /api/v1/customer-accounts`
  (`customer.write`), `GET/PATCH /api/v1/customer-accounts/:id`. Codes are unique per
  organization (`CUSTOMER_CODE_TAKEN`, `CUSTOMER_NOT_FOUND`).
- `POST /api/v1/orders/sourcing-preview` (`order.write` or `portal.read`, CSRF): body
  `{ destination, lines, transportServiceId?, requestedDeliveryTo? }`, answers
  `{ sourcing: { basis, fullyCovered, lines[{ productId, quantity, covered, missing,
  hubs[{ hubId, role, distanceKm, available, quantity }] }], promise } }`. It reads the
  same coverage rule as `allocate` and writes nothing.
- `POST /api/v1/orders/:id/acceptance` (`order.write`, CSRF): body
  `{ decision: 'accept'|'decline', reason? }`. A reason is required to decline. Accept
  runs the allocation and returns `409 INSUFFICIENT_STOCK` with the order back in
  `pending`. A second decision returns `409 ORDER_NOT_PENDING`.

Portal side (permission `portal.read`, write `order.place`; the scope is the
membership's `customerAccountId`, never a parameter):

- `GET /portal/account`.
- `GET /portal/addresses` (`portal.read`): `{ addresses: [{ id, label, contactName,
  contactPhone, isDefault }], defaultAddressId }`. A saved site never returns its point.
  `POST /portal/addresses` (`order.place`, CSRF): body `{ label, point, contactName?,
  contactPhone? }`; the first site becomes the default, the 21st answers
  `409 ADDRESS_LIMIT_REACHED`. `PUT /portal/addresses/:addressId/default` (`order.place`,
  CSRF): moves the default and updates the account destination to the same site. A foreign
  id is `404 ADDRESS_NOT_FOUND`.
- `GET /portal/catalogue?addressId=` (products with `availabilityBand`:
  `in_stock|low|out_of_stock|unknown`, never a quantity). The band follows the chosen site;
  without an id the default site (or the account destination) is used. A foreign id is
  `404 ADDRESS_NOT_FOUND`.
- `POST /portal/sourcing-preview` (CSRF): body `{ addressId?, lines }`; covered flag,
  promise and nearest distance; no hub identity. A raw `destination` is refused with
  `400 ADDRESS_SELECTION_REQUIRED`, so a point never comes from the browser.
- `GET /portal/cart`, `PUT /portal/cart` (CSRF): one server-side draft holding item,
  quantity and the product's unit. A save replaces the whole cart and carries the
  `version` last read; a stale version answers `409 CART_VERSION_CONFLICT` with the
  current cart and writes nothing. Every save appends a `customer.cart_updated` audit
  entry with the previous and new version and the line summary.
- The portal order detail names the saved site as `deliveryAddress { id, label }` and
  every line as `{ productId, sku, name, quantity }`, so the customer can fill the cart
  again from a past order (FR-CUS-12). Every order also carries `orderNumber`
  (`ORD-<YYYY>-<6 digits>`), unique per organization and safe to quote; `reference`
  stays the operator reference (FR-CUS-13).
- `POST /portal/orders` (CSRF): body `{ version, addressId?, customerReference? }`, no
  lines. The order is built from the saved cart, confirmed at placement (there is no
  payment step), and the cart is cleared. The chosen saved site is copied onto the order as
  `customerAddressId` and `deliveryAddress { label, point }`; without an id the default site
  is used, then the account destination. A stale version is
  `409 CART_VERSION_CONFLICT`; an empty cart is `409 CART_EMPTY`; a foreign site id is
  `404 ADDRESS_NOT_FOUND`. `GET /portal/orders`, `GET /portal/orders/:id` return the customer
  view only (stage, progress steps, lines, shipments, timeline). A foreign order id is
  `404 ORDER_NOT_FOUND`, not `403`.
- The portal order detail is the **Track** view (C12): `estimate { at, basis }` where
  `basis` is `service` (transport service time), `requested` (the delivery date the
  customer asked for) or `null`; the latest leg date wins, so a split delivery has one
  estimate. `at: null` means there is no estimate yet and the page says so. `latestAt` is
  the time of the latest milestone (or the cancellation). `view { stage, label, steps,
  delayed, note }` carries the six customer stages with their times and one sentence for
  what happens next; a delayed order names the next step for its stage. `timeline` lists
  the reached milestones only (`Order received`, `Preparing`, `In transit`, `At your local
  hub`, `Out for delivery`, `Delivered`, plus the cancel entry), each once: split parts
  and transfer legs never add a second entry and no internal stage or scan appears.
- `POST /portal/orders/:orderId/cancel` (CSRF, `order.place`): body `{ reasonCode, note? }`
  (C8, C14). `reasonCode` must be one of `ordered_mistake`, `wrong_items`,
  `no_longer_needed`, `duplicate`, `other`; `note` is optional, 500 characters at most. A
  missing or unknown code is `400 REASON_REQUIRED`. The order must belong to the caller's
  account (a foreign id is `404 ORDER_NOT_FOUND`). It calls the same cancel the tower
  uses, so `reserved` units are released with `reservation_release`, stores
  `cancellation { reasonCode, note, by, at }` on the order, and appends a
  `customer.order_cancelled` audit entry with the code and note. An order whose stock has
  left a hub answers `409 ORDER_ALREADY_SHIPPED` with a plain sentence; refund and
  exchange are not part of this route. Answers the customer order detail, whose stage is
  `cancelled`: it carries `cancellation { reasonCode, reasonLabel, note, at }` and its
  `timeline` ends with a `Cancelled: <reasonLabel>` entry (with `note` when given; a
  cancelled order without a stored reason reads `Cancelled`).
- `POST /orders/:orderId/cancel` (tower, CSRF, `order.write`) takes an optional
  `{ reason? }` note and stores it with `reasonCode: 'operator'`. Both order resources
  carry `cancellation { reasonCode, reasonLabel, note, by, at }` (or `null`), so the tower
  queue and detail show why an order stopped without the audit log.
- The operator order resource now includes `customerAddressId`, `deliveryAddress
  { label }`, `orderNumber` and `cancellation`, so the tower reads the site the customer
  chose, both order identities and the cancel reason.
- `403 PORTAL_SCOPE_REQUIRED` when the membership names no customer account;
  `403 CUSTOMER_INACTIVE` when the account is suspended.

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
