# Map-First UX and Interaction Contract

> Owner of visual tokens, contrast, typography, and anti-slop rules: [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).
> This document owns what the operator can do, how the three-pane workspace behaves, and how map, list, and detail stay synchronized.

## 0. Scope of this document (read first)

This contract specifies **shipment tracking plus the Phase 3 fulfillment surfaces**.
`PROJECT.md` §4 promises map-contextual order placement, split-hub allocation, zone
capacity pressure, and batch expiry; Inventory and Orders are now mounted in the header
workspace switch and specified in §6 of this document.

- **Returns/RMA, replenishment and analytics remain deferred** to Phase 3.5/4.
- Any new fulfillment surface must add its components and states to `DESIGN_SYSTEM.md`
  before it is styled.

**Not deferred:** the shipment **exception surface** (§2.5 item 3) — acknowledge/resolve with
evidence — is shipment tracking operations, not fulfillment, and is in scope now.

---

## 1. Core principle

The **map is the primary operational canvas**, occupying ~55–65% of the desktop workspace width and the majority of its height. Every shipment workflow either originates from a selected map entity or displays and confirms its geographic effect on the map before committing.

Never plot a shipment at a fabricated coordinate when its location is unknown; display it in the navigation list with `"No location reported"` and focusable keyboard access.

---

## 2. Three-pane workspace and chrome

### 2.1 Compact global header
A single 48px row containing:
- **Product identity & organization:** Brand mark/name, active organization (with switcher when the user has multiple memberships), user identity, and role badge.
- **4-part connection & health telemetry:** Separate, honest indicators for:
  1. **API** availability (`/health`, `/ready`)
  2. **Database** readiness (`mongodb` check)
  3. **Real-time / push** state (`poll 15s` while the socket is not connected and subscribed; `live` only after a subscription ack — never fake a live stream)
  4. **Last successful sync** age, plus manual re-check
- **Operational shortcuts:** Persistent `SIMULATION` flag when viewing simulated or combined data, active exception count shortcut, and primary `New shipment` action (permission-gated).

### 2.2 Unified filter toolbar
A single 42px row supporting combined filtering without per-filter cards:
- Debounced **reference search**.
- **Status**, **carrier**, **tracking mode** (`live`, `simulation`, `all` — respecting server `allowedModes`), **updated time window**, and (when supported) **exception / freshness** filters.
- Active filter count, `matched` vs `in view` shipment counts, and a one-click `Clear` action.
- Selection is preserved when a filter change still includes the selected shipment, and cleared when the selected shipment is filtered out.

### 2.3 Left: Shipment navigation panel
- Displays total matched count, sortable headers (`Status`, `Updated` with `aria-sort` on `<th>` only and explicit `"Sort by <column>"` accessible names), and compact rows.
- Each row shows: **reference**, **status** (colour + glyph + label), **origin → destination** subline, **freshness** (compact age + full `title`), **carrier** (at wide widths), **updated timestamp**, `SIM` chip when simulated, and an exception accent bar when in exception state.
- Selecting a row highlights it, pans/focuses the map when coordinates exist, highlights its route, and updates the right detail rail.

### 2.4 Centre: Dominant map workspace
- Renders shipment markers (with status colour/glyph, freshness ring, dashed simulation ring), screen-space status-split clusters, neutral hub square outlines (toggleable), and routes (`plannedRoute` `LineString` in `--accent`, or a labelled neutral dashed endpoint connector when no geometry exists).
- Hovering shows a concise tooltip; selecting a marker or cluster opens a **single compact map overlay** (reference, status, last known position, freshness — never scattered floating boxes).
- Controls (`Fit`, `Hubs`, zoom) sit in a dedicated strip; the collapsible single-column `<details>` legend sits bottom-left with a height cap so it never overlaps map controls.

### 2.5 Right: Structured shipment details rail
Organized into clearly separated sections without awkward nested scrolling:
1. **Shipment overview:** Reference, status, carrier, tracking mode, origin, destination, last known position/source, last update timestamp, and freshness.
2. **Route information:** Origin/destination, planned route distance/geometry status, actual route if recorded, and ETA only when reliable data exists.
3. **Exception surface:** Appears only when the selected shipment carries an exception record (`shipment.exception`); a live shipment with no exception has no panel. Shows the exception **state** (`Open` / `Acknowledged` / `Resolved`) as text with a status chip, when and by whom it was **opened** (with its age), and when and by whom it was **acknowledged** and **resolved**, plus the **resolution note** once resolved. **Acknowledge** (optional note, ≤500) and **Resolve** (required reason, ≤500) are permission-gated: `org_admin` and `ops_manager` may do both, a `dispatcher` may only acknowledge, a `viewer` sees the evidence with no action controls. Both actions are audited and call `POST /api/v1/shipments/:id/exception/acknowledge` and `POST /api/v1/shipments/:id/exception/resolve`; resolve closes the exception record only and never changes shipment status. The operator inspects evidence here, then reads history below, then acts.
4. **Shipment timeline:** Chronological events (creation, pickup, transit, delays, exceptions, delivery, notes) showing **occurrence time**, **ingestion/received time**, **source**, and **location** when present.
5. **Purposeful operational actions:** Grouped action area respecting server permissions:
   - **Receive transfer:** a hub-to-hub transfer (`kind: "transfer"`, not yet delivered) shows its route (`from hub → to hub`) and one **Receive at <hub>** button that calls `POST /api/v1/shipments/:id/receive`. Receipt books the units into the destination hub and releases the next leg, so an operator receives the transfer in the Shipments panel without switching to Orders. The notice says whether the whole hop arrived or parts are still in transit. A delivered transfer states that it was received instead of offering the action.
   - Guarded status transitions (with confirmation for destructive states like `cancelled`). A transfer shows only `delayed`: completion and cancellation are refused by the API, and the panel says receipt is the only completion.
   - Operational note submission (`POST /api/v1/shipments/:id/notes`).
   - Carrier assignment/reassignment and inline carrier creation.
   - Audit trail inspection (role-gated).

### 2.6 Bottom: Non-intrusive analytics strip & drawer
- 50px strip showing KPI counts (`Total`, `Delivered`, `Delayed`, `Exceptions`), date range (`7d` / `14d` / `30d`), timezone, freshness, and named MongoDB aggregation pipelines.
- `Show charts` opens a fixed drawer above the strip without resizing the map; closes on `Escape` or toggle.
- The drawer has three charts: status distribution, daily throughput, and hub-to-hub volume
  (`hubToHubVolumeByPair`). The network chart lists each hub pair as
  `Pune Major → Nashik Minor · 3 · 12 units` and ends with the coverage gaps
  (`1 hub(s) without a zone · 1 zone(s) without a major`). It counts transfer legs only,
  so a customer delivery is never counted as a hub move.

---

## 3. Map-centric New Shipment workflow

- Clicking `New shipment` replaces the right detail rail with the structured create workflow (never a full-width banner pushing the map down).
- **3-step flow:** (1) Pick **origin** on the map, (2) Pick **destination** on the map, (3) Enter or generate **reference**, choose **mode** (respecting `allowedModes`, defaulting to `live`), optional **carrier** and **expected delivery**, review route preview/direct distance, and submit. The step indicator labels these Route → Details → Confirm; points are chosen by clicking the map, not by typing coordinates.
- On success, the shipment persists via `POST /api/v1/shipments`, appears in list and map, and opens in the detail rail.

---

## 4. Location semantics & freshness thresholds

Every displayed location carries a source type (`gps`, `carrier_scan`, `operator_reported`, `estimated`, `simulated`, `unknown`), observed timestamp, and freshness state:
- `fresh`: ≤ 15 min (no marker ring)
- `aging`: 15 min – 2 h (1px outer ring)
- `stale`: > 2 h (dashed outer ring)
- `unknown`: no `locationObservedAt` (never plotted)

Thresholds live in one shared constant (`FRESHNESS_THRESHOLDS_MS` in `frontend/src/map/markers.js`) driving both markers and list labels.

---

## 5. Real-time & simulation UX contracts

- **Honest connection state:** The workspace fetches the read endpoints on a 15 s poll and states what that poll is (`poll 15s`). When Phase 2 Socket.IO delivery is enabled (the client flag `VITE_REALTIME=1`, off by default until the gateway is verified), the browser opens a Socket.IO connection to the `/events` namespace on the same origin, authenticating with the existing session cookie — no token is placed in JavaScript, and no separate auth path exists.
  - **Push indicator:** `live` appears only after the server acknowledges a `subscribe` and the socket is connected. Otherwise — realtime flag off, socket connecting, disconnected or denied — the indicator says `poll 15s` and its `title` explains which state it is. The poll continues to run either way, so a dropped socket degrades to polling rather than to stale data (FR-RT-06, DESIGN_SYSTEM anti-slop 12). There is no pulse or glow.
  - **Cursor and resync:** The client subscribes with `{ scope: 'organization' }` (or `{ scope: 'shipment', shipmentId }`), keeps the last acknowledged cursor, and sends `resume { cursor }` on reconnect to replay missed events. Delivery is at-least-once, so the client deduplicates by event id and applies each event once. A `resync-required` reply means the cursor is outside the retained window; the client then refetches the list and the selected shipment's timeline from the REST endpoints rather than pretending the gap was filled.
  - **Applying an event:** An event for the selected shipment is merged into the timeline and the row is patched in place; an event for another listed shipment updates that row only. Selection is preserved and the list is not reordered until the next authoritative fetch. Late events that are older than the row's `updatedAt` do not overwrite newer state.
- **Simulation isolation:** Operational views default to `live`. Selecting `simulation` or `all` displays the persistent header `SIMULATION` flag alongside per-row `SIM` chips and dashed marker rings.

---

## 6. Verified layout & accessibility budgets

### 6.1 List column budget
| List panel width | Columns rendered | Freshness cell |
| --- | --- | --- |
| `< 316px` | Reference, Status, Updated | omitted |
| `316–469px` | Reference, Status, Freshness, Updated | compact age (`4m`, `3h`, `2d`, `—`) |
| `≥ 470px` | Reference, Status, Freshness, Carrier, Updated | compact age |

Reference elides at the tail (keeping distinguishing suffix) with full value in `title` and detail rail.

### 6.2 Legend column & control-zone budgets
- Single-column `<details>` legend at a fixed `168px` width, labels capped at 24 characters (`legendLabels()` / `estimatedLabelWidth()` tested in `legendBudget.test.js`).
- Max-height capped via `--map-control-top`, `--map-control-height`, `--map-control-gap`, and `--map-legend-inset` (mirrored by `LEGEND_CONTROL_ZONE` in `markers.js` and verified in `legendControlZone.test.js` + Playwright) so the legend never covers the `Fit` / `Hubs` controls.

### 6.3 Viewport-height shell & responsive collapse
- `html`, `body`, `#root` are `height: 100%`; `.app` is `height: 100dvh; overflow: hidden` on desktop/tablet so `scrollHeight === innerHeight` (even with the create form open). The list, detail and analytics panels are all `position: relative` (`.list, .detail` at `styles.css:876-878`, `.analytics` at its own rule), so `.visually-hidden` tables never cause phantom page scroll.
- Below `1024px`, the three columns collapse into `Map / Shipments / Details` tabs so the map retains full width without horizontal overflow. The shell stays `height: 100dvh; overflow: hidden` at every width; the narrow layout (e.g. below `760px`) keeps that viewport-height shell and hides the less critical header meta rather than switching to a scrolling page.

## 6. Fulfillment surfaces (Phase 3)

The header workspace switch exposes **Shipments**, **Storage areas**, **Inventory**,
**Orders** and **Network**. Inventory, Orders and Network are full-width sections under
the same shell; they do not replace the shipment three-pane workspace. The **Storage
areas** tab is the pooled-capacity area of ADR 0019 (renamed from "Zones" by N6);
**Network** owns geographic zones and the hub hierarchy (ADR 0020).

### 6.1 Inventory

- A hub selector (the active hub's stock is the default) drives the read.
- Catalogue creation (SKU, name, unit, shelf life) is a compact form; the same panel shows
  active products. Receipts require hub, zone, product, quantity and optional lot/expiry.
- The stock table reads derived values only: product, SKU, zone, batch, lot, on-hand,
  reserved/committed, available, expiry. There is no editable absolute stock field.
- Write-off requires a batch, quantity and reason (`expired`, `damaged`, `obsolete`).
- Capacity and zone-membership errors are shown inline from the API (`ZONE_FULL`,
  `HUB_ZONE_MISMATCH`, `INSUFFICIENT_STOCK`); the form is not cleared on failure.

### 6.2 Orders

- Orders use the existing `MapView` in destination-pick mode: click the map once to set the
  destination, then enter reference, mode and one or more product lines.
- Selecting an order opens the allocation split below the queue. Each row names the hub,
  quantity, status and the deterministic reason (distance, available, zone occupancy,
  expiry). The list is not re-sorted while an order is selected.
- **Allocate** fills from the nearest ranked hub and continues to farther hubs when a line
  is short; partial fills show `partially_allocated` with the unallocated remainder visible
  in the line table.
- **Dispatch** turns every reserved allocation into a `delivery` shipment leg, one per hub.
  Each leg records the hub's coordinates as an operator-reported position, so it plots at the
  hub immediately. The order map draws every leg's hub → destination line (indicative,
  dashed) and, while legs are drawn, the legend carries a Routes group naming that line. The
  order detail's journey table gives each leg one row: reference and kind,
  `from hub (zone) → hub (zone)` or `→ customer`, hop and part position, units, status and
  due time. One row per leg reads left to right, so a package is traced down the table
  instead of through one long line of separators. The legs are listed once, in the journey;
  **Order legs** appears only when the journey read fails, and then says that the hop
  position is missing. The same legs appear in the normal shipment workspace for tracking.
- **Cancel** releases open holds and allocated commitments. A dispatched order cannot be
  cancelled; the API returns `409 ORDER_CLOSED`.
- Write actions are permission-gated; readers see the same evidence with controls disabled
  and one explanatory sentence.
- The order form carries a **service level** and may pin a **transport service** from the
  organization catalogue (ADR 0021). The selected order shows the service and, when a
  service is pinned, its code.
- Selecting an order fetches `GET /orders/:id/journey` and shows a progress bar, the stages
  with their timestamps, and a **Source hubs** / **Destination zone** block that names each
  hub with its zone and role (`Pune Ambient (West) · minor`) and states the destination
  zone with its major (`West · major Pune Major`, or that no zone covers the destination),
  plus every leg with its promised time. Each leg is one table row and is the order's own
  document: reference with kind and service level, status, `from hub (zone) → hub (zone)` or
  `→ customer`, hop position, part position, units and promise, with a **Receive** action on
  an open transfer. A dispatched order reads "dispatched", not "delivered" (ADR 0022).
- Placing a hub chooses the role for you where the API leaves no choice: a zone with no major
  yet promotes the hub to major instead of offering a minor placement that would be refused.
- The queue row shows `stage · percent` from the same derivation; no progress is stored on
  the order. A second line answers "where is it now": the open leg as
  `hub (zone) → hub (zone)` or `hub (zone) → customer`, `Delivered to customer` when every
  leg has arrived, `Cancelled`, or `Not allocated yet` before allocation. Several open
  parts add `+n legs`. Before any leg exists the line names the source hubs
  (`Pune Ambient (West) +1 hub`). The labels come from the network overview
  (`GET /network`), which groups each hub under its geographic zone; `networkZoneId` never
  points at a storage zone. If that read fails, the queue still names the hubs from the hub
  list and says that the zones are missing.
  The queue and the detail use the same mapping (`frontend/src/fulfillment/orderRoute.js`),
  so a hub name never means two different places. The detail's delivery leg rows use that
  mapping too and read `from hub (zone) → customer`.

### 6.3 Network (zones and hubs)

- The view is map-first: the two creation panels share the first row and the map takes
  a full-width row of its own, tall enough to compare a zone's extent with the coverage
  of its hubs. Hierarchy cards sit below it.
- **Zone extent** is a dashed circle of `maxDeliveryRadiusKm` centred on the zone's
  major; a minor's or satellite's **coverage radius** is a solid filled circle. The zone
  extent is the promise the zone makes, a hub's coverage is the reach it has, and dash
  versus solid plus a lighter stroke carries that difference.
- **Roles are encoded by shape and size, never colour alone**: the major is the largest
  marker with an accent outline, a minor is a solid mid-size dot, a satellite is a small
  dashed ring. Hovering names the hub with its role; the legend's Network group repeats
  the mapping whenever the overlay is drawn.
- **Create a hub by clicking the map.** "Pick on map" arms the picker; the click fills
  the latitude/longitude fields (still editable). A dashed preview circle sized by the
  role and coverage selected for placement shows what the hub will cover. Creating a hub
  selects it for placement and prefills the zone when the organization has exactly one.
- Zone creation still takes a name and an optional delivery extent; its extent circle
  appears once the zone has its major.
- A zone with a written boundary (N7a) is drawn as a solid outline instead of the dashed
  extent circle, because the polygon is the fact and the radius is an estimate. Overlapping
  boundaries are refused by the API, so the map never shows one destination in two zones.
- The Network tab writes a boundary without leaving the page: choose **Set boundary** on a
  zone card, click the map to add corners (the draft ring and its corners are drawn), then
  **Save boundary**. **Undo corner**, **Cancel**, **Redraw boundary** and **Clear boundary**
  are beside it. A zone needs at least three corners; the first corner closes the ring.
- The order detail names the rule behind the destination zone: `from the zone boundary` or
  `nearest major hub` (the fallback when no boundary covers the destination).
- The placement panel states the distance from the chosen zone's major and whether it is
  inside or outside the zone extent. This is information, not validation: the boundary
  decides the destination zone, not whether a hub may be placed.
- The hierarchy cards list major, minor and satellite hubs with their coverage, the
  zone's extent and estimated area, and a hub-count estimate at a 25 km coverage radius.
  Unassigned (legacy) hubs are listed so an operator can place them.
- Refusals are shown inline with the API's named code. Placement remains the only way a
  hub enters the hierarchy; the view never guesses a role.

## 9. Customer portal (ADR 0023)

The portal is a second shell over the same order queue, for a reader who is not an
operator. It has three areas and no map-first rule:

- **New order** — the catalogue, one editable cart, the account's saved destination, the
  customer's own reference, and one explicit **Check delivery** step. Each cart row shows
  the item, its measure (the product's unit), the quantity and a remove control. The cart
  is saved as a whole; while it has unsaved edits, **Place order** stays disabled and the
  note says why. Check delivery shows covered or not and an estimate; Place order also
  needs every line covered. The customer never picks a hub, and there is no payment step:
  a placed order is confirmed.
- **Orders** — the account's orders only, newest first, each with its stage and estimate.
  Opening one shows the promise, a six-step progress bar, the contents, one row per
  shipment with its carrier and estimate, and a chronological history.
- **Account** — customer name, code, saved address and contacts. Address changes are not
  self-service; the copy says to contact the account manager.

What the portal never shows: hub names, storage areas, batch ids, raw stock quantities,
internal status keys, error codes, or another customer's order. A failed cross-account
read is a not-found answer, so an id probe learns nothing.

Operator side: the Orders workspace gains `Incoming` (count in the label), `All orders`
and `Customers` sub-tabs. A pending portal order states who placed it, offers **Accept
order** (which runs allocation) and **Decline order** (disabled until a reason is typed).

Network is one workspace with `Network`, `Stock` and `Storage areas` sub-tabs, so the
geometry and the stock of the same facility sit one click apart.
