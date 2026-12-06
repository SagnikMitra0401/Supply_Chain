# ADR 0012: An order is the fulfillment aggregate; shipments become legs

- Status: Accepted
- Date: 2026-12-06

## Context

Today `shipments` is the top-level object and a shipment moves point-to-point.
Fulfillment introduces:

- orders that may need stock from more than one hub (split allocation);
- transfers between hubs (hub → hub), distinct from delivery (hub → consumer);
- returns (consumer → hub), a reverse leg;
- reserve-then-dispatch, where goods are held before a transport record exists.

A single undifferentiated `shipment` cannot express "order 1 fulfilled by three
legs of two kinds" without overloading fields.

## Decision

- `customerOrders` is the parent aggregate, with `orderLines`
  (`productId`, `quantity`). An order has one destination and one requested
  delivery window.
- `allocations` bind an `orderLine` to a `hubId` and `batchId` with a quantity and
  a status (`proposed`, `reserved`, `dispatched`, `cancelled`). One order line may
  have several allocations when no single hub can serve it — because of pooled
  capacity (ADR 0014) or insufficient stock.
- Shipments gain a `kind`: `transfer` | `delivery` | `return`. A `transfer` links
  `fromHubId` → `toHubId`; a `delivery` links `fromHubId` → the order destination;
  a `return` links the consumer back to a hub.
- The order-to-shipment relationship is one-to-many. A shipment remains a transport
  record; it is no longer the fulfillment aggregate.
- Existing Phase 1 endpoints and resources keep working. A shipment created
  without an order is still valid and defaults to `kind: delivery` with no order
  reference, so this is an additive change, not a rewrite.

## Consequences

- `GET /shipments` and the map layer stay shipment-shaped; the UI can add order
  context without breaking the current contract.
- A multi-leg order is rendered as several markers/legs, one per shipment.
- Analytics gain order-level measures (fill rate, split rate) on top of the
  existing shipment measures.
- Every new fulfillment table is organization-scoped like the existing ones, so
  the tenant matrix extends rather than changes.
