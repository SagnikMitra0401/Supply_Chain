# Workstream Plan — Phase 1 M8 and product hardening

Operating plan for the three parallel agent workstreams. Read this together with
`AGENT_RULES.md`; if they conflict, `AGENT_RULES.md` wins.

## 1. Roles and file ownership

| Stream | Owns (may edit) | Must not edit |
|---|---|---|
| **Backend** | `backend/**`, `docker-compose.yml`, `.github/workflows/**`, `md_docs/docs/{DATA_MODEL,EVENT_PIPELINE,API_REALTIME,SECURITY_COMPLIANCE,TESTING,DEPLOYMENT}.md` | `frontend/**`, `md_docs/docs/DESIGN_SYSTEM.md`, `README.md`, `md_docs/docs/ROADMAP.md` |
| **Frontend** | `frontend/**`, `md_docs/docs/MAP_UX.md` | `backend/**`, `md_docs/docs/DESIGN_SYSTEM.md`, `README.md`, `md_docs/docs/ROADMAP.md` |
| **Design** | `md_docs/docs/DESIGN_SYSTEM.md`, `md_docs/docs/DESIGN_GAPS.md` | everything else |
| **Integrator** | `README.md`, `md_docs/**` index and roadmap files, all `git` commands | — |

New ADR files are numbered sequentially. Ask the integrator for the next number before
creating one, because two streams may propose ADRs at the same time.

## 2. Rules for every stream

- No `git` write commands: no add, commit, push, branch, worktree, stash, reset, checkout.
  The integrator reviews the diff and commits. This keeps `master` single-author and linear.
- Do not create pull requests, tags or releases.
- Never print the contents of `.env`, connection strings or secrets. Load `backend/.env` into
  the environment instead of echoing it.
- Tests may only connect to databases whose name ends in `_test`. Never drop or write to any
  other database.
- Do not add a dependency without saying why in the report. Do not add a framework or database
  without an ADR.
- Work in small steps, run the checks you can run, and report what actually passed.
- If a tool call needs human approval and you are blocked, stop and report the blocked action
  instead of retrying.
- Finish by writing a short report in the pane: what changed, what you ran, results, what is
  left, and anything the other streams need. Do not write a report file.

## 3. Sequencing

```
Backend  A1 ──► A2 ──► A3            (independent, starts immediately)
Design   B1 ──► B2                   (B1 blocks frontend visual work)
Frontend C1 ──► C2 ──► C3            (C1 is style-independent and starts immediately;
                                      C2 and C3 wait for B1 and for backend contract changes)
```

Parallel batches are only safe while they touch disjoint files. The integrator commits after
each batch and resolves any contract change that spans streams.

## 4. Batches

### Backend A1 — correctness and unblocking

1. **CI is broken.** `.github/workflows/ci.yml` starts a standalone `mongo:7`, but the stores
   use `withTransaction`, so the shipment tests cannot pass there. Mirror `docker-compose.yml`:
   run mongod with `--replSet rs0`, then `rs.initiate`, then wait for primary before tests.
   Replace the service health check accordingly. Prove the test command passes against a replica
   set (the Atlas dev cluster in `backend/.env` is one).
2. **Cross-tenant carrier reference.** `create()` in `store/shipments.js` accepts any well-formed
   `carrierId` without checking the carrier belongs to the active organization; only
   `assignCarrier` validates it. Reject a foreign or unknown carrier with a client error and add
   a regression test.
3. **Mode is trusted from the client.** `AGENT_RULES.md` §5 requires the allowed mode to be
   derived server-side. Add an explicit policy: `live` needs the shipment-create permission;
   `simulation` is additionally gated by configuration so a production deployment can disable it.
   Document the policy in `API_REALTIME.md`, keep the default permissive in
   development and test, and cover both branches with tests.
4. **Ingestion time is collapsed into occurrence time.** `appendEvent` writes
   `receivedAt: occurredAt`. Occurrence time and ingestion time must be distinct per
   `AGENT_RULES.md` §8 and `DATA_MODEL.md`. Record real ingestion time and add the documented
   `{ organizationId, processingStatus, receivedAt }` index only if `processingStatus` exists;
   otherwise fix the index to match what is stored and say so in the report.
5. **Index failure is silent.** `api.js` only logs a warning when `ensureIndexes` fails, so the
   service can run without its uniqueness and geospatial indexes. Fail startup on index failure.
6. **Tracking event resource is missing contract fields.** `FR-SH-06` requires occurrence time,
   received time, source and location. Add them to the event resource without breaking the
   existing response shape.

### Backend A2 — M8 hardening

7. Security headers middleware appropriate for a JSON API, with `Strict-Transport-Security` in
   production. Prefer a small in-repo middleware over a new dependency; if you disagree, justify
   it.
8. A general authenticated rate limit in addition to the existing login limiter, with tests.
9. Audit record on active-organization switch (`ADR 0009` calls it auditable).
10. CI: add a dependency vulnerability check and a secret scan step that do not need paid
    services or Atlas credentials.
11. Cross-tenant authorization matrix test: shipments, events, audit, carriers, map bbox,
    analytics, each asserted from a foreign organization.

### Backend A3 — contract completeness for the UI

12. Mount hub routes (`GET`, `POST`) behind the existing hub store and permissions; expose hubs
    to the map layer. `store/hubs.js` already exists and is tested.
13. Return the fields the detail panel needs without a second round trip where that is cheap.

### Design B1 — art direction and anti-slop rules

1. Research real, current enterprise logistics and operations software, plus high-craft product
   UI for chrome-level restraint. Collect patterns, not screenshots to copy. Cite sources.
2. Rewrite `md_docs/docs/DESIGN_SYSTEM.md` into an implementable specification: art direction,
   a numbered **anti-slop rule list** (banned patterns, with the reason each looks generated),
   colour tokens with measured contrast ratios, type scale, spacing and radius scale, elevation,
   data-visualisation palette and chart rules, map styling, iconography, density rules, motion
   rules, and every component state.
3. Write the screen-by-screen spec for the app as it actually exists, plus the missing surfaces.

### Design B2 — gap register

4. Write `md_docs/docs/DESIGN_GAPS.md`: numbered gaps, each with an owner tag
   `[F]`, `[B]` or `[F+B]`, acceptance criteria, and which requirement it closes. This is the
   feed the frontend and backend streams work from.

### Frontend C1 — style-independent groundwork

1. Add the component-test harness the repo lacks (jsdom plus Testing Library), configured for the
   existing Vitest setup, and write the first map/list/detail selection-synchronization tests.
2. Live-only defaults: map, list and analytics exclude simulation unless the operator selects it,
   and the create form does not default to simulation.
3. Honest connection state: this phase has no WebSocket, so do not fake live updates.

### Frontend C2 — visual system

4. Implement the B1 tokens and component inventory, restyle to the spec, keep behaviour.
5. Remove layout patterns the anti-slop list bans.

### Frontend C3 — integration

6. Work through `DESIGN_GAPS.md` entries tagged `[F]` and the frontend half of `[F+B]`.
7. Hubs layer, organization switcher, legend semantics, timeline source and received time.

## 5. Definition of done per batch

- `npm run lint`, `npm test` and `npm run format:check` pass in every touched package; frontend
  also passes `npm run build`.
- New behaviour has a test that fails without the change.
- No secret, no real personal data, no new unjustified dependency.
- Documentation updated where a contract changed.
- The report states what was not done and why.
