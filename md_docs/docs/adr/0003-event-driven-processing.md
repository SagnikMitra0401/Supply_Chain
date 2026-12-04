# ADR 0003: Use durable events, outbox relay and BullMQ

- Status: Accepted
- Date: 2026-12-03

## Context
Tracking events may be duplicated, delayed, reordered or retried. A database write followed by an independent queue publish can lose notifications if the process crashes between operations.

## Decision
Persist event history and an outbox record atomically where MongoDB transaction support is available. Relay outbox records to BullMQ using deterministic job IDs. Consumers are idempotent and assume at-least-once delivery.

## Consequences
- More moving parts than a direct synchronous write, but better recovery.
- Outbox relay and dead-letter operations need monitoring.
- Do not claim end-to-end exactly-once delivery.
- Replay and snapshot rebuild tools are required.
