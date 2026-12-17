# ADR 0026: Stock transfers for network replenishment

- Status: Accepted — 2026-12-16. Implemented as slice I2 in
  `WORKSTREAM_INVENTORY_NETWORK.md`.
- Related: ADR 0011 (ledger boundary), ADR 0014 (pooled capacity, FEFO), ADR 0019
  (storage areas), ADR 0020 (hub hierarchy and flow rules), ADR 0021 (transport
  services and capacity), ADR 0022 (order journey, legs and the receive gate).

## Context

Replenishment suggestions (N7b) tell a minor or satellite what it should receive from
its major, but before I2 the only hub-to-hub transfer in the system was a hop of a
customer order. A zone major could not restock a minor, a minor could not return
surplus to its major, and two majors could not exchange stock between zones unless a
customer order happened to demand it. The owner wants a network of hubs that gathers
supplies and sends out deliveries: stock must move **before** demand, on the same
ledger and hierarchy rules as every other movement.

## Decision

### 1. A stock transfer is its own aggregate

New collection `stockTransfers`. One product per transfer; several products are
several transfers. Fields: `organizationId`, `mode`, `reference`
(`ST-<YYYY>-<6 digits>`, unique per organization and mode), `productId`, `quantity`,
`fromHubId`, `toHubId`, `status`, `currentHopIndex`, `hops[]`, `transportServiceId`,
`suggestionBasis`, `createdBy`, timestamps. Each hop carries its `fromHubId`,
`toHubId`, from/to storage area, `status` (`planned | in_transit | received`),
`shipmentIds` and `receivedAt`. The transfer is `in_transit` until its last hop is
received, then `received`. There is no cancellation after departure, for the same
reason as an order transfer: the units are already out of the source hub.

### 2. The first hop leaves at creation (owner decision)

Creation writes `transfer_out` for the first hop in the same transaction as the
transfer document and its shipment legs. No hold movement type is added and ADR 0011
is unchanged. The source's `available` stock is checked before the write and the
existing ledger invariant still refuses a movement that would make it negative; the
source storage area row is touched inside the transaction so two concurrent
transfers conflict and retry, and cannot oversell the source.

### 3. Legal routes are the ADR 0020 edges and nothing else

`backend/src/domain/stockTransfers.js` owns the pure rules:

- major ↔ major between zones (the inter-zone exchange);
- major ↔ a minor in its own zone;
- major ↔ a satellite whose parent it is;
- minor or satellite → its own or parent major (surplus return).

A request that needs more than one edge (for example minor surplus → own major →
foreign major → foreign minor) is planned as an ordered hop chain. Only the first
hop is created; the receive gate releases the next hop. A hub outside the hierarchy
or the same source and destination is refused (`SAME_HUB`, `NO_TRANSFER_ROUTE`).

### 4. The ledger is the same ledger

The first hop and every later hop write existing `transfer_out`; receipt writes
`transfer_in`. Movements carry `refType: 'stock_transfer'` and the transfer id.
Source batches are chosen FEFO (earliest expiry first, never expired), and the
receiving hub books into a new batch that carries the source lot code and expiry.
The receiving hub must be attached to a storage area (`HUB_STORAGE_REQUIRED`); pooled
capacity is checked at receipt (`ZONE_CAPACITY_EXCEEDED`) and serialized by touching
the destination storage area row, exactly like a manual receipt. A receipt refused
for capacity leaves the leg open and nothing is written at the destination.

### 5. A stock transfer hop is a real shipment leg

Each FEFO source-batch load of a hop becomes a `shipments` document with
`kind: 'transfer'`, `orderId: null`, `stockTransferId`, `hopIndex`,
`partIndex`/`partCount`, `quantity` and `sourceBatchId`; a transport service with
`capacityUnits` splits any load larger than one vehicle into further parts
(ADR 0021 / N4). Part quantities sum to the hop. Because these are ordinary
transfer legs for the same map and list, a stock transfer appears on the Shipments
map and list (owner decision) and cannot be completed or cancelled through the
generic status route.

### 6. One receive gate for both sources

`POST /api/v1/shipments/:shipmentId/receive` branches on the shipment: an order
transfer leg releases the next order hop; a stock transfer leg marks its hop received
and releases the next planned stock-transfer hop. A split hop releases the next hop
only when every part has arrived. Receiving twice still answers
`409 TRANSFER_ALREADY_RECEIVED`; the stock transfer row is touched on every partial
receipt so two simultaneous arrivals of one hop serialize.

### 7. Read and write API

- `POST /api/v1/inventory/transfers` (`inventory.write`, CSRF): body
  `{ productId, fromHubId, toHubId, quantity, mode?, transportServiceId?,
  suggestionBasis? }`; answers `201` with the transfer resource.
- `GET /api/v1/inventory/transfers?hubId=&mode=&limit=` (`shipment.read`): transfers
  that start or end at `hubId`, newest first.
- Every read, write and ledger row is mode-scoped; simulation transfers use
  simulation movements only and never appear in live stock, the live overview or
  the live transfer list.

### 8. Stock tab

The admin Stock tab offers **Send transfer** on a replenishment suggestion (product,
from hub, to hub and quantity pre-filled) and **New transfer** for a manual move. A
transfer list for the selected hub shows status and a **Receive** button per open
leg into that hub. The I1 overview counts the open legs as in transit from the real
shipments.

## Consequences

- `GET /api/v1/inventory/overview` in-transit units now include open stock transfer
  legs joined through `stockTransfers` as well as order legs joined through
  `orderLegPlans`.
- Shipment resources carry `stockTransferId` and `hopIndex`; the Shipments detail
  receive panel works for both order and stock transfer legs.
- A minor restocks from its major on a suggestion without creating a customer order,
  a reservation, a purchase order or any money record.
- Returns and the per-hub stock policy (I3) remain separate slices; I2 keeps the
  product reorder point as the suggestion basis.

## Rejected alternatives

- **Hold the stock first and dispatch later.** Needs a new hold movement type and an
  ADR 0011 amendment. The owner chose immediate departure at creation.
- **Reuse `customerOrders` and `allocations` for replenishment.** Would tie internal
  stock moves to fake customer demand, add reservations that expire, and leak
  replenishment into the customer-facing order queue.
- **A separate ledger or a stock counter for transfers.** Breaks the single fold
  rule (ADR 0011) and the I1 overview's guarantee that every figure comes from the
  ledger.
- **Keep transfers only in the Stock tab.** The owner wants them on the Shipments
  map and list like any other transfer in transit.
