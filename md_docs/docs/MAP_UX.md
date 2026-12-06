# Map-First UX and Interaction Contract

> Owner of visual tokens, contrast, typography, and anti-slop rules: [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).
> This document owns what the operator can do, how the three-pane workspace behaves, and how map, list, and detail stay synchronized.

## 0. Scope of this document (read first)

This contract currently specifies **shipment tracking only**. `PROJECT.md` §4 promises
fulfillment workflows — map-contextual order placement, split-hub allocation previews, hub
zone capacity pressure, and spoilage/expiry warnings — but **no fulfillment UX is specified
here yet.** That is a deliberate deferral, not an omission:

- **Fulfillment surfaces (orders, allocation preview, zone capacity, batch expiry, returns)
  are deferred to Phase 3**, to be specified in this document alongside ADR 0011/0012/0014.
- Until that section exists, do not invent fulfillment screens from the data model alone.
  Propose them here first, then implement.
- `DESIGN_SYSTEM.md` likewise has no order/allocation/zone-capacity component inventory yet.
  Any new fulfillment surface must add its components and states there before it is styled.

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
   - Guarded status transitions (with confirmation for destructive states like `cancelled`).
   - Operational note submission (`POST /api/v1/shipments/:id/notes`).
   - Carrier assignment/reassignment and inline carrier creation.
   - Audit trail inspection (role-gated).

### 2.6 Bottom: Non-intrusive analytics strip & drawer
- 50px strip showing KPI counts (`Total`, `Delivered`, `Delayed`, `Exceptions`), date range (`7d` / `14d` / `30d`), timezone, freshness, and named MongoDB aggregation pipelines.
- `Show charts` opens a fixed drawer above the strip without resizing the map; closes on `Escape` or toggle.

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
