# AI Agent and Contributor Rules

These rules are mandatory for every coding agent, autonomous agent and human contributor.

## 1. Read before editing

Before making changes, read:
- `README.md`
- `PROJECT.md`
- `docs/REQUIREMENTS.md`
- `docs/ARCHITECTURE.md`
- the relevant contract document for the task
- the current phase in `docs/ROADMAP.md`

Inspect the existing repository before proposing file changes. Do not assume a folder structure or overwrite an existing project.

## 2. Work in small, reviewable steps

- Work on one bounded task at a time.
- First report the files you intend to create/change and why.
- Prefer small changes over broad rewrites.
- Do not silently change architecture, data contracts, dependencies, authentication or deployment.
- Do not implement future-phase features while completing an MVP task.
- Run relevant tests, linting and build checks after changes.
- Report what was changed, what was tested, what failed and what remains.
- Never claim a test passed unless it was actually run and its result observed.

## 3. Preserve the owner's stack and learning constraints

- Frontend: React + Vite.
- Backend: Node.js + Express.
- Use JavaScript, not TypeScript, unless the owner explicitly authorizes a change.
- Prefer clear beginner-readable code and small modules.
- Avoid unnecessary abstractions, clever one-liners and premature optimization.
- Do not add code comments by default. Add comments only when the owner asks or a non-obvious safety invariant genuinely needs explanation.
- Explain unfamiliar packages and commands briefly when handing work back.
- Do not introduce a framework or database without an ADR.

## 4. Architecture guardrails

- Start as a modular monolith with separate API and worker entry points.
- MongoDB is the system of record for shipment data and event history.
- Redis is not the source of truth. It may be used for BullMQ jobs, cache, rate limits and cross-instance Socket.IO coordination.
- Never rely on in-memory state for durable business events.
- Persist event history before publishing a client update.
- Use an outbox/relay approach so a process crash cannot silently lose a committed event notification.
- Assume queue delivery is at least once. Make consumers idempotent.
- Do not claim exactly-once delivery.
- Do not introduce PostgreSQL, Kafka, Elasticsearch, Kubernetes or microservices without a demonstrated requirement and ADR.
- Keep provider integrations behind adapters.

## 5. Live and simulation isolation

- Every event and shipment must carry an explicit source/mode classification.
- Simulation data must be visibly labelled in UI and API responses.
- Default analytics and live operational views must exclude simulation data unless the user explicitly selects simulation or combined mode.
- Never allow a simulation action to call a real carrier, GPS device or customer-notification integration.
- **A simulated order must never allocate from a live stock batch; mode is enforced on the ledger key, not just on the order.**
- Use separate development/test datasets or database namespaces where practical.
- Do not accept a client-supplied `mode` as sufficient authorization to write live data. Derive allowed mode from server-side role/environment policy.
- Simulation must exercise the same event validation and processing path as live data wherever safe.

## 5a. AI and automation guardrail

- Follow the deterministic-first ladder (ADR 0015): rules, then optimization, then forecasting, then ML, then an LLM, and only climb when the lower rung cannot do the job.
- No model or agent may mutate fulfillment state. They advise or propose; deterministic, tested code decides and commits.
- An external AI service is a paid service (`AGENT_RULES.md` §9): require approval, a budget cap, a feature flag and graceful degradation.
- Never send customer addresses or raw personal data to an external model; pass aggregates or pseudonymous references.
- Every automated decision (including straight-through approvals) is logged with a reason code and a sample is reviewed.

## 6. Map-first guardrails

- Every shipment mutation must have a geographic context: origin, destination, current/last-known location, route, hub or affected geofence.
- Shipment operations must update or focus the map and show the affected entity.
- Map and list selection must remain synchronized.
- Never fabricate coordinates for live shipments. Mark unknown/stale locations explicitly.
- Distinguish live GPS positions, carrier scan locations, estimated positions and simulated positions.
- Show location timestamp and freshness.
- Do not use OpenStreetMap public tile servers as an unlimited production tile service. Follow the selected tile provider's usage policy.

## 7. Security and privacy

- Enforce authorization on the server, not only by hiding UI controls.
- Every query for an organization-owned object must include the authorized organization scope.
- Prevent broken object-level authorization (BOLA/IDOR).
- Validate all input at trust boundaries.
- Use parameterized/structured database operations; never build raw MongoDB filters from untrusted client objects.
- Never log passwords, tokens, API keys, full sensitive addresses or unnecessary personal data.
- Never commit `.env`, credentials, private keys, real customer data or production exports.
- Use least-privilege database and integration credentials.
- Treat external carrier payloads and AI output as untrusted input.
- Do not store secrets in frontend environment variables.
- Security-sensitive changes require tests.

## 8. Data and event correctness

- Use immutable event IDs and idempotency keys.
- Store event occurrence time separately from ingestion/processing time.
- **Never store stock as an editable counter. Derive it from the movement ledger; a projection must be rebuildable (ADR 0011).**
- **Reserve stock atomically. Reject a movement that would make available quantity negative; never clamp silently.**
- **Enforce pooled capacity per storage area, and partial-fill rather than overfill (ADR 0014).**
- **Dispatch perishable stock by FEFO; a batch past expiry is not sellable.**
- Preserve original source payload only when necessary, with redaction and retention controls.
- Validate state transitions; do not let arbitrary client requests set any status.
- Handle late/out-of-order events without corrupting current state.
- Use UTC timestamps in storage and ISO 8601 in APIs.
- Store coordinates as numeric longitude/latitude in GeoJSON order: `[longitude, latitude]`.
- Add indexes based on documented query patterns; do not index every field.
- Define retention and deletion behaviour for each personal-data category, including customer order destinations.

## 9. Dependency and tool discipline

- Prefer maintained, well-documented dependencies.
- Check current official documentation before relying on platform-specific behaviour or pricing.
- Pin dependencies through the package lockfile.
- Do not add packages for functionality already covered by the stack without a reason.
- Do not run destructive database commands or migrations against production without explicit approval.
- Do not enable paid services or incur costs without explicit owner approval.

## 10. Documentation and decisions

- Update the owning documentation file when a contract changes.
- Record material architectural choices in `docs/adr/`.
- Do not duplicate large explanations across documents.
- If a requirement is ambiguous, ask one focused question or propose a clearly labelled assumption.
- Do not invent business rules, carrier capabilities, compliance status or deployment guarantees.

## 11. Definition of done for an agent task

A task is done only when:
1. The change matches a stated requirement.
2. Authorization and validation are considered.
3. Relevant tests are added or updated.
4. Tests/build/lint checks are run and accurately reported.
5. No secrets or real personal data are committed.
6. Documentation/contracts are updated where needed.
7. Known limitations and follow-up work are stated.
