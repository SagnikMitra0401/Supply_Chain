# ADR 0025 — Saved delivery addresses per customer account

**Status:** Accepted — 2026-12-14
**Context:** C9 in `WORKSTREAM_PHASE3_5_NETWORK.md`

## Context

A customer account held one `defaultDestination`. Every portal order therefore ended at the
same point, and the network gave the same plan for every order. Real demand arrives at a
site the customer chooses; a depot, a shop and a factory are different destinations with
different coverage, different hubs and different promises.

The portal also had no way to send a site without sending coordinates, and the preview
accepted a raw `destination` from the browser. A point from the client would let a customer
price a delivery for any place on the map, not one the account owns.

## Decision

1. **A site is organization-owned data of one account.** `customerAccountAddresses` holds
   the label, point, contact and `isDefault`. Every read and write carries the
   `customerAccountId` from the membership, so a foreign site id is `404`, never `403`.
2. **The portal sends an id, not a point.** Catalogue bands, the sourcing preview and
   checkout take `addressId`. The server resolves the point from the saved site. A raw
   `destination` in the portal preview is refused with `400 ADDRESS_SELECTION_REQUIRED`.
3. **The first site is the default.** Setting another default is one write that clears the
   old flag and sets `customerAccounts.defaultDestination` to the same point and label. The
   tower and the portal therefore read one truth. An account with no saved site keeps
   working from its destination, so no data migration is needed.
4. **The order keeps a copy.** Checkout writes `customerAddressId` and
   `deliveryAddress { label, point }` onto the order. Editing or deleting the saved site
   later never rewrites history, and the planner still reads `destination`, which is the
   same point the customer chose.
5. **The customer sees names only.** A portal address resource carries `id`, `label`,
   contact fields and `isDefault`. The point stays on the server; the leak guard covers the
   new payload.

## Consequences

- A customer can add a site from the portal with a name and map coordinates, and can mark
  any saved site as the default. The operator's customer form still creates the first
  destination; the first portal site becomes the default when the list is empty.
- The catalogue and preview now answer for the chosen site, so two sites can show different
  availability bands and different promises from the same account.
- `GET /portal/addresses` is a new read; `API_REALTIME.md` and `DATA_MODEL.md` carry it.
- The 20-site bound keeps a picker usable and puts a named error on the 21st.

## Alternatives rejected

- Free-text address at checkout. It needs a geocoder, which this release does not have, and
  it cannot be scoped to the account.
- Letting the browser send a point. It would price a delivery to an address the account does
  not own.
- Storing the address only on the order. The customer could not keep a list, and every order
  would repeat the input.
