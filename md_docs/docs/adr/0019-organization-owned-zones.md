# ADR 0019: Zones are organization-owned, hubs join them; capacity is optional

> **Renamed by workstream N6 (2026-12-10).** The concept in this ADR is now called a
> **storage area**: `storageAreas` / `hubStorageAreas`, field `storageAreaId`, endpoint
> `/api/v1/storage-areas`, permission `storage_area.read|write`. The decisions below are
> unchanged; only the name changed. "Zone" without a qualifier now means a geographic
> `networkZone` (ADR 0020).

- Status: Accepted — 2026-12-06
- Amends: ADR 0014 (pooled capacity and FEFO). The capacity and FEFO **policy** in
  ADR 0014 stands; only the ownership and shape of a zone change.
- Supersedes: the `hubZone` shape implied by ADR 0014 §Decision bullet 1 and the `hubZones`
  collection in `DATA_MODEL.md`.

## Context

ADR 0014 modelled capacity as a `hubZone` with `capacityUnits`, and the Phase 3 work first
implemented zones as **a fixed vocabulary** — `ambient`, `cold`, `hazardous` — with a zone
owned by exactly one hub and capacity mandatory.

That is wrong for real operations, in three ways the owner identified:

1. **A company must name its own zones.** Real facilities use `frozen`, `bonded`,
   `oversize`, `valuables`, `returns-quarantine`, `hazmat-class-3`, and internal codes we
   cannot invent. A fixed enum means a product in a `frozen` zone cannot even be created.
2. **A zone is not always private to one hub.** A bonded area or a cold store can serve
   more than one hub on a site, and a hub may move into or out of a shared area. A strict
   hub → zone tree cannot express "add this hub to the shared cold store" or "take it out".
3. **Not every storage area has a fixed capacity.** A yard, a staging bay, a cage or the
   returns bench hold stock but are not capacity-managed. Requiring a number forces a
   fabricated one, and a fabricated capacity makes the capacity check meaningless for that
   area.

## Decision

- **Zones are organization-owned.** A `zones` document belongs to an organization and has a
  company-chosen `name` that is unique within that organization. There is no fixed
  vocabulary; `ambient`, `cold` and `hazardous` remain conventional names, not constraints.
- **Hubs join zones explicitly.** `hubZones` becomes a membership link
  `{ organizationId, hubId, zoneId }`, unique per pair. A zone may serve many hubs; a hub
  may belong to many zones; either side can be added or removed without deleting the other.
  This is what "add a hub to a zone" and "remove a hub from a zone" mean operationally.
- **Capacity is optional.** `zones.capacityUnits` is either a positive integer or `null`.
  `null` means **uncapped**: the pooled capacity check is skipped for that zone and the UI
  states that the zone has no capacity limit. A capped zone enforces exactly what ADR 0014
  requires: `occupancy + requested ≤ capacityUnits`, reject or partially fill, never
  silently truncate.
- **Pooled capacity is measured per zone, across every hub in it.** Occupancy is the folded
  `onHand` of every batch whose `(hubId, zoneId)` is in the zone. A shared zone therefore
  pools across the hubs that joined it, which is the physical truth: they share the space.
- Stock, products, movements and allocations reference `zoneId`, not a free-text zone name,
  so a zone can be renamed without rewriting history. A movement keeps the zone id it was
  written against; renaming a zone never rewrites the ledger.
- A product declares a `defaultZoneId` (which zone it is normally stored in) rather than a
  hardcoded zone name. The zone is still resolved per receipt, because a company may
  legitimately store the same product in a different area.

## Consequences

- `hubZones` changes meaning from "a zone that belongs to a hub" to "a link between a hub
  and a zone". Anything that read `hubZones.name` / `capacitUnits` directly must read
  `zones` instead. This is a **Phase 3 pre-release change**: the collection was created in
  commit `eb5ec78` and has never held production data, so there is no migration to write.
  It is recorded here rather than silently reshaped.
- Capacity checks must resolve zone membership, so a hub that has not joined a zone cannot
  receive stock into it. That is the intended behaviour: a zone is a place a hub is part of.
- Uncapped zones make "is there room?" answerable as "not constrained" rather than a guess.
  The UI must distinguish `uncapped` from `full`.
- Removing a hub from a zone is only allowed when that hub has no stock in the zone;
  otherwise the removal would orphan stock. The refusal is explicit, not a silent detach.
- ADR 0014's FEFO, write-off and spoilage rules are unchanged.

## Rejected alternatives

- **Keep a fixed zone enum.** Fast to build, but contradicts how companies actually
  organise storage and blocks a customer from using their own terminology.
- **Zones owned by one hub, freely named.** Solves naming but not sharing: a shared cold
  store would have to be duplicated per hub, and its capacity would be over-counted.
- **Free-text `zoneName` on every record.** Avoids a table, but renaming a zone rewrites
  nothing (good) while making "which hubs are in this zone?" unanswerable (bad), and lets a
  typo create a phantom zone with its own capacity.
- **Require capacity everywhere.** Forces a fabricated number for uncapped areas and makes
  the capacity check lie.
