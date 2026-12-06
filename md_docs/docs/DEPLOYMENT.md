# Local Development and Deployment

## 1. Environments

Maintain separate:
- `local`: developer machine.
- `test`: automated test data/services.
- `staging`: production-like integration testing.
- `production`: real operational data only.

Never use production customer data in local development unless explicitly approved and safely minimized/anonymized.

## 2. Local services

Expected processes:
- React/Vite frontend.
- Express + Socket.IO API (also runs the in-process outbox relay).
- MongoDB (Atlas development cluster or local MongoDB replica set if transaction tests are required).
- Redis: **optional** and not required for Phase 2 (ADR 0018).

Use Docker Compose for local MongoDB/Redis if the owner is comfortable with Docker. Keep local startup documented and simple. Do not require Docker if an equivalent documented setup is available.

## 3. Environment variable names

Create `.env.example` with names and placeholder values only. Never commit `.env`.

Potential variables (final list depends on implementation):
- `NODE_ENV`
- `PORT`
- `CLIENT_ORIGIN`
- `MONGODB_URI`
- `REDIS_URL`
- `SESSION_SECRET` or auth signing configuration
- `ACCESS_TOKEN_TTL`
- `COOKIE_DOMAIN` (only if required)
- `LOG_LEVEL`
- `MAP_TILE_URL` or map provider configuration
- `GEOCODING_PROVIDER`
- `ROUTING_PROVIDER`
- `CARRIER_*` integration secrets (server-side only)
- `OTEL_EXPORTER_OTLP_ENDPOINT` (if enabled)

Implemented and read by `backend/src/config/env.js` in Phase 1, in addition to the
required `NODE_ENV`, `PORT`, `MONGODB_URI`, `CLIENT_ORIGIN` and `LOG_LEVEL`:

- `ALLOW_SIMULATION` — `true`/`false`; defaults to `true` outside production and `false` in
  production. Also drives the session's `allowedModes`.
- `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS` — general authenticated limiter (default
  600 requests per 60 seconds per session).
- `OUTBOX_ENABLED`, `OUTBOX_INTERVAL_MS`, `OUTBOX_LEASE_MS`, `OUTBOX_MAX_ATTEMPTS` — the
  Phase 2 outbox relay (ADR 0017). Defaults: enabled, 1000 ms, 30000 ms, 8 attempts.
- `REDIS_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` — **optional**
  (ADR 0018). Redis is never on the correctness path; with all three absent the app runs.
- `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ORGANIZATION_NAME` — used only by
  `npm run seed`.

`REDIS_URL` (TCP) is accepted but not required; the usable free provider is REST-only, so
optional cache/limits would use the REST pair. `SESSION_SECRET`, `ACCESS_TOKEN_TTL`,
`COOKIE_DOMAIN`, map/geocoding/routing providers, `CARRIER_*` and OpenTelemetry are not read
yet; they belong to later phases. Keep `.env.example` authoritative for the current list.

Do not prefix secrets with `VITE_`; Vite-prefixed variables are exposed to the browser bundle.

## 4. Vercel frontend

- Deploy the frontend project/root directory only.
- Configure production API origin.
- Configure allowed frontend origin on backend.
- Use HTTPS.
- Verify SPA routing fallback.
- Verify no secret appears in built assets.
- Test Socket.IO/WebSocket connection from deployed domain.
- Configure preview deployments so they cannot accidentally access production data.

## 5. Render backend

- Deploy API as a Web Service.
- Bind to the port provided by the platform.
- Configure health check path.
- Configure environment variables in Render dashboard.
- Do not depend on local disk persistence.
- Use graceful shutdown and close database/Redis connections.
- Keep API and worker process commands distinct.
- Verify whether selected plan supports a continuously running background worker and multiple instances.
- Free web services sleep after inactivity and have important limits; do not use them as a production SLA.

## 6. MongoDB Atlas

- Create separate development and production databases/projects where practical.
- Use least-privilege database users.
- Restrict network access to the narrowest supported set.
- Use TLS.
- Create indexes through reviewed migrations/setup scripts.
- Monitor storage and connection usage.
- Define backup and restore plan.
- Test restore; a backup that has never been restored is unverified.
- Atlas Free has limitations; check current official docs for backups, auditing, private networking, failover and cluster restrictions.

## 7. Redis

Redis is **optional** (ADR 0018) and is not used by the Phase 2 event pipeline.

- The correctness path is MongoDB: events, outbox, sessions, audit. Removing Redis cannot
  lose or duplicate a business event.
- If a deployment enables the optional REST cache/limits, use the provider's REST API with a
  bearer token from the server-side environment; never in the frontend bundle or a URL.
- Do not store irreplaceable business data only in Redis.
- `docker-compose.yml` still offers a Redis service for anyone who has Docker; it is not a
  requirement and CI does not start it.

## 8. CI/CD

Recommended pipeline:
1. Install locked dependencies.
2. Lint.
3. Run unit tests.
4. Run integration tests against disposable test services.
5. Run frontend/backend builds.
6. Run secret and dependency scans.
7. Deploy preview/staging.
8. Run smoke tests.
9. Promote to production with approval.
10. Verify health and rollback if needed.

Do not automatically deploy database-destructive changes.

## 9. Operational runbook

Document:
- How to inspect health.
- How to inspect queue depth and failed jobs.
- How to replay a failed event safely.
- How to restore a database backup.
- How to rotate secrets.
- How to disable a compromised integration.
- How to switch off simulation.
- How to roll back an application release.
- Who approves a production data repair.

## 10. Cost and free-tier policy

- No paid plan or usage-based API without owner approval.
- Set budget/usage alerts where available.
- Use a small synthetic dataset initially.
- Avoid unlimited polling, map tile requests and unbounded logs.
- Re-check provider pricing, free-tier limits and terms before deployment; these change.
- Document which production controls require paid plans.
