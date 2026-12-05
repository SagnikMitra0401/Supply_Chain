# Product Definition — Supply Chain Control Tower

> Source of truth for product purpose, operational goals, user roles, scope, and what success looks like.

## 1. Product summary

Supply Chain Control Tower is a **map-first, real-time shipment visibility and operations platform** for logistics organizations. It replaces passive parcel-tracking pages and generic admin dashboards with a dark, high-clarity geospatial command centre where operators monitor shipments, carriers, hubs, routes, delays, and exceptions in real time.

The platform operates with two strictly isolated data modes:

- **Live mode:** Real operational shipments and tracking events sourced from carrier APIs, GPS/telematics devices, or authorized operator actions.
- **Simulation mode:** Synthetic shipments and deterministic event streams used for development, demonstrations, QA, and failure/load testing.

Live and simulated records are explicitly labelled in every API payload and UI surface. Simulated data is excluded from live operational views and analytics by default and can never trigger real-world carrier, device, or notification actions.

---

## 2. Product goal and operational questions

The goal of the Control Tower is to let a logistics operator open the workspace and **immediately understand the state of the shipment network, locate and select any shipment, inspect its route and event history, execute permitted operational actions, create shipments with map context, and know whether every piece of data is live, simulated, fresh, or stale — without fighting the interface.**

Specifically, the platform must answer seven operational questions at a glance:

1. **Where is each shipment right now?** (Observed position, location source, and freshness — never a fabricated coordinate.)
2. **Where is it going next?** (Origin, destination, planned route geometry, and next milestone/hub.)
3. **Is it on schedule?** (Lifecycle status, expected delivery, and delay/exception state.)
4. **What changed recently?** (Chronological, immutable tracking timeline with occurrence time, ingestion time, and source.)
5. **Which shipments need immediate attention?** (Surfaced exceptions, stale observations, and filtered views.)
6. **What is the likely delivery outcome?** (Reliable ETA where data supports it; predictive ETA in later phases.)
7. **Where is operational friction occurring?** (Aggregation-backed throughput, status distribution, and carrier/hub performance.)

---

## 3. Users and roles

Access is strictly **organization-scoped** and enforced server-side on every object and command:

- **Platform administrator:** Manages platform-level configuration and organizations; tightly restricted.
- **Organization administrator:** Manages organization members, roles, carriers, hubs, and organization settings.
- **Operations manager:** Monitors network performance, resolves exceptions, assigns/reassings work, and reads audit trails.
- **Dispatcher:** Creates and updates shipments, advances lifecycle statuses, adds operational notes, and assigns carriers.
- **Viewer / customer service:** Reads authorized shipment status, routes, and timelines; cannot mutate operational data.
- **Integration identity:** Scoped machine credential for carrier webhooks or telematics adapters.

---

## 4. Map-first product principle

The **map is the primary operational canvas**, occupying the dominant share of the workspace (55–65% width on desktop). It is never a decorative widget behind a metric-card dashboard.

Every shipment workflow is map-contextual:

- **Create:** Select or confirm geographic origin and destination directly on the map (or via search), preview the route, and persist through the API.
- **Inspect:** Select a shipment from the navigation list, a map marker, or a cluster; map, list, and detail rail stay synchronized under filtering.
- **Update & assign:** Advance permitted status transitions, record operational notes, or assign/change a carrier from the selected shipment's geographic context.
- **Reroute (Phase 3):** Compare current planned route against proposed waypoints geographically before confirming with an audit reason.
- **Exceptions:** Focus the map on the affected shipment or segment, inspect evidence/freshness, and acknowledge or resolve with an audit record.
- **Hubs & geofences:** Represent distribution facilities spatially as neutral context layers, distinct from shipment status.

Non-shipment administration (user profile, organization settings, credentials) may use standard forms, provided any operational geography change reflects on the map.

---

## 5. Core capabilities and phased delivery

### Phase 1 — Map-first MVP (current)
1. Cookie-session authentication, CSRF protection, and organization-scoped RBAC.
2. Shipment, carrier, and hub domain models with geospatial and uniqueness indexes.
3. Map-first three-pane operations console (navigation list, dominant map, structured detail rail).
4. Map-driven shipment creation, carrier assignment, guarded status transitions, operational notes, and audit trail.
5. Combined search, filtering, viewport-bounded map queries, and screen-space clustering.
6. Aggregation-backed analytics (`shipmentCountsByStatus`, `shipmentThroughputByDay`) in a non-intrusive collapsible strip/drawer.
7. Explicit live/simulation isolation and honest fetch/readiness telemetry (distinguishing API, database, real-time push, and last sync).

### Phase 2 — Event pipeline & real-time delivery
- Canonical immutable event schema, idempotency keys, and late/out-of-order protection.
- Transactional outbox + BullMQ worker on Redis.
- Authorized Socket.IO rooms with cursor/sequence-based reconnect and resync.

### Phase 3 — Simulation & reliability
- Named simulation scenarios with start, pause, resume, speed, step, and stop controls.
- Route legs, hub hand-offs, and deterministic replay without touching live integrations.
- Failure drills, dead-letter handling, and load-test baselines.

### Phase 4–6 — Real integrations, intelligence & scale
- Carrier/GPS provider adapters behind normalized interfaces.
- Predictive ETA, anomaly detection, and risk scoring behind feature flags.
- Multi-instance horizontal scaling only when measured load requires it.

---

## 6. Out of scope for early releases

- Full ERP, billing, invoicing, customs brokerage, or WMS replacement.
- Unrestricted public tracking pages without organization authorization.
- Driver surveillance unrelated to documented shipment operations.
- Autonomous route/carrier mutations without human approval.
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

---

## 8. Product language

Use precise operational terms consistently across UI, API, and docs:

- **Shipment:** The tracked consignment.
- **Tracking event:** An observed lifecycle or location update.
- **Carrier:** The organization transporting the shipment.
- **Vehicle:** Only when an actual vehicle or device identity exists.
- **Hub:** A warehouse, port, or distribution facility.
- **Exception:** An operational condition requiring attention (late, stalled, route deviation, failed delivery).
