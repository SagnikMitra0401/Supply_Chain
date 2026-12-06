# ADR 0018 — Redis is optional; provider and scope

- Status: Accepted — 2026-12-06
- Supersedes: the "Redis is required for Phase 2" assumption in `DEPLOYMENT.md` §2, §7.
- Resolves open decision 2 in `ARCHITECTURE.md` §1a.

## Context

`ARCHITECTURE.md` §1a decision 2 asked how to provision Redis. The measured environment:

- No Docker Desktop and no WSL on the development machine, so `docker compose up` cannot
  start the provisioned Redis service.
- Outbound TCP 6379 is blocked on the network (verified: `1.1.1.1:6379` and the Upstash host
  both time out while `:443`/`:22` are open). No local or remote Redis client can connect.
- The owner supplied an Upstash database. Its **REST** API works (verified: `PING`, `SET`,
  `GET`, `INCR`, `PIPELINE`, `MULTI-EXEC`, `DEL` all succeed with correct replies), but its
  TCP endpoint is unreachable from here and its REST API cannot do blocking reads.

## Decision

**Redis is optional in Phase 2 and is not on any correctness path.**

- Correctness-critical state lives in MongoDB only: events, outbox, sessions, audit,
  shipments. Removing Redis must not lose or duplicate a business event.
- Redis may be used for three bounded things, each already permitted by `AGENT_RULES.md` §4:
  1. a short-lived response cache,
  2. distributed rate-limit counters when more than one instance exists (Phase 7),
  3. the Socket.IO adapter when more than one instance exists (Phase 7).
- Because the usable provider is **REST-only**, any optional Redis use goes through the REST
  API (`@upstash/redis`-style calls), never a TCP client. The in-process limiter stays the
  Phase 2 default: it is bounded, documented, and correct for one instance.
- `REDIS_URL` (TCP) and `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are both
  optional. With all three absent the app starts and serves normally.

## Consequences

- The documented local setup stops requiring Docker or a Redis server for Phase 2. `docker
  compose` still offers Mongo + Redis for anyone who has Docker; it is no longer mandatory.
- Rate limits are per-instance until Phase 7. That limitation is already stated in
  `API_REALTIME.md`; it is unchanged, not newly introduced.
- The REST cache path is optional and off unless configured, so the default deployment has
  no external network dependency beyond MongoDB.

## Security

- The Upstash token is a database credential. It goes in `backend/.env` only, is never
  committed, never prefixed `VITE_`, and never appears in the frontend bundle or a log line.
- The REST client sends the token in an `Authorization: Bearer` header, never in the URL, so
  it does not leak through request logs or referrers.
- `.env.example` documents the names with empty values only.
