# Product Definition — Supply Chain Control Tower

> Source of truth for product purpose, operational goals, user roles, scope, and what success looks like.

## 1. Product summary

Supply Chain Control Tower is a **map-first, real-time fulfillment and supply operations platform** for logistics organizations. It replaces passive parcel-tracking pages and generic admin dashboards with a dark, high-clarity geospatial command centre where operators monitor stock across a hub network, place and fulfil orders, move goods between hubs, and track shipments, carriers, routes, delays, and exceptions in real time.

The platform answers a question a pure tracking tool cannot: **can we fulfil this order, from where, and at what cost in time and freshness?** It models a supply chain from **production region → major hub → local hub → consumer**, where regions produce different goods at different rates and hubs hold pooled, perishable stock under finite capacity.

The platform operates with two strictly isolated data modes:

- **Live mode:** Real operational shipments and tracking events sourced from carrier APIs, GPS/telematics devices, or authorized operator actions.
- **Simulation mode:** Synthetic shipments and deterministic event streams used for development, demonstrations, QA, and failure/load testing.

Live and simulated records are explicitly labelled in every API payload and UI surface. Simulated data is excluded from live operational views and analytics by default and can never trigger real-world carrier, device, or notification actions.

---

## 2. Product goal and operational questions

The goal of the Control Tower is to let a logistics operator open the workspace and **immediately understand the state of the shipment network, locate and select any shipment, inspect its route and event history, execute permitted operational actions, create shipments with map context, and know whether every piece of data is live, simulated, fresh, or stale — without fighting the interface.**

Specifically, the platform must answer these operational questions at a glance:

1. **Can we fulfil this order, and from where?** (Which hub(s) hold enough available stock, given pooled capacity, and what is the ranking and reason.)
2. **Where is each shipment right now?** (Observed position, location source, and freshness — never a fabricated coordinate.)
3. **Where is it going next?** (Order → hub → consumer, or hub → hub transfer, with planned route geometry and next milestone.)
4. **Is it on schedule?** (Lifecycle status, expected delivery, and delay/exception state.)
5. **What changed recently?** (Chronological, immutable timeline with occurrence time, ingestion time, and source.)
6. **What needs immediate attention?** (Surfaced exceptions, stale observations, stock about to expire, hubs near capacity, and filtered views.)
7. **What is at risk?** (Batches approaching expiry, waste accumulating, a region's production disrupted, stock that will not sell before it spoils.)
8. **What is the likely delivery outcome?** (Reliable, modelled ETA where data supports it; predictive ML in later phases per `AI_ML_ROADMAP.md`.)
9. **Where is operational friction occurring?** (Fill rate, split-order rate, hub stockouts, transfer latency, write-off rate, and carrier/hub performance.)

---

## 3. Users and roles

Access is strictly **organization-scoped** and enforced server-side on every object and command:

- **Platform administrator:** Manages platform-level configuration and organizations; tightly restricted.
- **Organization administrator:** Manages organization members, roles, carriers, hubs, and organization settings.
- **Operations manager:** Monitors network performance, resolves exceptions, assigns/reassigns work, approves allocation and transfer decisions beyond the automated threshold, reads audit trails.
- **Dispatcher:** Places and allocates orders within policy, creates and updates shipments, advances lifecycle statuses, adds operational notes, and assigns carriers.
- **Inventory controller:** Receives stock, records adjustments and write-offs, and resolves return inspections. May be a dispatcher or a separate operator depending on organization size.
- **Viewer / customer service:** Reads authorized shipment status, routes, timelines and stock levels; cannot mutate operational data.
- **Integration identity:** Scoped machine credential for carrier webhooks or telematics adapters.
- **AI advisor (non-human):** A read-only, propose-only assistant behind a feature flag. It is never a principal and never holds a permission of its own; anything it proposes is executed, if at all, by an authorized human's action (ADR 0015).

---

## 4. Map-first product principle

The **map is the primary operational canvas**, occupying the dominant share of the workspace (55–65% width on desktop). It is never a decorative widget behind a metric-card dashboard.

Every shipment and fulfillment workflow is map-contextual:

- **Create / order:** Select or confirm a delivery destination on the map, and preview which hub(s) can serve it and why (distance, available stock, pooled capacity, expiry). Persist through the API.
- **Inspect:** Select a shipment, order leg or hub from the navigation list, a map marker, or a cluster; map, list, and detail rail stay synchronized under filtering.
- **Update & assign:** Advance permitted status transitions, record operational notes, or assign/change a carrier from the selected shipment's geographic context.
- **Allocate & transfer:** When the nearest hub cannot serve an order, show the candidate hubs geographically, split the order across them, and render each hub → hub transfer and hub → consumer delivery leg as a shipment.
- **Stock & spoilage:** Show stock per hub and storage area, flag batches approaching expiry, and surface capacity pressure spatially so an operator sees a hub filling up.
- **Reroute (Phase 3):** Compare current planned route against proposed waypoints geographically before confirming with an audit reason.
- **Exceptions:** Focus the map on the affected shipment or segment, inspect evidence/freshness, and acknowledge or resolve with an audit record.
- **Hubs & geofences:** Represent distribution facilities and their capacity as context layers, distinct from shipment status.

Non-shipment administration (user profile, organization settings, credentials) may use standard forms, provided any operational geography change reflects on the map.

---

## 5. Core capabilities and phased delivery

### Phase 1 — Map-first MVP (closed 2026-12-06)

Functional scope is delivered and verified (217 backend, 239 frontend and 25 browser
assertions observed green on 2026-12-06). **Phase 1 is closed.** The exception surface
(gap 26) was built rather than deferred — acknowledge/resolve commands with an audited
detail-rail panel — and gap 25 is a standing contract guard rather than a defect. See
`ROADMAP.md` for the exit criteria and the close-out evidence.

1. Cookie-session authentication, CSRF protection, and organization-scoped RBAC.
2. Shipment, carrier, and hub domain models with geospatial and uniqueness indexes.
3. Map-first three-pane operations console (navigation list, dominant map, structured detail rail).
4. Map-driven shipment creation, carrier assignment, guarded status transitions, operational notes, and audit trail.
5. Combined search, filtering, viewport-bounded map queries, and screen-space clustering.
6. Aggregation-backed analytics (`shipmentCountsByStatus`, `shipmentThroughputByDay`) in a non-intrusive collapsible strip/drawer.
7. Explicit live/simulation isolation and honest fetch/readiness telemetry (distinguishing API, database, real-time push, and last sync).

### Phase 2 — Event pipeline & real-time delivery

- Canonical immutable event schema, idempotency keys, and late/out-of-order protection — **built to the fulfillment vocabulary from the start** (`EVENT_PIPELINE.md`), not shipment-only.
- Transactional outbox (MongoDB) with an at-least-once relay; Redis/BullMQ is optional and not required for correctness (ADR 0017/0018).
- Authorized Socket.IO rooms with cursor/sequence-based reconnect and resync.

### Phase 3 — Fulfillment domain (ADRs 0011, 0012, 0014)

- Product catalogue, batches with expiry and serials, and the inventory movement ledger.
- Orders, order lines, allocations with split support, reservations, and pooled capacity per storage area.
- Multi-leg shipments (`transfer`, `delivery`, `return`) with FEFO allocation and write-off tracking. **Built:** catalogue, ledger, receipts/write-offs, stock reads, orders, split allocation, reservations, per-allocation delivery legs and hub-to-hub transfer legs with a receive gate.
- Fulfillment analytics: fill rate, split-order rate, stockout rate, write-off rate. Still Phase 3.6/4.

### Phase 3.5 — Network zones, transport and order journey (ADR 0020–0022)

**Built 2026-12-06:** geographic zones (one major, many minors, satellites for small
regions), network-aware allocation by hub role and coverage, an organization-owned
transport-service catalogue with per-order service level, and a derived order journey
(stages, percent, legs, source hubs, destination zone, ETA basis) in the Network and
Orders views.

**Built 2026-12-07 (workstream N5):** hub-to-hub transfer execution. Dispatch plans the
hub chain per allocation (`orderLegPlans`), creates the first hop, and
`POST /shipments/:id/receive` books the goods into the receiving hub's storage area with
`transfer_in` before releasing the customer leg; a second receipt is refused.

**Built 2026-12-12 (workstream N7a):** optional zone boundary polygons. A zone can carry
one closed GeoJSON `Polygon`; the destination zone is decided by containment when the
zone has a boundary and a major, the nearest major stays the fallback, and the plan and
journey report `zoneBasis` (`boundary | nearestMajor`). Overlapping boundaries are
refused when written.

**Built 2026-12-12 (workstream N7b):** hierarchy-only replenishment suggestions. The
Inventory tab reads the destination hub's shortfall against the product reorder point and
the only legal source (a zone's major for a minor, the parent major for a satellite), capped
by source stock and one vehicle. Nothing is stored and no transfer is created.

**Built 2026-12-12 (workstream N7c):** satellite exceptions in analytics. The network
endpoint groups exception and delayed legs per satellite and parent major and reports
`coverage.hubsWithoutParent`; the analytics drawer shows the section.

**Built 2026-12-16 (inventory network I1):** the Stock tab reads the whole network:
hubs grouped by network zone with on hand, available, low lines and units in transit, a
product × hub matrix, and the recent ledger movements of the selected hub. Every figure
is folded from the ledger and scoped to the requested mode. The next inventory-network
slices (replenishment transfer execution, per-hub stock policy, zone supply plan) are
planned in `WORKSTREAM_INVENTORY_NETWORK.md`.

**Built 2026-12-16 (inventory network I2, ADR 0026):** stock transfers execute
replenishment. A transfer moves one product along the hub hierarchy (major → own minor
or satellite, minor/satellite → own major, major → major across zones; longer routes are
an ordered hop chain). The first hop leaves at creation with `transfer_out` from FEFO
batches and real `transfer` shipment legs (split by service capacity and shown on the
Shipments map and list); the receive gate books `transfer_in`, checks pooled capacity at
the destination and releases the next hop. The Stock tab sends from a replenishment
suggestion or manually and receives each open leg. The remaining inventory-network
slices (per-hub stock policy, zone supply plan, inter-zone balancing) are planned in
`WORKSTREAM_INVENTORY_NETWORK.md`.

**Not built:** returns — the last open Phase 3 item, described in
`WORKSTREAM_PHASE3_5_NETWORK.md`.

### Phase 4 — Supply simulation & reliability (ADR 0013)

- Production sites with seasonal rates and disruption events.
- Replenishment policy (reorder point → proposed transfer/production → approval).
- Named simulation scenarios with start, pause, resume, speed, step, and stop on one accelerated clock.
- Route legs, hub hand-offs, and deterministic replay; failure drills and load baselines.

### Phase 5 — Real integrations & security hardening

- Carrier/GPS provider adapters behind normalized interfaces.
- Security checklist completion, retention and privacy workflows, runbooks.

### Phase 6 — Intelligence (deterministic-first, ADR 0015)

- Forecasting, spoilage-risk prediction and ranking; the read-only AI advisor behind a flag.
- ML only when it beats a baseline on real history; never on the mutation path.

### Phase 7 — Scale & high availability

- Multi-instance horizontal scaling only when measured load requires it.

---

## 6. Out of scope for early releases

Boundaries for fulfillment are decided in ADR 0011. In short: quantity and
movement are in scope; warehouse labour and money are not.

- **Warehouse operations**: bin locations, pick waves, put-away, cycle counts,
  labour management and supplier purchase-order workflow. (Fulfillment inventory —
  available-to-promise per hub, reservations, transfers, receipts — _is_ in scope.)
- **Money**: pricing, invoicing, payments, refunds and credit notes. Returns settle
  as replacement, exchange or denial (ADR 0011, ADR 0014).
- Full ERP, customs brokerage, or a general WMS/ERP replacement.
- Machine-level factory scheduling (work centres, shifts, finite-capacity
  scheduling). Production is modelled as regional capacity and lead time (ADR 0013).
- Unrestricted public tracking pages without organization authorization.
- Driver surveillance unrelated to documented shipment operations.
- Autonomous route, allocation or carrier mutations without human approval or a
  deterministic rule.
- ML or LLM output on the critical mutation path (ADR 0015).
- Microservices, Kafka, Kubernetes, or TypeScript migration without an explicit ADR.
- Claims of SOC 2, ISO 27001, GDPR, or DPDP compliance certification.

---

## 7. Success criteria

The Control Tower succeeds when:

1. An operator can locate, inspect, create, and update shipments in map context with synchronized list/map/detail state.
2. Every shipment without a valid coordinate is listed honestly as unavailable — never plotted at an invented point.
3. Live, simulated, fresh, aging, stale, and unavailable states are unmistakable at a glance without relying on colour alone.
4. Connection telemetry honestly distinguishes API availability, database readiness, real-time push state, and last sync time.
5. Analytics trace directly to named MongoDB aggregation pipelines with explicit range, timezone, mode, and freshness metadata.
6. Cross-tenant isolation, server-side permissions, duplicate-event idempotency, and audit logging hold under automated verification.
7. An operator can place an order that needs stock from two hubs, see why those hubs were chosen, watch the transfer and delivery legs on the map, and receive a split fulfillment without manual reconciliation.
8. Every stock figure is reconstructable from the movement ledger, and a hub's pooled capacity is never exceeded by an allocation, transfer or receipt.
9. Batch expiry, FEFO dispatch and write-off are enforced, and spoilage is visible as a measured loss rather than a silent disappearance.
10. The system behaves identically on an accelerated clock and on real time, so a demo and a deployment are the same code.

---

## 8. Product language

Use precise operational terms consistently across UI, API, and docs:

- **Shipment:** A transport record — one leg of movement. Kinds: `transfer`, `delivery`, `return`.
- **Order:** The fulfillment aggregate: one destination, one requested window, one or more product lines.
- **Allocation:** The decision that a quantity of a product line is served from a specific hub and batch. An order line may have several allocations.
- **Tracking event:** An observed lifecycle or location update.
- **Carrier:** The organization transporting the shipment.
- **Vehicle:** Only when an actual vehicle or device identity exists.
- **Hub:** A warehouse, port, or distribution facility. A hub has a **tier** (`major` feeds local hubs; `local` serves consumers) and one or more **storage areas**.
- **Storage area:** A physically separate storage area within a hub (for example ambient, cold, hazardous). Capacity is pooled per storage area, not per product. A storage area is organization-owned and several hubs can join it (ADR 0019).
- **Network zone:** A geographic grouping of hubs (ADR 0020), with a major hub and its minors or satellites. "Zone" alone means this geographic zone.
- **Batch:** A quantity of a product received together, carrying an expiry where the product has shelf life and serials where it is serialised.
- **Available-to-promise (ATP):** `onHand − reserved − allocated` for a batch, product or storage area.
- **Movement:** An immutable ledger entry recording a receipt, reservation, transfer, dispatch, return, adjustment or write-off.
- **Write-off:** A movement recording loss to expiry, damage or obsolescence.
- **Production site:** A regional source of goods with a per-product weekly capacity and lead time.
- **Replenishment:** The policy and proposal that moves stock from production or a major hub to where demand will be.
- **Exception:** An operational condition requiring attention (late, stalled, route deviation, failed delivery, capacity breach, imminent expiry).
