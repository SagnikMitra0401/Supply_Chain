# ADR 0017 — Outbox relay on MongoDB, not BullMQ

- Status: Accepted — 2026-12-06
- Supersedes: the BullMQ/Redis queue assumption in `ARCHITECTURE.md` §1, §2, §3.
  Keeps ADR 0003 (event-driven processing) and `AGENT_RULES.md` §4 intact.
- Resolves open decisions 3 and 4 in `ARCHITECTURE.md` §1a.

## Context

ADR 0003 and `AGENT_RULES.md` §4 require: persist the event before publishing, use an
outbox so a crash cannot lose a committed notification, assume at-least-once delivery, and
make consumers idempotent. The planning documents proposed BullMQ on Redis for that.

Measured constraints on the actual environment:

1. **TCP 6379 is blocked on the development network.** Outbound Redis is unreachable for
   any host (`1.1.1.1:6379` times out while `:443` and `:22` are open), so no Redis client,
   and therefore no BullMQ, can connect here.
2. **The available Redis (Upstash) is REST-only for this database.** Its REST API explicitly
   does not support blocking commands (`BLPOP`/`BRPOP`/blocking `XREAD`), which is exactly
   how a BullMQ worker waits for work.
3. MongoDB Atlas **is** a replica set and multi-document transactions are verified working
   (`supply_chain_phase2probe_test`: write + transaction + drop all succeeded). The existing
   code already writes events inside transactions.

So BullMQ cannot run in the environment this project is actually developed and verified in.
Making it a hard dependency would mean shipping a queue that no one can start.

## Decision

Implement the outbox relay **on MongoDB**, with the same guarantees ADR 0003 requires.

- `outbox` collection: one document per event to deliver, written **in the same transaction**
  as the tracking event. A write without a delivery record, or a delivery record without a
  write, is impossible.
- The relay claims work with an **atomic conditional update** (`findOneAndUpdate` on
  `{ status: 'pending', nextAttemptAt: { $lte: now } }` setting `status: 'claimed'`,
  `claimedBy`, `claimedAt`). This is the MongoDB equivalent of BullMQ's atomic job lease and
  is safe with more than one relay running.
- Claimed rows older than a lease window are reclaimable, so a crashed relay cannot strand
  work. Retries use bounded exponential backoff with jitter; after the configured attempts
  the row moves to `deadLetter` with a safe error code only.
- The relay runs **inside the API process** on an interval (decision 4), because a separate
  Render worker is not guaranteed on the free tier and adding one would be an unverified
  deployment claim. The relay module is written to be runnable as its own entry point later
  without changing its logic.
- Redis remains **optional**: a cache and rate-limit store only, never a business source of
  truth (`AGENT_RULES.md` §4). With no `REDIS_URL` the system is fully functional.

Delivery to clients is done in-process: the relay marks the row published and the Socket.IO
gateway (ADR 0016) emits to authorized rooms. Because delivery is at-least-once, the client
deduplicates by `eventId` (already the contract in `API_REALTIME.md` §4).

## Consequences

- No Redis dependency for correctness. The project runs end to end on the machine it is
  developed on — this is the deciding factor.
- Queue depth and oldest-pending age are `countDocuments`/`find` queries on an indexed
  collection, not Redis `LLEN`. Slightly less efficient, trivially observable, and still
  bounded by the outbox indexes.
- Horizontal scale-out of the relay is by "run more relays", which the atomic claim already
  supports. At very high throughput MongoDB is a worse queue than Redis; that is an explicit
  Phase 7 trade-off, recorded rather than hidden.
- If a future deployment has working Redis, BullMQ can be introduced behind the same relay
  interface without changing the outbox, the event contract or the clients.

## Rejected alternatives

- **BullMQ on Upstash REST.** Impossible: no blocking pops over REST, and the `ioredis`
  client BullMQ needs is TCP.
- **QStash (Upstash's REST job queue).** Would work over HTTP, but it is an external paid
  service (free tier with limits), adds a network hop and a vendor for the core delivery
  path, and `AGENT_RULES.md` §9 requires explicit approval plus a budget cap for that.
  It also cannot participate in the MongoDB transaction that writes the event, so the
  "persist and enqueue atomically" guarantee would be lost.
- **Redis Streams via REST.** No blocking reads, and consumer groups over REST add a polling
  loop that is strictly more complex than the atomic claim on Mongo.
- **In-process queue only (no outbox).** Violates ADR 0003: a crash between commit and
  publish would lose the notification.
