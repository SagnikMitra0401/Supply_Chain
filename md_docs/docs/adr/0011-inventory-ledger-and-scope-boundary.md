# ADR 0011: Inventory is an append-only movement ledger; WMS and money boundaries

- Status: Accepted
- Date: 2026-12-06

## Context

The product is moving from shipment visibility to fulfillment: deciding which hub
can serve an order, reserving stock, transferring between hubs and handing off to
delivery. That requires knowing how much of a product is at each hub.

A mutable `onHand` counter is unsafe under the concurrency this system will meet:
two orders can reserve the last unit at the same time, a transfer can fail
partway, and late or duplicated events can corrupt the count with no way to
reconstruct it. `AGENT_RULES.md` §8 already requires that current state be
derivable from history and that events be idempotent.

`PROJECT.md` §6 rules out a full WMS/ERP replacement, so that boundary must be
explicit rather than assumed.

## Decision

- Stock is derived, never stored as a bare counter. `inventoryMovements` is an
  append-only collection. Every change is a movement with a `type`:
  `receipt`, `reservation`, `reservation_release`, `allocation`,
  `transfer_out`, `transfer_in`, `dispatch`, `return_quarantine`,
  `return_restock`, `write_off`.
- The ledger key is `(organizationId, mode, hubId, productId, batchId)`. **`mode` is part of
  the key**, not only a field on the order, so simulated and live stock can never fold into
  the same total (`AGENT_RULES.md` §5, `EVENT_PIPELINE.md` §9).
- `available = onHand − reserved − allocated`, computed by folding movements for the full
  ledger key above. Cached projections are allowed but must be rebuildable from the ledger.
- Stock is tracked at **batch** granularity, not only product (see ADR 0014). A
  product's level is the sum of its batches.
- Reservation correctness is enforced with an atomic conditional update or a
  transaction. A movement that would take available below zero is rejected with a
  domain error, never silently clamped.
- In scope: on-hand and available-to-promise per hub, reservations, transfers,
  receipts, returns and write-offs.
- Out of scope and deferred, not forbidden: bin locations, pick waves, put-away,
  cycle counts, labour management, supplier purchase-order workflow, and every
  money flow (pricing, invoicing, refunds, credit notes). Batch and expiry data
  are in scope; price fields are not.

## Consequences

- Every stock figure is explainable and auditable by replaying movements.
- A reconciliation job can rebuild a projection and detect drift.
- Writes on the hot path must be transactional, so the event vocabulary in
  `EVENT_PIPELINE.md` must carry the movement events.
- Anything that needs a number the ledger cannot produce is out of scope until a
  later ADR adds the movement type.
