# ADR 0008: Server-side session cookies for authentication

- Status: Accepted
- Date: 2026-12-03

## Context

`FR-ID-01` to `FR-ID-05`, `NFR-SEC-02` to `NFR-SEC-04` and `SECURITY_COMPLIANCE.md` §2 require
modern password hashing, browser credentials that scripts cannot read, CSRF protection, session
revocation and organization-scoped authorization. The frontend (Vercel) and API (Render) are
separate deployments, so cookie site rules decide whether a `Lax` cookie is usable. Phase 1 has
no Redis, so session state must be durable without it.

## Decision

- Passwords are hashed with Argon2id (`argon2`): memory 19456 KiB, time cost 2, parallelism 1,
  unique salt per password. Login failures return one generic message, and an unknown email still
  performs a dummy verification so timing does not reveal account existence.
- Sessions are opaque 32-byte random tokens in an `HttpOnly` cookie named `sc_session`. Only a
  SHA-256 hash of the token is stored, in a `sessions` collection with user id, active
  organization id, timestamps and revocation, so logout and administrative revocation take effect
  immediately.
- Expiry is 7 days idle and 30 days absolute. The session is created at login and re-issued when the active organization changes. A password-change or role-change flow must revoke the affected user's sessions once those endpoints exist; Phase 1 has no such endpoint.
- The cookie is `HttpOnly`, `Path=/`, `SameSite=Lax`, `Secure` in production, with no `Domain`
  attribute.
- CSRF protection is a double-submit token: a readable `sc_csrf` cookie plus an `X-CSRF-Token`
  header compared in constant time on every `POST`, `PATCH` and `DELETE`. State-changing requests
  also require an allowed `Origin`.
- The browser reaches the API same-site: Vite's dev proxy locally and a Vercel rewrite in
  deployment. A directly cross-site API origin would require `SameSite=None; Secure` and is not
  the default.
- Sign-in attempts are rate limited per account: 10 attempts per 15 minutes, using an in-memory limiter. General per-session API limits arrive with the shipment endpoints; the limiter does not survive a restart and does not coordinate across instances.

## Consequences

- No token is stored in `localStorage` or exposed to JavaScript; server-side revocation works
  without a denylist.
- The frontend API client must send the CSRF header on mutations, and the session collection needs
  pruning of expired records.
- The single-instance in-memory rate limiter is a documented Phase 1 limitation; shared limits
  need shared storage in Phase 6.
- Bearer access tokens with a refresh flow were rejected for Phase 1: more moving parts for the
  same guarantees.
