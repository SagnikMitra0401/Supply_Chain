# Requirements

## 1. Functional requirements

IDs are stable references for issues and tests.

### Identity and tenancy
- FR-ID-01: Users can authenticate and end their session.
- FR-ID-02: Every user belongs to one or more organizations, subject to the chosen membership model.
- FR-ID-03: Roles and permissions are enforced server-side.
- FR-ID-04: A user cannot read or mutate another organization's shipment, event, carrier or hub.
- FR-ID-05: Sensitive administrative actions are audit logged.

### Shipment operations
- FR-SH-01: An authorized dispatcher can create a shipment with origin, destination, carrier (optional at creation), expected delivery window and reference.
- FR-SH-02: Shipment creation must select or confirm geographic origin and destination on the map.
- FR-SH-03: An authorized user can inspect a shipment by selecting its marker, route or linked result.
- FR-SH-04: An authorized user can assign/reassign a carrier from a selected shipment context.
- FR-SH-05: An authorized user can update a shipment only through valid domain commands/state transitions.
- FR-SH-06: Shipment event history is visible chronologically and includes event time, received time, source and location when available.
- FR-SH-07: Unknown, stale, estimated, scanned and GPS-derived locations are visually distinguishable.
- FR-SH-08: A shipment with no location must not be plotted at a fabricated default coordinate.
- FR-SH-09: A shipment declares its `kind` (`transfer`, `delivery`, `return`) and, where applicable, its `orderId`, `fromHubId` and `toHubId` (ADR 0012).

### Fulfillment: catalogue, stock and orders
- FR-FUL-01: An authorized user can maintain a product catalogue with SKU, unit, storage zone, shelf life and whether the product is serialised.
- FR-FUL-02: Stock is recorded only as immutable movements; on-hand, reserved and available quantities are derived from them (ADR 0011).
- FR-FUL-03: A batch records its hub, zone, product, quantity, and, where applicable, lot code, serial code and expiry.
- FR-FUL-04: Stock levels are never stored as an editable bare counter; any cached projection is rebuildable and reconciled against the ledger.
- FR-FUL-05: A user with the inventory permission can record a receipt, adjustment or write-off, each producing a movement with an actor and reason.
- FR-FUL-06: A movement that would make available quantity negative is rejected.
- FR-FUL-07: An authorized user can place an order with a destination and one or more product lines and a requested delivery window.
- FR-FUL-08: An authorized user can allocate an order line to a hub and batch, consuming a reservation.

### Fulfillment: allocation, capacity and dispatch
- FR-FUL-09: When the nearest hub cannot serve a line, the system evaluates other hubs and ranks candidates by distance, available stock, pooled capacity and batch freshness, and records the reason for the choice.
- FR-FUL-10: An order line may be split across several hubs, producing several allocations and several transfer/delivery legs (ADR 0012).
- FR-FUL-11: Pooled capacity is enforced per hub zone: an allocation, transfer or receipt that would exceed a zone's capacity is rejected or partially filled, never silently truncated (ADR 0014).
- FR-FUL-12: Reservation is atomic; two concurrent requests cannot both reserve the last available unit.
- FR-FUL-13: Abandoned reservations expire and release their stock after a configured timeout.
- FR-FUL-14: Dispatch selects batches by FEFO for perishable products.
- FR-FUL-15: A batch past its expiry is not allocatable and must be written off before it can leave the ledger.

### Fulfillment: reverse logistics
- FR-FUL-16: A return request produces an RMA with a structured reason code and a policy window captured at authorisation.
- FR-FUL-17: Returning goods are received into quarantine, not available stock, and only become available after a recorded inspection and disposition.
- FR-FUL-18: A return resolves to return (restock or write-off), exchange (a replacement fulfillment), or denial with a permanent close reason; there is no monetary refund.
- FR-FUL-19: Inspection outcome (`saleable`, `repairable`, `scrap`) and disposition are recorded with the inspector and time.

### Fulfillment: supply and replenishment
- FR-FUL-20: A production site declares its region and a per-product weekly capacity and lead time.
- FR-FUL-21: Production rate is time-varying through seasonal factors and explicit disruption/recovery events, and every rate change records its reason (ADR 0013).
- FR-FUL-22: A reorder policy per hub and product proposes replenishment from production or a major hub when stock falls below the reorder point.
- FR-FUL-23: Replenishment proposals use a straight-through policy: within-threshold requests are automated and sampled for later review; others require approval with a recommendation drawn from similar past cases (ADR 0015).
- FR-FUL-24: The replenishment engine reads a single clock that supports an acceleration factor; real time is factor 1 (ADR 0013).
- FR-FUL-25 (I1): The network stock overview returns every hub grouped by network zone with on-hand, available, low-line count and in-transit units, plus each product's stock per hub. A line is low only when the hub holds the product in that mode and its available stock is below the product reorder point. Hubs outside a zone are listed separately. Every number is folded from the ledger and mode-scoped.
- FR-FUL-26 (I1): A hub's stock read exposes its recent ledger movements, newest first, with type, quantity, product, storage area and batch; the read never changes stock and never crosses organizations.
- FR-FUL-27 (I2, ADR 0026): A stock transfer moves one product between two hubs along the hierarchy edges only: major ↔ major across zones, major ↔ own-zone minor or its own satellite, minor or satellite → its own or parent major. A route that needs several edges is planned as an ordered hop chain and created one hop at a time; the same hub or a hub outside the hierarchy is refused.
- FR-FUL-28 (I2, ADR 0026): The first hop leaves the source at creation: `transfer_out` is written from the source's FEFO batches and one `transfer` shipment leg per vehicle load is created in one transaction, so `available` never goes negative even under concurrent transfers. Each receiving hub must be attached to a storage area; pooled capacity is checked at receipt (`ZONE_CAPACITY_EXCEEDED`); a transfer is completed only by the receive gate, a split hop releases the next hop only after its last part, and a second receipt is refused. Every read, write and movement is mode-scoped, so simulation transfers never touch live stock or the live overview.
- FR-FUL-29 (I2, ADR 0026): A stock transfer leg appears on the Shipments map and list with its transfer reference, and the generic status route cannot complete or cancel it. The Stock tab offers Send transfer from a replenishment suggestion with product, hubs and quantity pre-filled, or New transfer for a manual move; it lists the transfers touching the selected hub and receives each open leg part by part.

### Network zones and the hub hierarchy (ADR 0020)

- FR-NET-01: A geographic zone is organization-owned and named; it has an optional delivery extent (`maxDeliveryRadiusKm`) and never carries storage capacity.
- FR-NET-02: Every zone has exactly one major hub; a second major promotion in the same zone is refused with a named error.
- FR-NET-03: A zone cannot receive minor hubs until it has a major hub.
- FR-NET-04: A minor hub belongs to exactly one zone; a hub can belong to at most one zone.
- FR-NET-05: A satellite hub has no zone of its own and reports to exactly one major hub; a satellite cannot parent another hub.
- FR-NET-06: A zone's only major cannot be moved or demoted while the zone still has minor or satellite hubs.
- FR-NET-07: A minor or satellite delivers only inside its configured coverage radius; a major remains eligible across zones. A minor or satellite outside that radius may still source the stock when its zone major (or a satellite's parent major) can receive a transfer — the reason says `outside coverage, routed through <major>` — and the last mile comes from a hub that covers the destination (N8).
- FR-NET-08: The network read returns each zone's major, minors, satellites and every unassigned hub, plus an estimated area from the extent.
- FR-NET-09: The application never creates hubs automatically; the coverage/hub-count estimate is advisory.

### Transport services (ADR 0021)

- FR-TSP-01: An organization can define transport services with a code unique per organization, mode, service level, transit hours, optional per-leg capacity and active flag.
- FR-TSP-02: An order carries a service level (`standard | express | scheduled`) and may pin one active service; a mismatched service level is rejected.
- FR-TSP-03: Dispatch copies the service level and pinned service onto every leg.
- FR-TSP-04: A leg's promised time is the customer's requested window when present, otherwise dispatch plus the service's transit hours, otherwise none; the journey states which basis was used.
- FR-TSP-05: A service's capacity is enforced (workstream N4): a hop larger than `capacityUnits` leaves as `ceil(quantity / capacity)` legs whose quantities sum to the hop, the ledger records one movement per part, and the hop (and its next hop) waits for every part.
- FR-TSP-06: A transport leg is documented as `part i/n` with its own quantity and its own reference, so an operator can tell a split vehicle from a second hop.
- FR-JRN-10: A hop is received only when every part has arrived; a partial hop keeps the plan row `created` and releases nothing.
- FR-JRN-11: An order is labelled by its journey stage; the stored status (`fulfilled` = every line has left its hub) is shown only as a note and never as the order's state, so no order reads "fulfilled" while it sits at a hub.
- FR-JRN-12: A transfer leg cannot be completed or cancelled through the shipment status route — receipt is the only completion, and cancellation after departure is refused — so a journey can never reach `at_hub` without the stock being booked in.

### Order journey and progress (ADR 0022)

- FR-JRN-01: Order progress is derived from allocations and legs and is never a stored counter.
- FR-JRN-02: Stages are `placed → allocated → dispatched → in_transit → at_hub → delivered`, plus `cancelled`; `at_hub` appears only when a transfer leg exists.
- FR-JRN-03: A dispatched order is not shown as delivered; `delivered` requires every delivery leg to be delivered.
- FR-JRN-04: The journey lists each leg with kind, status, origin hub, destination hub or customer, promised time and delivered time.
- FR-JRN-05: The journey names the source hubs with their roles and the destination zone with its major.
- FR-JRN-06: The order list exposes a stage and percent summary computed by the same derivation.
- FR-JRN-07: A transfer leg is backed by `transfer_out` at the origin and `transfer_in` at the receiving hub; the follow-on customer leg is created by the receipt and never before it, and a second receipt is refused (workstream N5).
- FR-JRN-08: A hub receives a transfer only into a storage area attached to it; planning refuses a route that would require inventing one, and the plan records every hop before any leg exists.
- FR-JRN-13: A hub-to-hub transfer can be received from the Shipments detail panel as well as from the order journey; both call the same receive gate, and the panel reports whether the hop is complete or parts are still in transit.
- FR-JRN-14: The order queue and the order detail name each hub with its geographic network zone through one shared mapping, so staff read a cross-zone order the same way in bulk and in a single order; a storage zone never supplies that name, and a leg without a destination hub reads `→ customer`. The queue line reads the open leg, so it states where the order is now, not only where it started; when the network read fails the queue still names the hubs and says the zones are missing.
- FR-JRN-15: `GET /orders/:id/route-plan` returns the planned hop chain of the order's
  active allocations from the same planner dispatch uses, with each hop's hub, zone, role,
  kind and status (`planned|active|received|delivered`). It is a read: it creates no plan
  row and no leg, and it is available before dispatch.
- FR-JRN-09: Each leg carries its plan position (`hopIndex`/`hopCount`) and the zone name of the hubs it touches, so a cross-zone hand-off is documented on the order itself; `eta` falls back to the open transfer leg's promise (`basis: 'transfer'`) instead of reporting no ETA while a leg has one.

### Requests and decisions (straight-through processing)
- FR-STP-01: The system classifies each request type against an organization policy that defines eligibility, thresholds and sampling.
- FR-STP-02: A request that satisfies its policy is auto-approved end to end and logged; one that does not is routed to an available user.
- FR-STP-03: Every routed or escalated request carries an actionable reason code, never free text alone.
- FR-STP-04: An escalated request shows a recommendation derived from similar previously resolved cases; the human decision is recorded and auditable.
- FR-STP-05: A configurable sample of auto-approved requests is queued for later review to detect drift.


### Map and interaction
- FR-MAP-01: The map is the primary operational workspace.
- FR-MAP-02: Selecting a shipment on the map selects the same shipment in the linked list/panel and vice versa.
- FR-MAP-03: Shipment create, assign, reroute, exception handling and simulation actions have explicit map context.
- FR-MAP-04: The map supports clustering or another strategy for dense marker sets.
- FR-MAP-05: Filters include status, carrier, time range, exception and data mode.
- FR-MAP-06: Map legend explains status, freshness and location-source semantics.
- FR-MAP-07: Geospatial queries use indexed location data where appropriate.
- FR-MAP-08: Map remains usable with keyboard-accessible controls and a non-map accessible representation of essential information.

### Real-time
- FR-RT-01: Authorized clients receive relevant shipment updates without page refresh.
- FR-RT-02: A client can subscribe only to shipments/organizations it is authorized to access.
- FR-RT-03: Client reconnect uses last-seen event cursor/sequence to recover missed events.
- FR-RT-04: Repeated delivery of the same event does not create duplicate logical state changes.
- FR-RT-05: Late/out-of-order events do not overwrite newer valid shipment state.
- FR-RT-06: Clients show connection state and last update time.
- FR-RT-07: Server enforces message size, rate and subscription limits.

### Simulation
- FR-SIM-01: An authorized user can create a named simulation scenario.
- FR-SIM-02: Scenario controls include start, pause, resume, speed, step and stop.
- FR-SIM-03: Scenario can generate shipment events and coordinate movement.
- FR-SIM-04: Simulated entities are visibly labelled and visually distinct from live entities.
- FR-SIM-05: Simulation events use the same validation and processing path as live events where possible.
- FR-SIM-06: Simulation cannot invoke real-world carrier/device actions.
- FR-SIM-07: Analytics exclude simulation by default.
- FR-SIM-08: Simulation can produce deterministic scenarios using a stored seed/configuration for repeatable tests.

### Analytics
- FR-AN-01: Dashboard shows shipment counts by lifecycle status.
- FR-AN-02: Dashboard shows on-time, delayed and exception counts/rates.
- FR-AN-03: Dashboard supports time-range and carrier filtering.
- FR-AN-04: Dashboard shows shipment throughput over time.
- FR-AN-05: Dashboard shows carrier and hub performance where sufficient data exists.
- FR-AN-06: Analytics are powered by documented MongoDB aggregation pipelines.
- FR-AN-07: Expensive aggregates may be precomputed, with freshness metadata.
- FR-AN-08: Every chart identifies its date range, timezone and data mode.
- FR-AN-09: Fulfillment analytics show order fill rate, split-order rate, stockout rate, hub-zone utilisation and write-off rate.
- FR-AN-10: The dashboard shows hub-to-hub transfer volume per hub pair and the network coverage gaps (hubs without a zone, zones without a major), counted from transfer legs only and scoped to the active organization.
- FR-AN-10: Wastage (write-off) is reported by product, hub and region as a first-class supply/demand signal.

### Integrations
- FR-INT-01: External carrier/GPS integrations are implemented behind provider adapters.
- FR-INT-02: Each integration has scoped credentials, health state and last-success timestamp.
- FR-INT-03: Inbound payloads are authenticated where provider capability permits and validated regardless.
- FR-INT-04: Provider status codes are normalized into internal canonical event types.
- FR-INT-05: Integration failures are observable and retryable without duplicating logical events.

## 2. Non-functional requirements

- NFR-SEC-01: TLS is required for deployed traffic.
- NFR-SEC-02: Secrets are stored outside source control and frontend bundles.
- NFR-SEC-03: Authorization is organization-scoped and object-level.
- NFR-SEC-04: Passwords are hashed with a modern password-hashing algorithm; never reversible encryption.
- NFR-SEC-05: Security-relevant actions produce tamper-resistant-enough audit records for the project's threat model.
- NFR-PRIV-01: Collect only personal data required for defined logistics purposes.
- NFR-PRIV-02: Retention and deletion rules are documented and implemented.
- NFR-REL-01: Event processing is idempotent and supports retry/replay.
- NFR-REL-02: A worker crash cannot silently discard an event already accepted as durable.
- NFR-REL-03: API and worker can restart without relying on in-memory business state.
- NFR-PERF-01: Initial performance targets are measured under a documented test profile, not guessed from local development.
- NFR-OBS-01: Requests and event processing carry correlation/trace identifiers.
- NFR-OBS-02: Queue depth, processing latency, failures and WebSocket health are observable.
- NFR-ACC-01: Essential operations are keyboard accessible and have non-map alternatives.
- NFR-MAINT-01: Domain logic is separated from transport, persistence and provider adapters.
- NFR-INT-01: Stock figures are reconstructable from the movement ledger; any projection can be rebuilt and reconciled.
- NFR-INT-02: Reservation and capacity checks are atomic and correct under concurrent requests.
- NFR-AI-01: No ML or LLM output may mutate fulfillment state directly; models advise and deterministic code decides (ADR 0015).
- NFR-AI-02: Any external AI service is behind a feature flag with a budget cap, a kill switch and graceful degradation.

## 3. Initial measurable acceptance targets

These are engineering targets for test environments, not production SLAs:
- No duplicate logical event when the same event is submitted repeatedly.
- No unauthorized cross-organization access in automated authorization tests.
- A disconnected client can recover events from its last acknowledged cursor.
- A worker restart does not lose committed outbox records.
- A 30-minute simulation can run without unbounded memory growth.
- Map selection and list selection remain synchronized under filtering.
- Every chart can be traced to a named aggregation pipeline and tested fixture.
- Load tests report throughput, p50/p95/p99 latency, error rate and environment details.

Numeric throughput/latency targets must be agreed after a baseline test on the actual free/paid deployment profile.

## Customer portal and order acceptance (ADR 0023)

- FR-CUS-01: A customer account is organization-owned and code-unique; it holds a name,
  contacts and an optional default delivery destination, and grants no permission alone.
- FR-CUS-02: A portal user is a membership with role `customer` and one
  `customerAccountId`. It holds `order.place` and `portal.read` only, and every portal
  read is filtered by that account on the server.
- FR-CUS-03: A portal order is created `pending` with `placedVia: 'portal'`; an operator
  places orders `accepted`. Accept runs the allocation; decline needs a reason and
  cancels the request. A second decision is a conflict, not a silent success.
- FR-CUS-04: One sourcing rule answers the preview and the allocation. The preview writes
  nothing, names its basis (`coverage` or `nearestMajor`), and returns no promise when it
  cannot cover every line.
- FR-CUS-05: A portal response never contains a hub name, storage area, batch id, raw
  stock quantity or internal error code. Availability is a band; the promise is an
  estimate; another customer's order id is 404.
- FR-CUS-07: One cart per customer account holds item, quantity and the product's unit.
  A save replaces every line atomically and increments a version; a save carrying an older
  version changes nothing and returns the current cart, so two open tabs cannot lose an
  edit.
- FR-CUS-08: Checkout reads the stored cart, never the browser's copy, and clears it after
  the order is created. Every cart save and every order from a cart is audit logged with
  the version it consumed.
- FR-CUS-09: There is no payment step: a placed portal order is confirmed at placement.
  Refund and exchange are out of scope for this release.
- FR-CUS-10: A customer can cancel an order that has not left a hub (C8). The reason is
  required and audited, reserved units are released through the same cancel the tower
  uses, and a dispatched order answers `409 ORDER_ALREADY_SHIPPED` with a plain sentence.
  Another customer's order is `404`, never `403`. The reason is a code from a fixed list
  (`ordered_mistake`, `wrong_items`, `no_longer_needed`, `duplicate`, `other`) plus an
  optional note, stored on the order as `cancellation { reasonCode, note, by, at }` (C14),
  so the tower reads it without the audit log. The portal shows it in the order timeline
  and says before and after the cancel that the held stock is released and nothing is
  charged.
- FR-CUS-11: A customer account keeps a saved list of delivery sites (label, point,
  contact, one default). The portal lists them without a point, prices the catalogue and the
  preview for the chosen site by `addressId` (never a point from the browser), and checkout
  copies the chosen site onto the order as `customerAddressId` and
  `deliveryAddress { label, point }`. A foreign site id is `404 ADDRESS_NOT_FOUND`; an empty
  list falls back to the account destination, and a raw `destination` in a portal preview is
  `400 ADDRESS_SELECTION_REQUIRED`. The default site and the account destination are kept
  equal, so the tower reads the same address the customer chose.
- FR-CUS-12: A customer can fill the cart again from a past order. The cart is rebuilt
  from the order's product ids at the version the portal last read; an item the catalogue
  no longer lists is left out and named in the notice, and nothing is placed without a
  second confirmation. The site of the past order is kept when it is still saved.
- FR-CUS-13: Every order has a customer-facing `orderNumber` (`ORD-<YYYY>-<6 digits>`),
  unique per organization and never reused. It is shown on the portal order list, the
  detail, the confirmation and the cancel and reorder notices, and the tower shows it next
  to the operator reference. The internal id stays out of the customer's view. The number
  is indexed for a later search.
- FR-CUS-14: One **Track** view per order states the latest customer stage, what happens
  next, the estimate and its basis, and a timeline of meaningful milestones only. A delayed
  order says the next step; a missing estimate says so. An open order refreshes every 30 s
  while the tab is visible.
- FR-CUS-15: A customer can open one help thread on an order with a reason and a message,
  read the team's replies, see whether they were read, and close the thread. The tower reads
  and answers the same thread in a support queue with unread counts. A foreign order or
  thread is `404`, and the customer thread never carries a hub, stock figure or internal
  code.
- FR-CUS-06: The customer sees one of six stages (received, preparing, in transit, at
  local hub, out for delivery, delivered) plus a delayed overlay that states the next
  step. The mapping is derived from the journey, never stored as a second status.
