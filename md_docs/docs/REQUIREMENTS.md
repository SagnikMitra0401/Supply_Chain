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
