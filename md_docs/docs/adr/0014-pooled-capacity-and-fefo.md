# ADR 0014: Pooled hub capacity and FEFO spoilage policy

> **Renamed by workstream N6 (2026-12-10).** This ADR says "zone" where the code now says
> **storage area** (`storageAreas`, `storageAreaId`, `/api/v1/storage-areas`). The decision
> is unchanged. "Network zone" (ADR 0020) is a different, geographic concept.

- Status: Accepted
- Date: 2026-12-06

## Context

A hub with 10 units of capacity does not dedicate all 10 to one product; it holds
several kinds at once, sharing the same space. Capacity is a pooled resource, and
different products may need different storage conditions (ambient, cold,
hazardous). Stock also expires: batches spoil, and serialised goods that sit
unused lose value.

Capacity and spoilage are deterministic constraints, not predictions.

## Decision

- Capacity is modelled per `hubZone` (for example ambient, cold), not per product.
  A zone has `capacityUnits` and holds many products. Occupancy is
  `sum(onHand + reserved + inbound)` across every product assigned to the zone.
- Any allocation or transfer must pass a pooled capacity check:
  `occupancy + requested ≤ zone.capacityUnits`. A request that does not fit is
  rejected or **partially filled**, never silently truncated. A partial fill is a
  legitimate cause of split orders (ADR 0012).
- Batches carry `expiryAt` where the product has shelf life and, for serialised
  goods, a serial identity. A product defines a `shelfLifeBuffer` — the fraction
  of shelf life before which stock is "at risk".
- Dispatch is **FEFO** (first-expired-first-out) for perishable batches,
  independent of receipt order.
- Spoilage and obsolescence are movements, not deletions. A `write_off` records
  the batch, quantity, reason (`expired`, `damaged`, `obsolete`) and actor. A batch
  past expiry is not sellable and cannot be allocated.
- Wastage is a first-class KPI: write-off rate by product, hub and region feeds
  replenishment targets.

## Consequences

- Allocation becomes a pooled, knapsack-like constraint: more realistic and
  slightly harder than a per-SKU check.
- "Is there room?" always means "across the zone", and the UI must show a zone
  near its limit before an operator tries to add stock.
- High write-off on a product is itself a signal that supply exceeds demand or
  that lead time is too long.
