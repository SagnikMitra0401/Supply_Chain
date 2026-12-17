# ADR 0024 — A customer cancels an order that has not left a hub

- **Status:** accepted (2026-12-13)
- **Context:** ADR 0023 §C7 confirmed a portal order at placement and left cancellation,
  refund and exchange out of that slice. The first real order flow then had no way for the
  customer to withdraw a request they had just placed, and the tower had to do it for them.
- **Decision owners:** product owner (order flow), engineering.

## Decision

A portal user may cancel an order of their own account while no stock has left a hub. The
portal route is a thin gate over the operator's existing cancel store method; it does not
re-implement release or invent a second order status.

## Rules

1. **Scope is the account.** The order is read with the membership's `customerAccountId`.
   A foreign id is `404 ORDER_NOT_FOUND`, never `403`, so an id probe learns nothing.
2. **A reason is required.** A missing or unknown reason is `400 REASON_REQUIRED`. Since
   C14 (2026-12-15) the customer sends a code from a fixed list (`ordered_mistake`,
   `wrong_items`, `no_longer_needed`, `duplicate`, `other`) and an optional note of at most
   500 characters. The code and note are kept in a `customer.order_cancelled` audit entry
   with the order id and the actor, **and** stored on the order as
   `cancellation { reasonCode, note, by, at }`. A tower cancel takes an optional note and
   stores `reasonCode: 'operator'`.
3. **Release is the same movement.** The route calls the store's `cancel`, which appends
   `reservation_release` for every `reserved` allocation and marks the order `cancelled`.
   Stock therefore returns to the sourcing hub once, and the ledger stays the only truth.
4. **After dispatch it is a return, not a cancel.** When any allocation is already
   dispatched the store refuses with `ALLOCATION_DISPATCHED`; the portal translates that to
   `409 ORDER_ALREADY_SHIPPED` with a plain sentence that names the next step. A transfer
   leg cannot be undone by cancelling an order because the units are already in transit
   (ADR 0022).
5. **No new status.** The customer view already maps a cancelled order to the `cancelled`
   stage; no stored counter or extra collection is added. The portal timeline ends with
   `Cancelled: <reasonLabel>` (plus the note when given); the tower queue and detail show
   the same line. A cancelled order without a stored reason reads plain `Cancelled`.
6. **The tower keeps its own cancel.** Operators cancel with `order.write`; the portal adds
   no permission to a customer membership (`order.place` remains the only write).

## Consequences

- Refund and exchange remain out of scope: there is no payment step to reverse.
- A cancelled order stays in the customer's history with its stage, so the record is not
  hidden.
- The route is audited, and the order itself now carries the reason (C14), so the tower
  queue and the customer timeline answer "why was this cancelled" without the audit log.

## Proof

`backend/test/fulfillment/portal-api.test.js` covers: a missing or unknown reason code, a
foreign order, a pending order (cancelled, reason stored on the order, portal timeline,
tower read, audit), an operator cancel, an allocated order (reservation released), and a
dispatched order (`409 ORDER_ALREADY_SHIPPED`, nothing stored).
`backend/test/domain/cancellation.test.js` pins the list and the validators;
`backend/test/http/portalResources.test.js` pins the cancelled timeline, including the old
order without a reason. `frontend/test/portal/portalState.test.js` pins the reason list and
the stages that still offer the action; `frontend/test/components/portalApp.test.jsx` pins
the reason select, the note and the post-cancel notice;
`frontend/test/components/ordersRoute.test.jsx` pins the tower queue and detail lines.
