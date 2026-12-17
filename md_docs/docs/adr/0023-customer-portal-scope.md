# ADR 0023 — Customer portal identity and scope

**Status:** Accepted — 2026-12-12
**Context:** C1–C6 in `WORKSTREAM_PHASE3_5_NETWORK.md`

## Context

Orders were typed by an operator with an invented reference and no customer. That
makes the hub network answer a question nobody asked, and it leaves the promise with
nobody. The warehouse side already exists (stock, receipts, write-offs, transfers), so
the missing side is demand.

Two shapes were possible. A warehouse-first build would deepen inbound replenishment
and simulate the customer. A customer-first build turns the existing order queue into
real demand and lets the network answer it. The second is smaller, because the
allocation, journey and portal-facing data already exist.

## Decision

1. **A customer account is organization-owned data, not an identity.** `customerAccounts`
   holds the code, name, contacts and default destination. It grants nothing by itself.
2. **A portal user is a membership with role `customer` and a `customerAccountId`.** The
   role holds `order.place` and `portal.read` only. It cannot read shipments, hubs,
   stock, analytics, the audit trail or another customer. The scope is read from the
   membership on every request; a query parameter is never trusted.
3. **A portal order is a request.** It is created with `acceptance.state = 'pending'`
   and `placedVia = 'portal'`. A planner accepts it (which runs the existing
   allocation) or declines it with a reason. An operator-placed order is accepted on
   creation, so the existing flow is unchanged.
4. **One sourcing rule answers both sides.** `POST /orders/sourcing-preview` and
   `/portal/sourcing-preview` read the same coverage rule as `allocate`, and the
   allocation alone writes. A promise shown to a customer is therefore a promise the
   warehouse can keep, and the preview writes nothing.
5. **Customers get a translation, not internal vocabulary.** `domain/customerView.js`
   maps every internal journey stage to one of six customer stages and a delayed
   overlay. Hub names, storage areas, batch ids, raw quantities and error codes never
   cross into a portal response; availability is a band.
6. **The portal is a second shell, not a role filter.** The client renders it when the
   active membership role is `customer`. No router and no new dependency: the choice is
   a branch after the session loads.

## Consequences

- The order queue gains an `Incoming` view; everything else about allocation, journey,
  legs, holds and the ledger is untouched.
- A portal order cannot be edited or cancelled by the customer after acceptance. That
  is deliberate for this slice and matches common portal behaviour.
- Top-level navigation shrinks from five tabs to three (Shipments, Orders, Network),
  because the customer side removes the need to keep demand and facility admin apart.
- Adding a role touches the permission matrix test and any role label list; both are
  updated in the same change.
- `memberships.customerAccountId` is nullable, so every existing membership stays valid
  and no data migration is required. Existing orders keep `customerAccountId: null`
  and are read as operator orders.

## Alternatives rejected

- A public tracking link. `PROJECT.md` §6 excludes unrestricted public tracking pages,
  and it would bypass organization authorization.
- A separate portal service. It would duplicate auth, CSRF and the order queue.
- Letting the customer pick the hub. The network decides service; a customer choosing a
  facility would bypass coverage and capacity rules (ADR 0020).
