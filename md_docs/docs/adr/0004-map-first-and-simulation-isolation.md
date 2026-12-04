# ADR 0004: Map-first operations and isolated simulation

- Status: Accepted
- Date: 2026-12-03

## Context
The project requires shipment tracking and the owner explicitly requires all shipment actions to be map-based. Real integrations may not be available during development, testing or demonstrations.

## Decision
Make the map the primary operational workspace. Every shipment mutation must have geographic context. Provide a simulation mode that generates synthetic events through the same safe processing pathway but cannot invoke real-world integrations. Tag all data with mode/source and exclude simulation from live analytics by default.

## Consequences
- UI design and API contracts must preserve geographic context.
- Location provenance/freshness must be visible.
- Simulation is a core testing capability, not a separate toy page.
- Live/simulation separation needs automated tests.
