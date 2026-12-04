# Workstream Plan — Phase 1 close-out (batch 2)

Continues `WORKSTREAM.md`. Same ownership rules, same no-git rule, same review gate.
The integrator commits; only after batch 2 is verified in a real browser.

## 1. Where batch 1 left us

Batch 1 is committed as `9fbdf95` and pushed. Closed by batch 1:

- CI replica set, cross-tenant carrier rejection, server-side mode policy, separate
  ingestion time, fatal index failure, richer tracking event resource.
- Component test harness, live-only defaults, honest fetch state, filter-leak fix.
- Design system rewritten; 26 gaps registered in `DESIGN_GAPS.md`.

**`DESIGN_GAPS.md` is stale in three places.** Gaps 13, 17 and 18 are already closed by
batch 1. Do not redo them. Verify before working any gap.

## 2. Batches

```
Backend   A2 ──► A3            (starts now; A3 unblocks frontend gap 16)
Frontend  C2 ──► C3            (C2 starts now, visual only; C3 waits for A2/A3)
```

### Backend A2 — M8 hardening

1. Security headers middleware for a JSON API. Include `Content-Security-Policy`
   suitable for an API plus a static frontend, `X-Content-Type-Options`,
   `Referrer-Policy`, `Cross-Origin-Opener-Policy`, and `Strict-Transport-Security`
   in production only. Prefer a small in-repo middleware over a new dependency.
2. A general authenticated rate limit in addition to the login limiter. Bounded,
   documented, with `Retry-After`, and a test that a burst is rejected.
3. Audit record on active-organization switch (ADR 0009 calls it auditable).
4. CI: add a dependency vulnerability scan and a secret scan that need no paid
   service and no Atlas credentials. Keep runtime short.
5. Cross-tenant authorization matrix test covering shipments, events, audit,
   carriers, map bbox and analytics, each attempted from a foreign organization.
6. Expose `allowedModes` in the session payload (`GET /api/v1/auth/session` and the
   login response) so the UI can hide simulation when the server disallows it.
   Derive it from `config.allowSimulation`. Document it in `API_REALTIME.md`.

### Backend A3 — contract completeness

7. Mount hub routes: `GET /api/v1/hubs` (needs `shipment.read`) and `POST /api/v1/hubs`
   (needs `hub.write`, plus CSRF). The store and domain validator already exist and are
   tested. Document in `API_REALTIME.md`.
8. Return hub resources with `id`, `name`, `location`, `status`, `createdAt`,
   `updatedAt`, matching the existing resource style.

### Frontend C2 — apply the design system

Work the `[F]` gaps in `DESIGN_GAPS.md`, highest priority first, **except** 14, 15 and 16
which need backend contracts and belong to C3. Closed already: 13, 17, 18.

Suggested order (verify each is still open first):
1. P0: 1 (border contrast), 2 (status palette), 3 (one focus treatment), 8 (legend
   groups + keyboard).
2. P0: 24 (timeline shows source and received time).
3. P1 layout: 5 (kill `calc(100vh - 300px)`), 20 (charts never displace the map),
   7 (elevation scale), 6 (login gradient and marketing copy).
4. P1 map: 10 (dark basemap), 9 (non-colour freshness and mode encoding).
5. P1 system: 4 (token merge), 11 (type scale, no operative text under 11px),
   12 (list header, columns, sort), 23 (reduced motion, keyboard map).
6. P1/P2: 19 (chart states), 21 (one feedback pattern), 22 (empty-state copy).

Rules for C2:
- Extract the tokens from `DESIGN_SYSTEM.md` into `:root` and use them; do not
  invent values.
- Do not change behaviour you are not asked to change. If a restyle forces a
  behaviour change, say so in the report.
- Every accessibility claim needs either a test or a measured contrast value in the
  report. No claiming "now accessible" without evidence.
- Keep the existing tests passing. Add tests for pure helpers you add or change
  (freshness thresholds, sort comparators, legend grouping).

### Frontend C3 — integration

9. Gap 14: read `allowedModes` from the session and hide or disable simulation
   options when it is absent; show a hint. Test both branches.
10. Gap 15: organization switcher using the existing
    `POST /api/v1/auth/session/active-organization`, resetting filters, selection,
    map extent and analytics on switch.
11. Gap 16: render hubs from `GET /api/v1/hubs`, toggleable layer, legend entry as
    context rather than status.

## 3. Definition of done

Same as batch 1: lint, tests, format, build in every touched package; a test for each
behaviour change; no new unjustified dependency; docs updated where a contract moved;
report states what was not done.

## 4. Review gate

The integrator reviews all streams together, runs both unit suites, then runs the
Playwright click suite against a disposable database, including new assertions for:
simulation hidden/allowed by policy, organization switch (if a second org is seeded),
hubs layer, legend groups, and the chart/map layout at 1280x720.
