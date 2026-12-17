# ADR 0020: Network zones, the major/minor/satellite hierarchy and coverage

- Status: Accepted — 2026-12-06. Implements the owner's network model. Hub-to-hub
  transfer **execution** is deliberately not part of this ADR; it is ADR 0022 +
  `WORKSTREAM_PHASE3_5_NETWORK.md` slice N5.
- Related: ADR 0012 (order aggregate, leg kinds), ADR 0014 (pooled capacity, FEFO),
  ADR 0019 (storage zones → still the capacity owner), ADR 0021 (transport services),
  ADR 0022 (journey and progress).

## Context

The owner described how the company's network actually works:

1. **A zone is a geographic region**, not a storage area. It has strategically placed
   hubs; how many depends on the company and on the region's extent.
2. **Strategy means hierarchy.** Exactly one **major** hub per zone; one or more
   **minor** hubs cover the zone's extent. Zone size varies by geography.
3. **Movement is hierarchical.** Majors of different zones keep a constant, fast
   exchange of supply and communication. Minors receive from the nearest major of
   their own zone; they do not deal with other zones' hubs.
4. **Small regions may not form a zone.** A region with real order volume but too
   little size or volume for a zone gets a **satellite** hub that talks only to a
   major hub for orders.

The code and docs before this ADR had **no** concept of a geographic zone: `hubs.tier`
was `major|local`, unenforced and unrelated to any region, and `zones` meant a
storage area (ADR 0019). Allocation ranked every hub by distance, so a minor in
another region could serve a destination that its own major should have served.

## Decision

### 1. Vocabulary: two distinct things, never one word

| Concept | Collection / API | Owner | Meaning |
|---|---|---|---|
| Geographic service region | `networkZones`, `/api/v1/network-zones`, `/api/v1/network` | **this ADR** | Region with one major + minors/satellites, coverage extent |
| Storage area with pooled capacity | `zones`, `/api/v1/zones` | ADR 0019/0014 | Physical area that holds stock and capacity |

The UI labels the first **Zones** (new Network view) and keeps the second under
**Storage zones**. The API paths keep the existing `/zones` name; the planned rename
to `storageAreas` is slice **N6** in the workstream, deliberately deferred so this
change does not rewrite the ledger, allocations and every test at once. Until N6,
`zoneId` on stock/movements/allocations means **storage area**, and `networkZoneId`
on hubs means **geographic zone**.

### 2. Hub network fields

Added to `hubs`:

- `networkRole`: `major | minor | satellite`. Absent on legacy hubs; `effectiveRole`
  maps legacy `tier` (`major → major`, everything else → `minor`).
- `networkZoneId`: required for major/minor, `null` for satellite.
- `parentHubId`: required for satellite, must reference an **active major**; null otherwise.
- `coverageRadiusKm`: optional for minor/satellite, forbidden for major (a major
  covers the whole zone).

The existing `tier` field is kept in sync (`major` for majors, `local` otherwise) so
replenishment and older readers keep working during the transition.

### 3. Invariants (enforced in the API and by a partial unique index)

1. **Exactly one major per zone.** Partial unique index
   `{organizationId, networkZoneId}` where `networkRole = 'major'`, and
   `ZONE_MAJOR_TAKEN` on the second promotion.
2. **A zone needs a major before it can receive minors.** `ZONE_MAJOR_REQUIRED`.
3. **A hub belongs to at most one zone.**
4. **A satellite has no zone of its own** and only reports to a major;
   `PARENT_NOT_MAJOR`, `SATELLITE_PARENT_SELF`. A satellite cannot be a parent.
5. **The sole major cannot be moved or demoted while the zone has minors or
   satellites.** Promote a replacement first; `ZONE_MAJOR_REQUIRED`.

### 4. Flow rules

- **Major ↔ major:** direct and allowed; this is the constant inter-zone exchange.
- **Minor ↔ own zone's major:** allowed; minors receive from their nearest major of
  the same zone and send surplus back the same way.
- **Minor ↔ minor / minor ↔ foreign zone:** not allowed. The route is
  minor → its major → foreign major → foreign minor.
- **Satellite ↔ parent major only.**
- **Consumer delivery** comes from the hub that holds the stock. A major may deliver
  anywhere in its zone; a minor or satellite only inside its coverage radius.
- **Cross-zone demand** is met from a major. Since N8 a minor or satellite that does
  not cover the destination may still be the *source*: its stock leaves through its own
  zone major (or its parent major), which must be able to receive a transfer. The last
  mile then comes from a hub that covers the destination. The allocation reason says
  `outside coverage, routed through <major>`, and the plan read shows the chain before
  dispatch. This keeps "a minor serves only inside its coverage" true for delivery while
  letting stock that exists nowhere else be sold. The transfer legs that physically move
  the stock to the destination zone are slice N5.

### 5. Coverage and hub count

`networkZones.maxDeliveryRadiusKm` is the zone's extent; the API returns
`estimatedAreaKm2 = πr²`. The network view suggests how many hubs the extent implies
at a 25 km minor coverage radius (`ceil(area / (π·25²))`), labelled as an estimate.
The company chooses the real number — the system never creates hubs automatically.

Coverage is also the allocation gate: a minor/satellite with `coverageRadiusKm` set
cannot serve a destination farther than that. An unconfigured legacy hub remains
eligible so existing organizations are not stranded, and the UI marks it unassigned.

### 6. Zone resolution for an order

A zone may carry an optional GeoJSON `Polygon` boundary (`networkZones.boundary`, one
closed ring, no holes). When a boundary exists **and the zone has a major**, the
destination zone is the zone whose ring contains the destination point; a point exactly
on the ring counts as inside. Two boundaries in one organization may not overlap, share
an edge or touch, because a destination on the overlap would have two zones; the write
is refused with `ZONE_BOUNDARY_OVERLAP`. Without a boundary the nearest-major rule stays
as the fallback, and the plan and journey report `zoneBasis: 'boundary' |
'nearestMajor'` so the rule used is visible. A polygon narrows the destination zone; it
does not replace the hub coverage radius check.

## Consequences

- `GET /api/v1/network` returns zones with `major`, `minors`, `satellites` and every
  unassigned hub — one read for the configuration UI.
- `PATCH /api/v1/hubs/:hubId/network` is the only way to place a hub in the hierarchy;
  it sets `networkRole`, zone/parent and coverage, and keeps `tier` in sync.
- Allocation reasons now name the role (`major hub`, `minor hub`, …) so an operator
  can see why a hub was eligible.
- A minor with tight coverage can no longer silently absorb demand from another
  region; the major must serve it.
- Storage capacity semantics are untouched: geography never holds capacity, and
  ADR 0014 pooling/FEFO still applies per storage area.
- Legacy hubs in the dev database appear as **unassigned** until an operator places
  them; allocation keeps working for them in the meantime.

## Rejected alternatives

- **Reuse `zones` for geography.** Loses ADR 0019, forces capacity onto geography, and
  makes every stock row ambiguous.
- **Call geography `regions`.** The owner's vocabulary is zone; every screen and
  conversation would need a translation table.
- **One flat hub graph.** Defeats consolidation and the explicit "minors only receive
  from their major" rule.
- **Let a small region's lone hub be a minor with no zone.** It would need a major it
  does not have; the satellite role states the exception explicitly instead.
- **Auto-create hubs from the coverage formula.** Staffing, land and cost are human
  decisions; the formula is a planning hint only.
