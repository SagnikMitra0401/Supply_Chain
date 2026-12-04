# ADR 0005: Abstract map, tile, geocoding and routing providers

- Status: Accepted
- Date: 2026-12-03

## Context
Leaflet can render interactive maps but does not itself provide unlimited production tiles, geocoding, routing or traffic. Public tile services have usage policies.

## Decision
Use Leaflet as the initial map renderer and define provider interfaces for tiles, geocoding and routing. Select a tile/routing provider after reviewing terms, rate limits, coverage, attribution and cost.

## Consequences
- Avoid provider lock-in.
- Map functionality may be limited until geocoding/routing providers are configured.
- Do not treat public OpenStreetMap tile servers as free unlimited production infrastructure.
