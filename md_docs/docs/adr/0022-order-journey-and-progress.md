# ADR 0022: Order journey is a derived read model, including hub-to-hub legs

- Status: Accepted — 2026-12-06; hub-to-hub execution added 2026-12-07 (workstream N5).
  The read model, stages, endpoint, UI and transfer execution are implemented.
- Related: ADR 0012 (legs), ADR 0020 (hierarchy), ADR 0021 (transport services).

## Context

The owner needs to see how far an order has progressed **not only to the customer but
also from hub to hub**. Today the only signal was `customerOrders.status`, which jumps
to `fulfilled` at dispatch — before anything has moved — and says nothing about a
minor hub receiving from its major, or a linehaul between zones.

A stored `stage` counter on the order would be a second source of truth: it would
have to be updated by dispatch, receiving, tracking ingestion and every correction,
and any missed update would be a permanent inconsistency. The workspace already
derives stock from a ledger (ADR 0011) for exactly this reason.

## Decision

### 1. Journey is computed, never stored

`backend/src/domain/journey.js` builds the journey from:

- `customerOrders` (placed time, status, destination, service level),
- `allocations` (which hub/batch reserved how much, when),
- `shipments` legs (`transfer`, `delivery`, `return`; status and timestamps),
- hubs and the destination network zone, for names and roles.

`GET /api/v1/orders/:id/journey` returns `{ order, stage, progressPercent, stages[],
legs[], route, eta }`. `GET /api/v1/orders` embeds a two-field summary
(`progress.stage`, `progress.percent`) computed the same way. There is no
`orders.stage` column and no event that must be replayed to repair it.

### 2. Stages

`placed → allocated → dispatched → in_transit → at_hub → delivered` (plus
`cancelled`). `at_hub` is included only when a transfer leg exists, so a direct
delivery does not show a meaningless stop.

- A stage is **done** when its timestamp exists (allocation created, first leg
  created, first leg moved, transfer legs all delivered, all delivery legs delivered).
- The **current** stage is the first stage without a timestamp. A dispatched order
  therefore reads "dispatched, 60%" while the next leg waits at the hub — it is not
  called delivered just because the order is `fulfilled`.
- `delivered` requires every delivery leg to be `delivered`. One arrived leg among
  several moves the journey to `in_transit`, never to `delivered`.
- `cancelled` keeps whatever stages were observed; nothing is marked current.

### 2a. `status` is dispatch state, the journey is where the order is

An order's stored `status` (`placed → allocated → fulfilled`, or `cancelled`) records how
far dispatch got: `fulfilled` means every line has left its hub. It says nothing about
whether the stock has arrived. The workspace therefore labels an order with its **journey
stage** (`Placed / Allocated / Dispatched / In transit / At destination hub / Delivered /
Cancelled`) and shows the stored status only as a note ("dispatch: every line dispatched").
An order must never read "fulfilled" while its journey is still at a hub.

Receipt is the only way a transfer becomes delivered. The generic `POST /shipments/:id/status`
route refuses `delivered` on a transfer (`409 TRANSFER_REQUIRES_RECEIPT`) and refuses
`cancelled` once the units have left the source hub (`409 TRANSFER_CANNOT_BE_CANCELLED`), so
the journey can never report `at_hub` while the destination hub holds nothing.

### 3. Legs and route

The journey lists actual legs with id, reference, kind, status, service level, origin
hub, destination hub or customer, expected time and delivered time. Each leg also carries
its position in the plan (`hopIndex`/`hopCount`, read from `orderLegPlans`) and the zone
name behind each hub, so a cross-zone hand-off reads as "Pune Major (Deccan) → Kolkata
Major (Bengal)" and not as two bare hub names. `route.sources` is the set of hubs that hold
the allocations, with their roles and zone names; `route.destinationZone` is the zone whose
major is nearest the destination (ADR 0020 §6). Together they answer "from which hub,
through which zone, on which hop" without inventing a route that no leg records.

`eta` is the promise the order is currently working to. While the customer leg does not
exist yet it is the open transfer leg's `expectedDeliveryAt` with `basis: 'transfer'`; once
the delivery leg exists it is that leg's promise (`basis: 'service'` or `'requested'`). An
order must never report no ETA while one of its legs has one.

### 4. Hub-to-hub movement

A transfer leg is a shipment with `kind: 'transfer'`, `fromHubId` and `toHubId`. The
journey shows it exactly like a delivery leg and uses it for `at_hub`.

### 5. Execution (workstream N5, capacity split N4)

A hop becomes one leg per vehicle-load: when the service's `capacityUnits` is smaller than
the hop quantity the hop leaves as `ceil(quantity / capacity)` parts sharing the plan row,
each with its own quantity, reference and stock movement (workstream N4). Receipt is per
part, but the hop is `received` — and the next hop released — only when the last part has
arrived; the next hop then dispatches from the batches its parts landed in. The journey
reports `delivered` only when every delivery leg is delivered, whatever the part count.

- **Plan first.** At dispatch `backend/src/domain/legPlan.js` computes the hub chain per
  allocation and the store writes `orderLegPlans` rows before creating any leg. Rules:
  stock at the zone major with a destination inside a minor's coverage → transfer major →
  that minor, then delivery; cross-zone → transfer major → major; a minor or satellite
  consolidates at its own major first. A hub can only receive a transfer into a storage
  area attached to it, so capacity is never invented. With no network zone configured
  the plan is a single delivery leg — the pre-N5 behaviour.
- **One hop at a time.** Dispatch creates only `hopIndex` 0: a transfer writes
  `transfer_out` at the source and a `transfer` leg; a delivery writes `dispatch` and a
  `delivery` leg. Later hops stay `planned`.
- **Receive gate.** The Shipments detail panel offers the same receipt as the order journey
  (`Receive at <hub>`), because the operator often has the transfer selected on the map. Both
  call `POST /api/v1/shipments/:id/receive`, which writes `transfer_in` into the
  planned storage area at the receiving hub (as its own batch), marks the transfer
  delivered, and releases the next hop in the same transaction. The customer delivery
  leg therefore cannot exist before the receipt. A second receipt is refused with
  `TRANSFER_ALREADY_RECEIVED`, so the movement is never double counted.
- **Ledger truth.** `committed` subtracts `transfer_out` as well as `dispatch`, so a fully
  allocated batch can leave its hub without making `available` negative.
- **Intermediate hops.** A cross-dock (`transfer_in` then `transfer_out` in one action)
  nets to zero at the intermediate hub, which is the physical truth of goods that are
  never stored there.
- **Between hops the journey reads `dispatched`**, because `at_hub` means every transfer
  leg on the order has arrived; the delivered hop stays visible in the leg list.

### 6. Honesty rules

- Progress describes records, not expectations: no stage is shown for a leg that does
  not exist.
- ETA is labelled `requested`, `service` or `unknown` (ADR 0021); a computed service
  transit is never labelled as the customer's promise.
- A delayed or exception leg does not rewrite history: the stages already reached stay
  done and the leg status carries the problem.

## Consequences

- The order queue shows `stage · percent` plus the hubs that hold the stock with their
  zones; the selected order shows a progress bar, stages with timestamps, source hubs with
  roles, destination zone with its major and each leg. One shared mapping
  (`frontend/src/fulfillment/orderRoute.js`) labels hubs in both places.
- A hub-to-hub transfer is received from the shipment detail panel or from the order
  journey; neither can complete it any other way.
- Recomputing is cheap (one order's rows) and always consistent with dispatch,
  receiving and tracking updates that write the underlying records.
- `progressPercent` changes meaning only if stage definitions change; it is a display
  aid, never used in allocation or billing logic.
- Tests can assert stages from fabricated rows (`test/domain/journey.test.js`) and from
  a real dispatch (`test/fulfillment/fulfillment-api.test.js`).

## Rejected alternatives

- **Store `orders.stage` and update it from every handler.** Duplicate truth, missed
  updates after a restart, and corrections would need a repair job.
- **Use shipment `status` as order status.** One order can have several legs with
  different states; the aggregate would be wrong for split deliveries.
- **Treat `fulfilled` as delivered.** It means "handed over at the hub", not "customer
  received"; the owner explicitly wants progress beyond that point.
- **Fabricate transfer legs from allocation distance.** A leg that no stock movement
  backs is a lie on the map and in the journey.
