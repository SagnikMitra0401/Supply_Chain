# ADR 0006: Repository layout, package manager and local services

- Status: Accepted
- Date: 2026-12-03

## Context

`ROADMAP.md` Phase 0 requires an agreed folder structure, package manager and local
database/Redis setup. The stack itself is already fixed by `README.md` (React + Vite, Express,
MongoDB, Redis/BullMQ). The frontend is deployed on its own (Vercel deploys only the frontend
root directory), and the backend API and worker entry points stay in one Node codebase.

## Decision

- One repository with two independent npm packages: `frontend/` and `backend/`.
- No npm workspace, monorepo tool, task runner or shared package in Phase 0. Each package is
  installed, linted, tested and built on its own, which keeps Vercel's frontend root directory
  and Render's backend root directory unambiguous.
- npm with a committed `package-lock.json` per package.
- JavaScript with ES modules (`"type": "module"`) and Node.js 22 or newer.
- Local MongoDB runs as a single-node replica set through `docker-compose.yml` because the
  event/outbox design needs multi-document transactions. Redis is provisioned by the same file
  but is not connected until Phase 2.
- Linting uses ESLint flat config, one config per package; Prettier configuration is shared at
  the repository root. Backend tests use the built-in `node:test` runner; frontend tests use
  Vitest, which already ships with Vite.

## Consequences

- Two install steps and no shared code initially. Cross-package contracts are documented in
  `docs/API_REALTIME.md` rather than imported, until duplication actually hurts.
- Any future shared module needs a new decision; it must not silently become a published package.
- Transactions depend on a replica set. A standalone MongoDB is a documented fallback for
  non-transactional work only, never a silent replacement for the transactional outbox.
