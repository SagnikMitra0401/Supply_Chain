# Design System Direction — Supply Chain Control Tower

> Owner of interaction behaviour: [`MAP_UX.md`](MAP_UX.md). This file owns visual
> language, tokens, typography, density, motion, and anti-slop rules. Where the
> two touch, `MAP_UX.md` decides _what the operator can do_; this file decides
> _how it looks_. `AGENT_RULES.md` wins over both.

---

## 1. Product identity and art direction

Build a **geospatial logistics command centre — an instrument, not a website**.

Inspired by the clarity and operational density of modern fleet management, air
traffic monitoring, and freight control towers:

- **Deep charcoal and slate surfaces** (`#0a0e13` canvas, `#0d1218` shell, `#171c22`
  panels) designed for extended operator shifts without eye strain.
- **Map-centric, not card-centric:** The map dominates the workspace (55–65% of
  desktop width at 1700×850). Left and right rails are compact, flat operational
  panes separated by subtle 1px borders (`#242e39`), not floating rounded cards.
- **One restrained interactive accent (`--accent: #45cede`):** Cyan/teal marks
  active routes, selected shipments, and primary actions. Status hues are reserved
  exclusively for operational state (and always paired with a glyph and label).
- **Legible density:** Shipment rows show reference, status, carrier, freshness,
  and an origin → destination route-progress cue without clutter or tiny
  unreadable micro-text.
- **Honest telemetry:** Connection state distinguishes API, database, real-time
  push, and last sync; simulation mode is unmistakably flagged; missing
  coordinates are never fabricated.

---

## 2. Anti-slop rules

Every pattern below is banned because it degrades operational clarity or reads as
a generic generated template:

1. **Decorative gradients** (purple→blue heroes, radial glows behind cards,
   `background-clip: text`). _Do instead:_ flat `--surface-*` fills only.
2. **Repetitive rounded metric card grids** (3-column hero KPI strips). _Do
   instead:_ use the three-pane workspace grid; keep KPIs in a single flat,
   border-separated strip.
3. **Glassmorphism / `backdrop-filter` blur.** _Why:_ destroys legibility over a
   busy map. _Do instead:_ opaque panels (`--surface-2`) or 96%-opaque map
   overlays (`--overlay-surface`) with 1px borders.
4. **Large border radii (≥12px on panels, buttons, inputs).** _Do instead:_ 2px
   chips, 3px controls, 4px panels, 6px modal only; `999px` only for dots,
   markers, and avatars.
5. **Emoji as UI iconography.** _Do instead:_ 14–16px 1.4–1.5px stroke SVG icons
   with `currentColor` or explicit text labels.
6. **Decorative icons beside every heading.** _Do instead:_ headings are plain
   text; icons appear only where they carry functional meaning (search, refresh,
   layer toggle, sort direction).
7. **Generic marketing copy or friendly empty states** ("Welcome back!", "Let's
   get started"). _Do instead:_ concise operator language stating condition and
   next action ("No shipments match these filters. Clear filters.").
8. **Centred multi-line prose inside the workspace.** _Do instead:_ left-align
   all operational data; centring is allowed only for the sign-in modal.
9. **Drop shadows on in-flow panels, tables, or charts.** _Do instead:_
   `--elevation-0` for all in-flow surfaces; `--elevation-2` only for surfaces
   floating above the map (legend, selected overlay, tooltip, chart drawer) and
   the sign-in modal.
10. **Animated counters or number tickers.** _Do instead:_ numbers update
    instantly in tabular numerals (`tabular-nums`).
11. **Illustration-style empty/error states.** _Do instead:_ one sentence, one
    action, no artwork.
12. **Glowing borders or pulsing "live" dots when no stream exists.** _Do
    instead:_ static indicators and honest fetch/connection state.
13. **Status colours reused for neutral chrome** (green focus rings, amber
    borders on neutral panels). _Do instead:_ `--border-focus` (`#6cb6e8`) for
    all `:focus-visible` rings; `--accent` (`#45cede`) for primary interactive
    selection/actions.
14. **Colour as the sole carrier of status, freshness, or mode.** _Do instead:_
    every state pairs colour with a glyph/ring pattern and text label.
15. **Fake precision or invented numbers** (non-zero bar baselines, interpolated
    chart gaps, fabricated coordinates). _Do instead:_ zero-based bars, explicit
    gaps, and "No location reported" when coordinates are absent.
16. **Token drift and hard-coded literals:** Zero raw `#hex`, `rgb()`, `rgba()`,
    or literal `font-size` values outside `:root` in `styles.css`.
17. **Magic viewport offsets (`calc(100vh - Npx)`).** _Do instead:_ flex/grid
    with `height: 100dvh`, `min-height: 0`, and `flex: 1`.
18. **Orphan CSS classes / dead style hooks.** Every class in JSX resolves to a
    rule; unused rules are removed.

---

## 3. Colour tokens (Dark Operations Theme)

Dark theme only (`color-scheme: dark`). Contrast ratios are computed with WCAG
2.x relative luminance against `--surface-2` (`#171c22`) unless noted. Floors:
**≥4.5:1** for body/status text, **≥3.0:1** for control boundaries and meaningful
graphics (WCAG 2.2 SC 1.4.11).

### 3.1 Surfaces

| Token                | Value     | Use                                                         |
| -------------------- | --------- | ----------------------------------------------------------- |
| `--surface-0`        | `#0a0e13` | Map canvas backdrop                                         |
| `--surface-1`        | `#0d1218` | App shell background, sign-in backdrop                      |
| `--surface-inset`    | `#0b1016` | Recessed inputs, timeline tracks, code wells                |
| `--surface-raised`   | `#141b22` | Header, filter toolbar, analytics strip                     |
| `--surface-2`        | `#171c22` | Primary panels (list, detail, drawer, modal)                |
| `--surface-3`        | `#1c242d` | Hover / pressed row                                         |
| `--surface-selected` | `#14313a` | Selected row / active item (paired with 2px `--accent` bar) |

### 3.2 Borders

| Token             | Value     | Ratio on `--surface-2` | Use                                            |
| ----------------- | --------- | ---------------------- | ---------------------------------------------- |
| `--border-subtle` | `#242e39` | 1.24:1                 | Panel dividers and row separators only         |
| `--border-strong` | `#5b6977` | 3.04:1                 | Input, select, and secondary button boundaries |
| `--border-focus`  | `#6cb6e8` | 7.75:1                 | Universal 2px `:focus-visible` ring            |

### 3.3 Text

| Token                | Value     | Ratio                           | Use                                                                   |
| -------------------- | --------- | ------------------------------- | --------------------------------------------------------------------- |
| `--text-primary`     | `#e8eef6` | 14.68:1 on `--surface-2`        | References, headings, primary values                                  |
| `--text-secondary`   | `#97a4b3` | 6.75:1 on `--surface-2`         | Labels, metadata, timestamps, helper text                             |
| `--text-tertiary`    | `#677381` | 3.55:1 on `--surface-2`         | **Axis ticks and disabled text only** — never body copy or timestamps |
| `--text-on-selected` | `#eaf6f8` | 12.44:1 on `--surface-selected` | Selected-row text                                                     |
| `--text-on-status`   | `#081216` | ≥6.0:1 on status fills          | Text inside filled status pills                                       |
| `--text-on-accent`   | `#05252a` | 8.1:1 on `--accent`             | Primary CTA button text                                               |

### 3.4 Primary interactive accent

| Token                  | Value                      | Ratio on `--surface-2` | Use                                                                   |
| ---------------------- | -------------------------- | ---------------------- | --------------------------------------------------------------------- |
| `--accent`             | `#45cede`                  | 9.09:1                 | Active route line, selected marker highlight, primary CTA, active tab |
| `--accent-strong`      | `#7ce4f0`                  | 11.8:1                 | Hover on primary CTA / active route highlight                         |
| `--accent-dim`         | `#2a8d9a`                  | 4.65:1                 | Subtle active border (`--surface-selected` edge)                      |
| `--accent-wash`        | `rgba(69, 206, 222, 0.12)` | —                      | Active filter pill / subtle accent tint                               |
| `--accent-wash-strong` | `rgba(69, 206, 222, 0.20)` | —                      | Hover tint on accent controls                                         |

### 3.5 Status (colour + glyph + label, never colour alone)

| Status       | Token                 | Value     | Ratio on `--surface-2` | Glyph                 |
| ------------ | --------------------- | --------- | ---------------------- | --------------------- |
| `created`    | `--status-created`    | `#8fa3b8` | 6.61:1                 | Filled dot            |
| `in_transit` | `--status-in-transit` | `#4fa9dd` | 6.57:1                 | Filled dot            |
| `delayed`    | `--status-delayed`    | `#e2a63f` | 7.96:1                 | Filled dot / diamond  |
| `exception`  | `--status-exception`  | `#ef7166` | 5.89:1                 | Filled dot / triangle |
| `delivered`  | `--status-delivered`  | `#4fbe8c` | 7.41:1                 | Filled dot / check    |
| `cancelled`  | `--status-cancelled`  | `#9aa6b2` | 6.91:1                 | Hollow ring           |

### 3.6 Freshness (no status hue)

| State     | Rule                    | Encoding                                                          |
| --------- | ----------------------- | ----------------------------------------------------------------- |
| `fresh`   | observed ≤ 15 min       | No outer ring; text "Observed 4 min ago"                          |
| `aging`   | 15 min – 2 h            | 1px outer ring (`--freshness-aging`)                              |
| `stale`   | > 2 h                   | Dashed outer ring (`--freshness-stale`) + text "Observed 6 h ago" |
| `unknown` | no `locationObservedAt` | Never plotted on map; row shows "No location reported"            |

Thresholds live in one constant (`FRESHNESS_THRESHOLDS_MS` in `frontend/src/map/markers.js`) shared by markers, list, and detail rail.

### 3.7 Mode (no confusion with live)

| Mode         | Encoding                                                                                                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `live`       | Solid marker, no dashed ring, text badge `Live`                                                                                                                                                |
| `simulation` | Dashed outer ring (`--status-delayed`), `SIM` chip in list, `Simulated` badge on marker/detail, and persistent `SIMULATION` flag in the header whenever `simulation` or `all` modes are active |

### 3.8 Charts

Categorical series (ordered, all ≥5.4:1 on `--surface-2`):
`--chart-1: #4fa9dd`, `--chart-2: #45cede`, `--chart-3: #e2a63f`, `--chart-4: #ef7166`, `--chart-5: #4fbe8c`, `--chart-6: #b98bd0`.
Gridlines: `--chart-grid: #212a34`. Axis labels: `--text-tertiary`.

---

## 4. Typography scale

Root font size: `14px`. Stack: `'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif`. Monospace (`ui-monospace`) is for shipment references, IDs, and coordinates only.

| Token             | Size / line-height | Weight                                      | Use                                                   |
| ----------------- | ------------------ | ------------------------------------------- | ----------------------------------------------------- |
| `--font-micro`    | `10px` / `1.2`     | `600`, `.06em` tracking, **uppercase only** | Eyebrows, legend group headers, axis ticks            |
| `--font-caption`  | `11px` / `1.35`    | `400`                                       | Metadata, timestamps, pipeline names, secondary chips |
| `--font-body-sm`  | `12px` / `1.45`    | `400`                                       | List rows, form controls, timeline entries            |
| `--font-body`     | `13px` / `1.5`     | `400`                                       | Default body copy, panel prose                        |
| `--font-title-sm` | `14px` / `1.3`     | `600`                                       | Panel titles, selected shipment reference             |
| `--font-title`    | `16px` / `1.3`     | `600`                                       | Top-bar product title, section headings               |
| `--font-display`  | `20px` / `1.2`     | `600`                                       | Sign-in heading only                                  |

**Hard rules:**

- **No text smaller than `10px`** (specifically, `9.5px` is forbidden).
- **No operative text below `11px`** (`--font-micro` is strictly for uppercase non-operative labels and axis ticks).
- **Tabular numerals** (`font-variant-numeric: tabular-nums`) on every count, duration, coordinate, percentage, and timestamp.

---

## 5. Spacing, radius, elevation, and responsive grid

- **Spacing scale (4px base):** `2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48` px. **`10px` is retired** and must not be used in padding, margin, or gap.
- **Radius:** `--radius-chip: 2px`, `--radius-control: 3px`, `--radius-panel: 4px`, `--radius-modal: 6px`, `--radius-round: 999px` (markers, dots, avatars only).
- **Elevation (`box-shadow`):** `--elevation-0: none` for all in-flow panels; `--elevation-1: 0 1px 2px rgba(0, 0, 0, 0.45)` for sticky chrome/popovers; `--elevation-2: 0 14px 36px rgba(0, 0, 0, 0.55)` for map overlays, chart drawer, and sign-in modal.
- **Desktop workspace (`>1180px`):**
  - App shell: `height: 100dvh; overflow: hidden`, single-row header (`48px`), unified filter toolbar (`42px`), workspace row (`flex: 1; min-height: 0`), compact analytics strip (`50px`), footer (`22px`).
  - Workspace columns: `clamp(336px, 21vw, 372px) minmax(0, 1fr) clamp(320px, 21vw, 392px)` — map occupies **~55–65%** of width (e.g. ~56% at 1700×850) and never scrolls off-screen.
- **Tablet (`1024–1180px`):** `300px minmax(0, 1fr) 300px`.
- **Small desktop / mobile (`≤1023px`):** Side panes collapse into a `Map / Shipments / Details` tabbed view so the map keeps full width and zero horizontal overflow occurs.

---

## 6. Map styling

- **Basemap:** OpenFreeMap native `dark` style with restrained filter (`saturate(0.75) brightness(1.16) contrast(1.02)`) so roads remain legible without competing with status or route colours.
- **Routes:** Real `plannedRoute` `LineString` rendered in `--accent` (`#45cede`). When absent, draw a labelled neutral dashed origin→destination connector and explicitly state it is indicative, not a driving route.
- **Marker hierarchy:** Selected shipment (15px + double halo) > Exception > Delayed > Other shipments (12px dot, 2px `--surface-0` ring) > Hubs (8px neutral square outline) > Endpoints (5px dashed ring, shown only on selection).
- **Legend:** Single-column collapsible `<details>` anchored bottom-left, height-capped below the top-left control strip (`--map-control-top` + `--map-control-height` + `--map-control-gap` + `--map-legend-inset`), with four separate groups: **Status**, **Freshness**, **Mode**, and **Context**.

---

## 7. Data visualisation

- **Non-intrusive placement:** Analytics sits in a 50px bottom strip (KPIs, range, timezone, freshness, pipeline names) and opens a fixed drawer above the strip (`Escape` or button to close) without resizing the map.
- **Chart anatomy:** Question-based title, pipeline name + range + timezone + mode caption, zero-based bar axes, consistent ticks, freshness stamp, visually-hidden data tables for screen readers, and explicit skeleton / empty / stale / error-with-last-known states.

---

## 8. Motion

- Durations: `120ms` (hover/border), `180ms` (drawer/panel), `≤240ms` (map pan/zoom). Never >300ms.
- Easing: `cubic-bezier(0.2, 0, 0, 1)`.
- `@media (prefers-reduced-motion: reduce)` disables all CSS transitions and sets `animate: false` on Leaflet pan/fit.
- Zero ambient or decorative animations.

---

## 9. Component inventory

| Component              | File                                        | Responsibility                                                                                                                                                             |
| ---------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App shell & layout     | `frontend/src/App.jsx`                      | `100dvh` grid, state coordination, polling/real-time sync, footer                                                                                                          |
| Global header          | `frontend/src/shell/Header.jsx`             | Brand, org switcher, user/role, 4-part connection telemetry, simulation flag, exceptions shortcut, New Shipment CTA                                                        |
| Filter toolbar         | `frontend/src/map/FilterBar.jsx`            | Debounced search, status/carrier/mode/updated filters, active count, matched vs in-view counts, clear                                                                      |
| Shipment navigation    | `frontend/src/map/ShipmentList.jsx`         | Compact table/cards with route subline, status glyph, freshness, SIM chip, exception bar, sortable headers                                                                 |
| Map workspace          | `frontend/src/map/MapView.jsx`              | Dominant dark map, markers, clusters, `plannedRoute`, hubs, collapsible legend, selection overlay, point picking                                                           |
| Details & actions rail | `frontend/src/map/ShipmentDetail.jsx`       | Overview, route info, exception surface (`ExceptionPanel.jsx`), timeline (`Timeline.jsx`), audit (`AuditTrail.jsx`), purposeful operational action area                    |
| Exception surface      | `frontend/src/map/ExceptionPanel.jsx`       | Exception record evidence (state, age, actors, resolution note) and permission-gated Acknowledge / Resolve actions, mounted in the detail rail (Phase 1 close-out; gap 26) |
| Create workflow        | `frontend/src/map/ShipmentCreate.jsx`       | Map-linked origin/destination picking, 3-step progress, reference generator, mode/carrier/ETA, route preview                                                               |
| Analytics workspace    | `frontend/src/analytics/AnalyticsPanel.jsx` | 50px KPI strip + fixed drawer with pipeline-backed charts and accessible data tables                                                                                       |
| Inventory workspace    | `frontend/src/fulfillment/InventoryView.jsx` | Hub selector, catalogue/receipt/write-off forms, derived stock table; inline API errors; no absolute stock edits                                                          |
| Orders workspace       | `frontend/src/fulfillment/OrdersView.jsx`   | Map destination picker, multi-line order form, order queue, allocation split with reasons, dispatch/cancel actions                                                        |
| Sign-in modal          | `frontend/src/session/LoginScreen.jsx`      | Flat `--surface-1` backdrop, `--surface-2` card, operational copy                                                                                                          |

### 9.1 Exception surface — Phase 1 close-out

`frontend/src/map/ExceptionPanel.jsx`, rendered inside the detail rail
(`ShipmentDetail.jsx`) **immediately after the Route section and before the Lifecycle
timeline** — the `<ExceptionPanel>` element sits between the Route `</section>` and the
`<Timeline>` mount (`ShipmentDetail.jsx:279-296` as observed during implementation).
Position rationale: the operator reads the current condition in Overview, confirms the
geographic context in Route, then inspects the exception evidence and acts on it in one
place; the timeline sits below so the resulting `shipment.exception_acknowledged` /
`shipment.exception_resolved` entries appear directly underneath the action that
produced them. This is the "inspect evidence, then act" order without scrolling back up.

The panel is driven by the `exception` field of the shipment resource (contract in
`DESIGN_GAPS.md` gap 26). It is **not** driven by `shipment.status`: leaving the
`exception` status leaves the record untouched, so a resolved record must stay visible
and readable after the shipment has moved back to `in_transit` or `delivered`.

**States** — the same state vocabulary the analytics strip and timeline already use
(`loading` / empty / `error`; see `AnalyticsPanel.jsx:148-158` and `Timeline.jsx:12-20`),
with the exception record's three persisted states. A `stale` state does not apply: the
record carries its own `openedAt`, and the age of the shipment fetch is already reported
once by the header/footer (`Header.jsx:195-202`), so repeating it here would be a second,
possibly conflicting, freshness claim.

| State             | Condition                                                   | Rendering                                                                                                                                                                                                       |
| ----------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| absent            | `exception === null` on a live shipment                     | Render nothing at all — no heading, no empty frame                                                                                                                                                              |
| `open`            | `exception.state === 'open'`                                | `Open` state chip in the heading with `--status-exception`; Acknowledge (and Resolve, if permitted) available                                                                                                   |
| `acknowledged`    | `exception.state === 'acknowledged'`                        | `Acknowledged` chip with `--status-delayed`; acknowledged by/when shown; Resolve available                                                                                                                      |
| `resolved`        | `exception.state === 'resolved'`                            | `Resolved` chip with `--status-delivered`; no actions, resolution note shown read-only                                                                                                                          |
| loading           | an in-flight acknowledge/resolve request                    | both controls `disabled`; no skeleton and no spinner (the record is already on screen); the disabled state is the progress signal                                                                               |
| error             | the command failed (including `409 EXCEPTION_NOT_OPEN`)     | `.feedback feedback--error feedback--inline` with `role="alert"`; on 409 the caller refetches the shipment before re-enabling the action, so the panel always re-renders from server state rather than guessing |
| permission-denied | signed-in role lacks the permission for an available action | the control is not rendered; one sentence explains why it is absent (see Permission gating)                                                                                                                     |

**Evidence shown** — one heading (`Exception`) carrying the state chip
(`.chip--<tone>`, rules at `styles.css:1216-1237`), then a compact `.facts` list (the
existing `42% / rest` `.facts__row` grid at `styles.css:2017-2023`; do not restyle it):

- State: the heading chip carries the label (`open` / `acknowledged` / `resolved`). The
  facts list still needs an explicit `State` row for at-a-glance reading without hunting
  for the chip, but it must not invent a different label — reuse `exceptionStateLabel`
  (`exceptions.js:15-17`). Duration comes from `openedAt` and sits on the Opened row:
  `open 42 min` / `open 3 h` while active, and `was open 2 h` once resolved (the duration
  stops at `resolvedAt` and never keeps counting). `font-variant-numeric: tabular-nums`.
  Durations only — never a projected SLA or countdown, because no SLA is recorded.
- Opened: `openedAt` as a full timestamp (`formatUpdatedFull`, `listFormat.js:39-46`) and
  `openedBy`.
- Acknowledged: `acknowledgedBy` + `acknowledgedAt`; `Not acknowledged` while `open`.
- Resolved: `resolvedBy` + `resolvedAt` + `resolutionNote` as a labelled block; omitted
  entirely while the record is not resolved.
- Actor fields use the same actor vocabulary as the timeline (`timeline.js:27-30`:
  `Operator` / `System`). The contract supplies actor **ids**, not names, so do not print
  the id: it is unreadable and leaks an internal identifier. Render `Operator` when the
  actor field is present and `Not recorded` when it is null (nothing recorded, not "the
  system did it"). Adding display names is a contract change, not a styling decision —
  raise it as a gap, do not resolve it in the component.
- One context line, not a copy of Overview: the current status chip (`statusMeta` tone at
  `markers.js:41-43`) plus the existing last-known position sentence, location source and
  freshness (`freshnessState`/`freshnessLabel`, `markers.js:153-179`) — the same three
  values Overview already shows at `ShipmentDetail.jsx:194-215`, in one line.
  Do not repeat carrier, ETA, route distance or created/updated. This is operative data:
  render it at `--text-secondary` (6.75:1) or `--text-primary` (14.68:1), never
  `--text-tertiary`, which §3.3 limits to axis ticks and disabled text. Reusing
  `.detail__note` for it is a contrast regression, not a shortcut.

**Actions** — exact labels, no synonyms:

- `Acknowledge exception` — secondary `.btn btn--sm` (neutral chrome: `--border-strong`,
  `--text-primary`). Optional note field labelled `Acknowledgement note (optional)`,
  `maxLength={500}`. Offered only in `open`.
- Terminal treatment: `Resolve exception` must never fire on first click. It replaces the
  trigger with an in-place confirmation form: the copy
  `Resolve this exception? The resolution reason is recorded permanently. The shipment
status is unchanged.`, the required reason field, and `Confirm resolve` +
  `Keep exception open`. Layout follows the existing confirmation pattern
  (`ShipmentDetail.jsx:343-366`) inside the panel's own form. Required field labelled
  `Resolution reason (required)`, `maxLength={500}`, with the existing `n/500` counter
  pattern (`ShipmentDetail.jsx:458`); `Confirm resolve` stays disabled until the trimmed
  reason is non-empty, and `Keep exception open` clears the draft. Offered from `open` and
  `acknowledged`.
- Colour precedence: `Acknowledge exception` and the `Resolve exception` trigger are
  neutral chrome (`--border-strong`, `--text-primary`). The resolve confirmation is the
  **only** status-coloured surface in the panel: `--status-exception` border at reduced
  mix on `--wash-danger` (`styles.css:2262-2267`), because the irreversible step must read
  as caution, not as success. Do not reuse the delivered green here — green means the
  record is already closed, and this step is what closes it. Never render either trigger as
  the primary accent CTA.
- Success is a status line (`role="status"`), not a focus-stealing toast (gap 21).

**Permission gating** (server is authoritative; the UI mirrors it, `AGENT_RULES` §7):
`org_admin` and `ops_manager` may acknowledge and resolve; `dispatcher` may
acknowledge only (`backend/src/auth/permissions.js:26-49`); `viewer` may neither.
Derive this from the active organization role exactly as `App.jsx:60-61,133-138` already
does for `MUTATE_ROLES`/`AUDIT_ROLES`; do not parse permission strings in the component.

When the role cannot perform an action, do not render the control. If that leaves the
panel with no actions at all, show exactly one reason sentence in their place — otherwise
the operator cannot tell "nothing to do" from "not allowed":

- dispatcher on an `acknowledged` record:
  `Your role can acknowledge this exception; resolution requires an operations manager.`
- viewer on `open` or `acknowledged`:
  `Your role can inspect this exception but not acknowledge or resolve it.`

**Tokens:** none new. `open` uses `--status-exception` (5.89:1 on `--surface-2`),
`acknowledged` uses `--status-delayed` (7.96:1), `resolved` uses `--status-delivered`
(7.41:1), all already in §3.5 and bound through `.chip--*` (`styles.css:1216-1256`). The
resolve confirmation uses `--status-exception` at 55% mix with `transparent` over
`--wash-danger` (`styles.css:2262-2267`); the record's closed border uses
`--status-delivered` (`styles.css:2228-2236`). Both are existing tokens/washes. Type,
spacing, radius and elevation come from §4 and §5 unchanged; the panel is in-flow, so
`--elevation-0`. If implementation cannot express a required state with these tokens, stop
and file a proposal with a measured ratio — do not add a literal.

**Keyboard:** the panel adds no focus trap and no custom key handling. Tab order follows
DOM order; the confirmation renders in place with `Confirm resolve` focused when the
operator activates `Resolve exception` (never on mount or status change), and `Escape`
closes it, matching the existing cancel confirmation.

Gap-26-specific anti-slop reminders (they differ from the 18 general rules):

1. Do not demote the panel to a toast or a one-line banner when it is `open`; an open
   exception is in-flow evidence, not a notification.
2. Do not show a second full status/overview block — one context line maximum, or the
   rail turns into two copies of Overview.
3. Do not delete the panel or clear it locally the moment resolve succeeds; keep showing
   the `resolved` record (fetched or optimistically marked) until the next shipment fetch,
   so the evidence does not appear to be erased. The panel is evidence of what happened,
   not a task that disappears when ticked off.
4. Do not paint a _successful_ resolution green before it happens. `Resolve exception`
   is the irreversible step; the confirmation stays on the danger wash, and
   `--status-delivered` appears only on the record's own `resolved` chip once the write
   succeeded. The `exception` hue on the confirmation means "this is the open fault you
   are closing", not "a new error".

**Implementation check (resolved 2026-12-06).** The confirmation step, the operator/system
actor vocabulary, the permission sentences and the in-place `Confirm resolve` /
`Keep exception open` controls are present and match this spec. All four checks the
frontend stream raised are now closed in `frontend/src/map/ExceptionPanel.jsx` and
`App.jsx`:

1. The confirmation handles `Escape` (cancels without writing) and moves focus to the
   required reason field when it opens — the reason, not `Confirm resolve`, because the
   confirm button starts disabled and a disabled control cannot take focus.
2. A `409 EXCEPTION_NOT_OPEN` refetches the shipment (`getShipment`) and re-renders from
   server state, so the panel never shows a stale action after another operator moved on.
3. The context line has its own `.exception__context` rule at `--text-secondary`
   (6.75:1); it no longer reuses `.detail__note` / `--text-tertiary`.
4. `.exception__actions` was removed; every `.exception*` class has a JSX consumer.

Gap 26 is closed with these fixes; see its status line for the observed test evidence.

### 9.2 Fulfillment components — deferred to Phase 3

`PROJECT.md` §4 promises fulfillment surfaces, but **none are specified or built yet**.
Order entry, allocation preview, split-hub explanation, hub zone capacity pressure, batch
expiry/write-off and return inspection will be added to this inventory in Phase 3 alongside
`MAP_UX.md` §0. Until then:

- Do not style or build a fulfillment component from the data model alone.
- Each new surface must declare its states (loading, empty, stale, error, permission-denied)
  and its tokens here before implementation, per the anti-slop rules.
- The existing token set is expected to suffice; a new colour or size means a new token with a
  measured contrast value, not a literal.

---

## 11. Customer storefront surface (ADR 0023, C15)

The customer side is a **light storefront**, not the dark operations tower (C15, 2026-12-15).
It has its own token set in `:root` (`frontend/src/styles.css`); the tower tokens above are
untouched, and no `.portal` rule reads a `--surface-*`, `--text-*` or `--accent` token.
Patterns follow published storefronts: Shopify Polaris cards and admin patterns
(<https://polaris.shopify.com/>), EverShop (<https://evershop.io/>), SparkLayer B2B
ordering (<https://www.sparklayer.io/>) and Baymard account and order-history guidance
(<https://baymard.com/research-articles/current-state-accounts-selfservice>).

Tokens (all in `:root`):

| Group | Tokens |
| --- | --- |
| Surfaces | `--shop-bg #f4f5f7`, `--shop-surface #ffffff`, `--shop-well #f0f2f5`, `--shop-line #e4e7ec`, `--shop-line-strong #cfd4dc` |
| Boundary | `--shop-control #7d8799` (inputs, selects, steppers) |
| Ink | `--shop-ink #101828`, `--shop-ink-2 #475467`, `--shop-ink-3 #667085` |
| Brand | `--shop-brand #0e7c8a`, `--shop-brand-strong #0a5f6a`, `--shop-brand-wash #e7f5f6`, `--shop-brand-line #bfe3e7`, `--shop-on-brand #ffffff`, `--shop-focus #0e7c8a`, `--shop-danger #b42318` |
| Pills (bg / ink / line) | good `#e8f6ee` / `#126b45` / `#b7e2cd`; warn `#fff3df` / `#8a5300` / `#f0cf98`; bad `#fdecea` / `#a1261b` / `#f2b5ae`; info `#e8f1fd` / `#1d4f91` / `#b9d2f4`; neutral `#f0f2f5` / `#475467` / `#dfe3e8` |
| Tiles | `--shop-tile-1..4` with a matching `-ink` for product artwork |
| Elevation | `--shop-shadow-card`, `--shop-shadow-float` |
| Radius | `--shop-radius-card 16px`, `--shop-radius-control 10px`, `--shop-radius-thumb 12px`, `--shop-radius-pill 999px` |
| Type | `--font-portal-display 28px`, `-h1 22px`, `-h2 18px`, `-title 15px`, `-body 14px`, `-small 13px`, `-caption 12px` |

Contrast (WCAG 2.1, measured):

| Pair | Ratio |
| --- | --- |
| `--shop-ink` on `--shop-surface` | 17.75 |
| `--shop-ink-2` on `--shop-surface` | 7.69 |
| `--shop-ink-2` on `--shop-bg` | 7.05 |
| `--shop-ink-3` on `--shop-surface` | 4.97 |
| `--shop-ink-3` on `--shop-bg` | 4.56 |
| `--shop-on-brand` on `--shop-brand` | 4.92 |
| `--shop-brand-strong` on `--shop-brand-wash` | 6.57 |
| `--shop-brand-strong` on `--shop-surface` | 7.35 |
| `--shop-control` on `--shop-surface` (boundary, not text) | 3.62 |
| good ink on good wash | 5.86 |
| warn ink on warn wash | 5.77 |
| bad ink on bad wash | 6.54 |
| info ink on info wash | 7.15 |
| neutral ink on neutral wash | 6.85 |
| tile ink on its tile | 6.57 (tone 1), 6.63 (tone 2), 7.15 (tone 3), 9.16 (tone 4) |

Rules:

- **Shell.** Sticky white top bar (`--shop-surface`, 68 px) with the brand mark, shop name
  and "Supply store"; one `<nav>` with Shop, Cart (unit badge only), Orders and Account,
  marked with `aria-current="page"`. At ≤900 px the nav becomes a fixed bottom
  bar and the header keeps brand, account picker and avatar. Content max width 1200 px,
  24 px side padding.
- **Shop.** Tinted hero with the chosen delivery site (`Delivery address` select), a
  client-side search over name and SKU, and a card grid (`auto-fill`, 240 px minimum; two
  columns at ≤640 px). Product artwork is a flat tile drawn by `ProductArt`: a tint from
  `productTone` (4 tones) and a line glyph from `productGlyph` (`valve`, `gasket`, `roll`,
  `fitting`, `box`), both derived from name and SKU, because the demo catalogue has no
  photos. A card carries the name, one availability pill, `SKU · unit`, and either
  **Add to cart** or the quantity stepper in its place.
- **Cart.** Line cards with artwork, stepper and remove. **Save cart** stays an explicit
  step (C7 cart versioning). The summary card (sticky above 960 px) holds line and unit
  totals, the site select, the **Check delivery** result (green covered note or amber
  uncovered note), the optional reference and **Place order**. No payment step is shown.
- **Orders.** Order cards (order number, stage pill, placed time, lines, units, estimate,
  **View details**). The detail replaces the list inside Orders: one **Track** card with
  the estimate ("Estimated …") and its basis sentence, the next-step sentence (amber when
  delayed), "Latest update: …", the progress bar, the six-stage tracker with times and,
  when cancelled, the cancel entry with its reason and note; Items with **Order again**;
  Shipments; Deliver-to; Cancel (only until a leg moves). There is no second history
  card: the tracker is the one milestone list. An open order refreshes every 30 s while
  the tab is visible, with no banner if a refresh fails. **All orders** returns.
- **Account.** Profile card (initials avatar, customer code, contacts, site, email, service
  status) and a column with saved addresses (Default pill or Use as default) and the add
  address form.
- **Cart bar.** While the cart has units and the cart page is closed, a dark pill bar
  (`--shop-ink`, 680 px max) shows units and **Review cart**; at ≤900 px it sits above the
  bottom nav. Body padding reserves its height.
- **Feedback and states.** Errors render in a bad-wash banner (`role="alert"`), notices in
  an info-wash banner (`role="status"`); no toast, no modal. Empty states are dashed cards
  with one action (catalogue, search, cart, orders, addresses). Loading uses text.
- **Customer boundary.** No hub name, storage area, stock figure or internal code ever
  appears.
- **Focus and controls.** 2 px `--shop-focus` outline, 2 px offset; the search input takes
  its ring from `:focus-within` on the pill. `.portal input, .portal select` override the
  tower dark input style; `.portal` sets `color-scheme: light`.
- **Type and spacing.** Only `--font-portal-*` sizes; no 10 px padding, margin or gap;
  one uppercase micro label (`.shop__deliver-label`); page titles need no eyebrow text.
- **Proof.** `frontend/test/design/{contrast,typography}.test.js`,
  `frontend/test/portal/portalState.test.js`, `frontend/test/components/portalApp.test.jsx`,
  screenshots `screenshots/c15-*.png`.

Dark tower surfaces above this section are unchanged.
