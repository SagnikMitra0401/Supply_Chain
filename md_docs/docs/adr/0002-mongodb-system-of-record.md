# ADR 0002: MongoDB is the operational system of record

- Status: Accepted
- Date: 2026-12-03

## Context
MongoDB Atlas is explicitly required. Shipment events and current shipment state are document-oriented, and aggregation pipelines are a stated core skill.

## Decision
Use MongoDB Atlas for organizations, users/memberships, shipments, tracking events, carriers, hubs, outbox, audit records and simulation metadata. Do not add PostgreSQL to the MVP without a concrete relational requirement.

## Consequences
- Aggregation pipelines are first-class and tested.
- Indexes and document growth must be monitored.
- Event history and current snapshot are separate.
- Redis is not authoritative business storage.
