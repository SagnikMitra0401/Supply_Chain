# Testing and Reliability Verification

## 1. Test layers

- Unit: domain rules, status transitions, event normalization, ETA calculations.
- Integration: MongoDB repositories, transaction/outbox behaviour, BullMQ consumers, provider adapters.
- API: authentication, validation, tenant isolation and endpoint behaviour.
- WebSocket: authentication, subscriptions, reconnect and cursor recovery.
- UI: map/list synchronization, shipment actions, simulation controls and accessibility.
- End-to-end: create shipment -> ingest event -> process -> map/timeline update -> analytics update.
- Security: authorization abuse, injection, rate limits, secret leakage and dependency checks.
- Load: event ingestion, queue throughput, WebSocket fanout and aggregation query performance.

## 2. Essential correctness tests

1. Duplicate event ID is accepted idempotently.
2. Same webhook retried after timeout does not duplicate event/state.
3. Older event does not regress newer shipment state.
4. Delivered shipment is not silently moved back to in-transit.
5. A user from Organization A cannot read Organization B's shipment by guessing its ID.
6. A user cannot subscribe to another organization's WebSocket room.
7. Simulation data is excluded from live analytics by default.
8. Simulation cannot invoke live carrier integrations.
9. Worker crash after event persistence leaves work recoverable.
10. Redis outage does not cause a committed event to disappear.
11. Client reconnect recovers events after last acknowledged cursor.
12. Missing/stale location is not displayed as a current GPS point.
13. Analytics are correct for empty datasets, time zones and boundary dates.
14. Map and list selection remain synchronized under filters.
15. Destructive simulation reset requires authorization and confirmation.

## 3. Failure drills

Run controlled tests in development/staging:

- Stop worker while events are being ingested.
- Restart API while clients are connected.
- Temporarily block Redis.
- Simulate MongoDB connection loss.
- Return carrier 429, 500 and timeout responses.
- Send duplicate and out-of-order webhooks.
- Disconnect a browser for several minutes, then reconnect.
- Send malformed and oversized payloads.
- Expire/revoke a user's session while a WebSocket is open.
- Disable map tiles/geocoding and verify non-map fallback.

Record expected result, observed result, logs/metrics and remediation.

## 4. Load test profile

Do not select impressive numbers without measurement. Define:

- Shipment count.
- Event rate and burst size.
- Number of concurrent dashboard clients.
- Number of subscriptions per client.
- Event payload size.
- Analytics query mix.
- Test duration.
- Hardware/service plan and region.

Report:

- Throughput.
- p50/p95/p99 latency.
- Error rate.
- Queue depth and oldest-job age.
- Worker utilization.
- MongoDB query latency.
- WebSocket delivery delay and reconnect success.
- Memory and CPU usage.

Use k6 or another maintained load-testing tool. Do not run aggressive tests against free shared services without checking provider policies and limits.

## 5. Security test checklist

- BOLA/IDOR across every tenant-scoped resource. Covered by
  `backend/test/security/tenantMatrix.test.js`, one named sub-test per resource
  (shipments, events, audit, carriers, hubs, map bbox, analytics).
- Privilege escalation and role boundary tests.
- Invalid/expired/revoked credentials.
- CSRF/CORS configuration.
- NoSQL injection attempts.
- Rate-limit bypass and brute-force resistance. Covered by
  `backend/test/http/rateLimit.test.js` (burst rejected, per-session isolation) and the login
  limiter tests in `backend/test/auth/loginRateLimit.test.js` (failure-only lockout, successful
  sign-ins never lock, reset after success) plus `backend/test/auth/auth-api.test.js`.
- Response security headers. Covered by `backend/test/http/securityHeaders.test.js`.
- WebSocket room/subscription authorization.
- Webhook signature and replay tests.
- Secret scanning. `backend/scripts/scan-secrets.js`, run in CI; unit tested in
  `backend/test/scripts/scan-secrets.test.js`.
- Dependency vulnerability scanning. `npm audit --audit-level=high` in CI.
- Sensitive-data leakage in logs/errors.
- Export and deletion authorization.

## 6. Release gate

Do not release a phase unless:

- Required tests pass.
- Build succeeds.
- No known critical/high security issue is untriaged.
- Environment variables are documented without values.
- Database indexes and migrations are reviewed.
- Rollback path is known.
- Logs and health checks work.
- Known platform limitations are documented.

## 7. How the suites are run

All suites run against a **replica set** because shipment mutations use multi-document
transactions. An Atlas cluster is a replica set and needs no Docker; `docker compose` is an
equivalent local alternative. Tests never touch a database whose name does not end in
`_test`.

A hosted cluster may allow collection writes but not `dropDatabase`; the Atlas role
`readWriteAnyDatabase` is one such case. The reset therefore drops every collection of a test
database by name (`testkit/testDatabase.js: resetTestDatabase`) and never drops the database
itself. `scripts/clean-test-databases.js` empties the same way before a run.

- `backend`: `npm test` (Node's built-in runner). The runner uses one worker at a time, a
  three-minute per-test timeout and `--test-force-exit`, so a leaked database handle cannot
  stall the run against a shared cluster. A test that exceeds the timeout fails with a named
  error instead of hanging the suite. Every file resets the same test database before use,
  so the cluster never holds more than one test database's collections; a hosted free tier
  caps the whole cluster at 500 collections.
  The test helper rewrites the database name
  to `<base>_<label>_test`, so every test file is isolated. Set `MONGODB_URI` and
  `NODE_ENV=test`. Last observed: **365 passed, 0 skipped** against the Atlas replica set,
  including `test/fulfillment/portal-api.test.js`, the zone-boundary cases in
  `test/domain/geo.test.js` and `test/fulfillment/network-api.test.js`, and the
  boundary-plan cases in `test/domain/legPlan.test.js`, plus the replenishment rules in
  `test/domain/replenishment.test.js`, the suggestion case in `network-api.test.js`, and
  the satellite grouping and `hubsWithoutParent` cases in
  `test/analytics/analytics-api.test.js`, the network stock overview rules in
  `  test/domain/networkStock.test.js` and the overview, in-transit, ledger and cross-tenant
  cases in `test/fulfillment/inventory-overview-api.test.js`. I2 adds five domain cases in
  `test/domain/stockTransfers.test.js` and one API case in
  `test/fulfillment/stock-transfer-api.test.js` (hierarchy routes, immediate departure,
  FEFO batch loads and capacity parts, receive gate, cross-zone hop release, destination
  capacity refusal, simulation isolation, concurrent oversell guard, permissions and
  tenant scope); these pass together with `inventory-overview-api.test.js` and
  `transfer-api.test.js` (8 tests).
- `frontend`: `npm test` (Vitest). Last observed: **378 passed** across 52 files, including
  the design-token tests (`test/design/`), the component tests (`test/components/`) and the
  exception-panel tests. The portal cart keeps unsaved edits when a slow read returns
  (`portalApp.test.jsx`), a customer session sends no tower read (`customerSession.test.jsx`)
  and map pins use latitude then longitude (`mapPins.test.jsx`). A zone boundary reaches the
  map as an outline, a boundary is drawn from map clicks and saved, and it can be cleared
  (`networkView.test.jsx`); the journey names the zone rule (`orderRoute.test.js`) and the
  Inventory tab lists replenishment suggestions (`replenishment.test.jsx`), shows the
  network stock table, switches hub and reads the ledger (`inventoryOverview.test.jsx`),
  sends a pre-filled stock transfer and receives a part (`stockTransfers.test.jsx`), and
  the analytics drawer groups satellite exceptions and names the parent major
  (`analyticsStates.test.jsx`).
- `e2e`: Playwright click tests against the real API, the real frontend and a disposable
  Atlas database named `supply_chain_e2e_test`. Seed it with `npm run seed`, start the API
  on `:4000` and the frontend on `:5173`, then `npx playwright test`. See `e2e/README.md`
  for the exact commands. Last observed: **24 passed** across `batch2`, `workspace`,
  `exception` and `visual` specs, no Docker.
