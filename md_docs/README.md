# Supply Chain Control Tower

> Project blueprint and AI-agent operating manual. This repository is the source of truth for product intent, architecture, design constraints, security, and delivery decisions.

## Start here

1. Read [`PROJECT.md`](PROJECT.md) for the product definition and scope.
2. Read [`REQUIREMENTS.md`](docs/REQUIREMENTS.md) for testable functional and non-functional requirements.
3. Read [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) before changing system structure.
4. Read [`MAP_UX.md`](docs/MAP_UX.md) before implementing any shipment workflow.
5. Read [`AGENT_RULES.md`](AGENT_RULES.md) before asking an AI coding agent to edit code.
6. Read [`ROADMAP.md`](docs/ROADMAP.md) and implement only the current phase.

## Documentation map

| File | Owns |
|---|---|
| `PROJECT.md` | Product purpose, users, goals, scope and success definition |
| `AGENT_RULES.md` | Mandatory instructions for AI coding agents and contributors |
| `WORKSTREAM.md` | Phase 1 M8 workstream plan and file-ownership rules (historical) |
| `WORKSTREAM_PHASE2.md` | Phase 1 close-out (batch 2) workstream plan (historical) |
| `WORKSTREAM_PHASE2_EVENTS.md` | Earlier Phase 2 planning (historical; transport/queue decisions superseded) |
| `WORKSTREAM_PHASE2_BUILD.md` | Phase 2 build plan, frozen contracts and lane ownership (delivered) |
| `WORKSTREAM_PHASE3_BUILD.md` | Phase 3 fulfillment build plan (N1–N3 delivered; remaining scope in the Phase 3.5/3.6 plan) |
| `WORKSTREAM_PHASE3_5_NETWORK.md` | **Current** network zones, transport services and order-journey plan; ordered slices N1–N8 and phase-coverage matrix |
| `WORKSTREAM_INVENTORY_NETWORK.md` | **Current** inventory-network plan: one stock pool across hubs and zones; slices I1–I6 (I1 and I2 delivered) |
| `HANDOFF_PHASE3_5_NEXT.md` | Copy-paste hand-off prompt for the next agent (N5 delivered; next is N4 capacity split, then N7) |
| `docs/REQUIREMENTS.md` | Functional requirements and measurable quality requirements |
| `docs/ARCHITECTURE.md` | System boundaries, components, deployment shape and key flows |
| `docs/MAP_UX.md` | Map-first interaction model and map behaviour |
| `docs/DATA_MODEL.md` | MongoDB collections, indexes, data ownership and retention |
| `docs/EVENT_PIPELINE.md` | Event contracts, ingestion, processing, ordering, retries and replay |
| `docs/API_REALTIME.md` | REST API conventions and Socket.IO event contracts |
| `docs/SECURITY_COMPLIANCE.md` | Threat model, security controls, privacy and compliance worklist |
| `docs/TESTING.md` | Test strategy, failure drills, load tests and acceptance criteria |
| `docs/DEPLOYMENT.md` | Local setup, environments, Vercel, Render and Atlas deployment |
| `docs/AI_ML_ROADMAP.md` | Deterministic-first ladder, future forecasting, anomaly detection and the read-only AI advisor |
| `docs/ROADMAP.md` | Delivery phases and definition of done |
| `docs/DESIGN_SYSTEM.md` | Visual language and interaction consistency |
| `docs/DESIGN_GAPS.md` | Living design gap register with owners, criteria and status |
| `docs/adr/` | Architecture Decision Records (`0001`–`0026`); one file per material decision |
| `docs/RESEARCH_REFERENCES.md` | Official documentation and external references checked during planning |

## Fulfillment re-plan (2026-12-06)

The product moved from a shipment viewer to a **fulfillment control tower**. Before
implementing Phase 2 onward, read these decisions:

- ADR 0011 — inventory is an append-only movement ledger; WMS and money boundaries.
- ADR 0012 — an order is the aggregate; shipments are legs (`transfer`/`delivery`/`return`).
- ADR 0013 — regional production with seasonal rates on one accelerated clock.
- ADR 0014 — pooled storage-area capacity and FEFO spoilage/write-off.
- ADR 0015 — AI is an advisor, not an authority; deterministic-first ladder.
- ADR 0019 — storage areas are organization-owned, optional capacity, many hubs.
- ADR 0020 — geographic zones, one major per zone, minors inside coverage, satellites.
- ADR 0021 — transport services catalogue, order service level, promised-time basis.
- ADR 0022 — the order journey is derived (stages, percent, legs), including hub-to-hub legs.
- ADR 0026 — stock transfers execute network replenishment along the hierarchy edges, with immediate departure and the shared receive gate.

## Phase 2 build decisions (2026-12-06)

- ADR 0016 — Socket.IO transport, Redis adapter optional.
- ADR 0017 — the queue is a MongoDB outbox relay with an atomic claim, not BullMQ; Redis is
  not required because outbound TCP 6379 is unreachable on the development network.
- ADR 0018 — Redis is optional and REST-only; never on the correctness path.

The event pipeline is still built against the full vocabulary in `EVENT_PIPELINE.md` §1a.

## Source-of-truth rules

- Product scope lives in `PROJECT.md` and `REQUIREMENTS.md`.
- Architecture decisions live in `ARCHITECTURE.md` and are explained/changed through ADRs.
- Implementation-specific contracts live in the relevant API, data, pipeline and UX documents.
- If two documents conflict, do not guess. Stop, identify the conflict, and propose a small ADR or documentation correction.
- Update documentation in the same change that alters a contract or architectural decision.
- Do not copy whole sections from one document into another. Link to the owner document instead.

## Initial implementation stance

- Frontend: React + Vite, JavaScript (not TypeScript unless the owner explicitly changes this decision).
- Backend: Node.js + Express.
- Real-time: Socket.IO.
- Primary database: MongoDB Atlas.
- Queue/job processing: BullMQ backed by Redis.
- Maps: Leaflet initially, with a provider abstraction for tiles/geocoding/routing.
- Deployment target: Vercel frontend, Render backend, MongoDB Atlas database.
- Initial architecture: modular monolith with separately runnable worker process; do not begin with a fleet of microservices.
- Simulation and live data must be isolated by environment and data-source identity.
- All shipment operations must be map-contextual. A shipment's map position, route, origin/destination or affected geography must be visible or explicitly represented during the action.

## Important reality check

A production-oriented codebase can be developed and tested using free tiers, but free hosting tiers do not provide production availability guarantees. Render free web services can sleep and have ephemeral filesystems and single-instance constraints. Atlas Free has feature and operational limits. Never claim high availability, compliance certification, or production SLA solely because the application uses these providers.

## How to ask an AI agent to begin

Use a prompt such as:

> Read README.md, PROJECT.md, AGENT_RULES.md, docs/REQUIREMENTS.md, docs/ARCHITECTURE.md and docs/ROADMAP.md. Summarize the current constraints and propose the smallest implementation task in Phase 0. Do not write application code until you have identified the existing repository structure and reported any conflicts with these documents.
