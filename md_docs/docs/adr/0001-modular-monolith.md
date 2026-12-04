# ADR 0001: Start with a modular monolith

- Status: Accepted
- Date: 2026-12-03

## Context
The owner is familiar with React and Node but is new to several production architecture practices and will use AI coding agents. Starting with many independently deployed microservices would increase operational complexity before scale or team boundaries justify it.

## Decision
Use one modular Node.js codebase with separate API and worker entry points. Keep domain modules and adapters isolated. Extract services only when supported by measured scaling, security or ownership needs.

## Consequences
Positive:
- Easier local development and debugging.
- Shared contracts and domain logic.
- Lower initial deployment overhead.
- Clear future extraction boundaries.

Trade-offs:
- API and worker may share a deployment/repository lifecycle initially.
- Module boundaries must be enforced through code review and tests.
