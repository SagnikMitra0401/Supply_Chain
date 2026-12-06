# ADR 0016 — Real-time transport: Socket.IO

- Status: Accepted — 2026-12-06
- Supersedes: nothing. Resolves open decision 1 in `ARCHITECTURE.md` §1a.

## Context

Phase 2 delivers authorized real-time updates. `ARCHITECTURE.md` §1a left the transport
open between Socket.IO and Server-Sent Events. Delivery today is read-only fan-out:
the server pushes tracking events, snapshots and exception notices; the client does not
send commands over the socket.

Constraints discovered while measuring this environment:

- Nodes must run without a Redis connection. Outbound TCP 6379 is blocked on the
  development network and Upstash is REST-only, so the Socket.IO **Redis adapter** cannot
  be a Phase 2 requirement.
- The client already keeps a 15 s poll as a truthful fallback (`FR-RT-06`), and that must
  not regress.
- Sessions are cookie-based (`ADR 0008`). The handshake must reuse the existing session
  and CSRF model rather than invent a second token scheme.

## Decision

Use **Socket.IO** as the transport.

- The gateway runs inside the existing Express process (`backend/src/realtime/`), sharing
  the HTTP server and the cookie session middleware. No second port, no second auth path.
- Authorization is resolved server-side per subscription: the client sends a scope
  (`organization` or a `shipmentId`), the server resolves the room name itself after an
  object-level permission check. A client never supplies a raw room string.
- The **Redis adapter is optional and off by default** (`REDIS_URL` absent → single-instance
  in-memory adapter). Multi-instance fan-out is a Phase 7 concern; the adapter is wired so
  enabling it needs configuration, not code changes.
- The client keeps polling unless the socket is connected, and the header continues to say
  `poll 15s` until a socket is actually open.

## Consequences

- One dependency (`socket.io` server + `socket.io-client` in the frontend). Justified:
  bidirectional rooms, reconnection and cursor resync are the documented Phase 2 contract,
  and SSE would still need a separate command channel later.
- Single-instance Phase 2 is honest: no Redis adapter, no claim of horizontal scaling.
- Adding a second API instance later requires the Redis adapter and `REDIS_URL`; that is
  recorded as a Phase 7 prerequisite rather than pretending it already works.

## Rejected alternatives

- **Server-Sent Events.** Simpler for pure fan-out, but `FR-RT-02`/`FR-RT-03` need
  per-subscription authorization with cursor resync, and a future reroute/exception command
  channel would need a second transport. Two transports is worse than one.
- **HTTP long-polling only.** Cannot express "connection is live" honestly (`FR-RT-06`) and
  multiplies requests against the rate limiter.
