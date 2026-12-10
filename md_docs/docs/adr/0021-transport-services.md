# ADR 0021: Transport services are a catalogue; an order carries a service level

- Status: Accepted — 2026-12-06. Catalogue, order service level, leg stamping and
  promised time are implemented. Capacity **splitting** (one order leg split across
  vehicles by service capacity) is slice N4 and is not yet enforced.
- Related: ADR 0012 (legs), ADR 0020 (network zones), ADR 0022 (journey).

## Context

The owner asked for "transport service possibilities for types of order". Before this
ADR an order had no transport concept at all: dispatch created one delivery leg per
allocation with `expectedDeliveryAt = requestedDeliveryTo` (or null). Nothing recorded
whether the goods were promised by road, air, express or scheduled, and there was no
way to say "this service cannot carry more than N units".

## Decision

### 1. `transportServices` belongs to the organization

```
{ organizationId, code, name, mode: road|rail|air|sea,
  serviceLevel: standard|express|scheduled,
  transitHours, capacityUnits|null, active, notes,
  createdAt, updatedAt }
```

- `code` is unique per organization (`ROAD-24`), normalized to upper case.
- `transitHours` is the door-to-door transit for one leg of this service. It is the
  only source of a computed promise; it is never inferred from distance (no routing
  provider is on the correctness path yet).
- `capacityUnits` is the per-leg capacity and it is **enforced** (slice N4). When a hop's
  quantity exceeds it, dispatch and the receive gate create `ceil(quantity / capacity)`
  shipment legs — parts — that share the hop's plan row, each carrying `partIndex`,
  `partCount` and its own `quantity`. The parts always sum exactly to the hop quantity,
  each part has its own reference and its own stock movement, and a hop is only received
  when every part has arrived. `null` keeps one leg per hop.
- The catalogue is read with `GET /api/v1/transport-services` (active by default,
  `?includeInactive=true` for the full list) and written by `ORDER_WRITE`.

### 2. An order carries `serviceLevel` and may pin a service

- `customerOrders.serviceLevel` is `standard|express|scheduled`, default `standard`.
- `customerOrders.transportServiceId` is optional. If set, the service must be active,
  belong to the organization, and its `serviceLevel` must match the order's (omitted
  level is taken from the service). A mismatch is a validation error, not a silent
  override.
- The service level is copied onto every leg at dispatch, with the service id, so a
  journey can explain the promise even after the catalogue changes.

### 3. Promise

At dispatch, each leg's `expectedDeliveryAt` is:

1. the customer's `requestedDeliveryTo` when one was given (the customer's window wins);
2. otherwise `dispatch time + service.transitHours`;
3. otherwise null (no service, no requested window).

The journey reports `eta.basis = requested | service | unknown`, so the UI never
presents a computed transit as a customer commitment.

### 4. Defaults and boundaries

- No services are seeded. An organization that never creates one still works: orders
  carry a service level, and dispatch leaves the promise as the requested window.
- Transport services are **reference data**, not a money system: no tariffs, invoices
  or settlement (ADR 0011 boundary). A later cost model may rank services, but cannot
  become billing inside the control tower.

## Consequences

- Orders can be filtered/grouped by service level once the read is extended.
- `GET /api/v1/orders/:id/journey` can answer "why this ETA" with evidence.
- A pinned service with a longer transit than the customer window is **not** rejected;
  the requested window remains the promise and the journey shows `basis: requested`.
  Rejecting such orders would be a commercial rule we have not been given.
- Capacity is visible in the catalogue but not enforced until N4; the workstream exit
  criteria call this out so the gap cannot be mistaken for done work.

## Rejected alternatives

- **Free-text `service` on the order.** No catalogue, no capacity, no ETA evidence.
- **Service level only, no catalogue.** Cannot express "air express carries 10 units".
- **Compute transit from great-circle distance.** No road/air network, no provider, and
  it would look authoritative while being wrong.
- **Make service selection mandatory.** Breaks every existing order and the quick
  placement flow for a field the operator may not know yet.
