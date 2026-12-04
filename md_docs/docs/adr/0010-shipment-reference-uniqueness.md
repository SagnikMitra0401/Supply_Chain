# ADR 0010: Shipment references are unique per organization and mode

- Status: Accepted
- Date: 2026-12-03

## Context

`DATA_MODEL.md` proposes a unique index on `{organizationId, reference, mode}` but leaves the
reuse policy to be confirmed. Operators key on references, references are typed by hand, and live
and simulated data must not collide while both remain queryable.

## Decision

- A shipment stores the reference as typed (`reference`) and a derived `referenceNormalized`:
  trimmed, internal whitespace collapsed to single spaces and uppercased.
- The unique index is `{organizationId: 1, mode: 1, referenceNormalized: 1}`.
- References are 1 to 64 printable characters and are immutable after creation. Correcting a
  reference needs its own audited command, which Phase 1 does not provide.
- A duplicate returns `409` with code `SHIPMENT_REFERENCE_TAKEN`; the response never identifies
  the existing shipment.
- Because `mode` is part of the index, a simulation may reuse a live reference without blocking
  it, and the two never resolve to the same shipment.
- Lookups by reference compare the normalized value, so casing differences do not create distinct
  records.
- The index is created by the reviewed index setup step before the API accepts writes; the API
  does not create indexes at request time.

## Consequences

- Operators get predictable uniqueness without silently merged shipments.
- Changing the normalization later requires a migration and index rebuild, so the rule is fixed
  now.
- The typed reference is what the UI displays; the normalized value is not shown.
