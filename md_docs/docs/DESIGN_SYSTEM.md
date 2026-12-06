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

| Token | Value | Use |
| --- | --- | --- |
| `--surface-0` | `#0a0e13` | Map canvas backdrop |
| `--surface-1` | `#0d1218` | App shell background, sign-in backdrop |
| `--surface-inset` | `#0b1016` | Recessed inputs, timeline tracks, code wells |
| `--surface-raised` | `#141b22` | Header, filter toolbar, analytics strip |
| `--surface-2` | `#171c22` | Primary panels (list, detail, drawer, modal) |
| `--surface-3` | `#1c242d` | Hover / pressed row |
| `--surface-selected` | `#14313a` | Selected row / active item (paired with 2px `--accent` bar) |

### 3.2 Borders

| Token | Value | Ratio on `--surface-2` | Use |
| --- | --- | --- | --- |
| `--border-subtle` | `#242e39` | 1.24:1 | Panel dividers and row separators only |
| `--border-strong` | `#5b6977` | 3.04:1 | Input, select, and secondary button boundaries |
| `--border-focus` | `#6cb6e8` | 7.75:1 | Universal 2px `:focus-visible` ring |

### 3.3 Text

| Token | Value | Ratio | Use |
| --- | --- | --- | --- |
| `--text-primary` | `#e8eef6` | 14.68:1 on `--surface-2` | References, headings, primary values |
| `--text-secondary` | `#97a4b3` | 6.75:1 on `--surface-2` | Labels, metadata, timestamps, helper text |
| `--text-tertiary` | `#677381` | 3.55:1 on `--surface-2` | **Axis ticks and disabled text only** — never body copy or timestamps |
| `--text-on-selected` | `#eaf6f8` | 12.44:1 on `--surface-selected` | Selected-row text |
| `--text-on-status` | `#081216` | ≥6.0:1 on status fills | Text inside filled status pills |
| `--text-on-accent` | `#05252a` | 8.1:1 on `--accent` | Primary CTA button text |

### 3.4 Primary interactive accent

| Token | Value | Ratio on `--surface-2` | Use |
| --- | --- | --- | --- |
| `--accent` | `#45cede` | 9.09:1 | Active route line, selected marker highlight, primary CTA, active tab |
| `--accent-strong` | `#7ce4f0` | 11.8:1 | Hover on primary CTA / active route highlight |
| `--accent-dim` | `#2a8d9a` | 4.65:1 | Subtle active border (`--surface-selected` edge) |
| `--accent-wash` | `rgba(69, 206, 222, 0.12)` | — | Active filter pill / subtle accent tint |
| `--accent-wash-strong` | `rgba(69, 206, 222, 0.20)` | — | Hover tint on accent controls |

### 3.5 Status (colour + glyph + label, never colour alone)

| Status | Token | Value | Ratio on `--surface-2` | Glyph |
| --- | --- | --- | --- | --- |
| `created` | `--status-created` | `#8fa3b8` | 6.61:1 | Filled dot |
| `in_transit` | `--status-in-transit` | `#4fa9dd` | 6.57:1 | Filled dot |
| `delayed` | `--status-delayed` | `#e2a63f` | 7.96:1 | Filled dot / diamond |
| `exception` | `--status-exception` | `#ef7166` | 5.89:1 | Filled dot / triangle |
| `delivered` | `--status-delivered` | `#4fbe8c` | 7.41:1 | Filled dot / check |
| `cancelled` | `--status-cancelled` | `#9aa6b2` | 6.91:1 | Hollow ring |

### 3.6 Freshness (no status hue)

| State | Rule | Encoding |
| --- | --- | --- |
| `fresh` | observed ≤ 15 min | No outer ring; text "Observed 4 min ago" |
| `aging` | 15 min – 2 h | 1px outer ring (`--freshness-aging`) |
| `stale` | > 2 h | Dashed outer ring (`--freshness-stale`) + text "Observed 6 h ago" |
| `unknown` | no `locationObservedAt` | Never plotted on map; row shows "No location reported" |

Thresholds live in one constant (`FRESHNESS_THRESHOLDS_MS` in `frontend/src/map/markers.js`) shared by markers, list, and detail rail.

### 3.7 Mode (no confusion with live)

| Mode | Encoding |
| --- | --- |
| `live` | Solid marker, no dashed ring, text badge `Live` |
| `simulation` | Dashed outer ring (`--status-delayed`), `SIM` chip in list, `Simulated` badge on marker/detail, and persistent `SIMULATION` flag in the header whenever `simulation` or `all` modes are active |

### 3.8 Charts

Categorical series (ordered, all ≥5.4:1 on `--surface-2`):
`--chart-1: #4fa9dd`, `--chart-2: #45cede`, `--chart-3: #e2a63f`, `--chart-4: #ef7166`, `--chart-5: #4fbe8c`, `--chart-6: #b98bd0`.
Gridlines: `--chart-grid: #212a34`. Axis labels: `--text-tertiary`.

---

## 4. Typography scale

Root font size: `14px`. Stack: `'Segoe UI Variable Text', 'Segoe UI', system-ui, -apple-system, sans-serif`. Monospace (`ui-monospace`) is for shipment references, IDs, and coordinates only.

| Token | Size / line-height | Weight | Use |
| --- | --- | --- | --- |
| `--font-micro` | `10px` / `1.2` | `600`, `.06em` tracking, **uppercase only** | Eyebrows, legend group headers, axis ticks |
| `--font-caption` | `11px` / `1.35` | `400` | Metadata, timestamps, pipeline names, secondary chips |
| `--font-body-sm` | `12px` / `1.45` | `400` | List rows, form controls, timeline entries |
| `--font-body` | `13px` / `1.5` | `400` | Default body copy, panel prose |
| `--font-title-sm` | `14px` / `1.3` | `600` | Panel titles, selected shipment reference |
| `--font-title` | `16px` / `1.3` | `600` | Top-bar product title, section headings |
| `--font-display` | `20px` / `1.2` | `600` | Sign-in heading only |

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

| Component | File | Responsibility |
| --- | --- | --- |
| App shell & layout | `frontend/src/App.jsx` | `100dvh` grid, state coordination, polling/real-time sync, footer |
| Global header | `frontend/src/shell/Header.jsx` | Brand, org switcher, user/role, 4-part connection telemetry, simulation flag, exceptions shortcut, New Shipment CTA |
| Filter toolbar | `frontend/src/map/FilterBar.jsx` | Debounced search, status/carrier/mode/updated filters, active count, matched vs in-view counts, clear |
| Shipment navigation | `frontend/src/map/ShipmentList.jsx` | Compact table/cards with route subline, status glyph, freshness, SIM chip, exception bar, sortable headers |
| Map workspace | `frontend/src/map/MapView.jsx` | Dominant dark map, markers, clusters, `plannedRoute`, hubs, collapsible legend, selection overlay, point picking |
| Details & actions rail | `frontend/src/map/ShipmentDetail.jsx` | Overview, route info, timeline (`Timeline.jsx`), audit (`AuditTrail.jsx`), purposeful operational action area |
| Create workflow | `frontend/src/map/ShipmentCreate.jsx` | Map-linked origin/destination picking, 3-step progress, reference generator, mode/carrier/ETA, route preview |
| Analytics workspace | `frontend/src/analytics/AnalyticsPanel.jsx` | 50px KPI strip + fixed drawer with pipeline-backed charts and accessible data tables |
| Sign-in modal | `frontend/src/session/LoginScreen.jsx` | Flat `--surface-1` backdrop, `--surface-2` card, operational copy |

### 9.1 Fulfillment components — deferred to Phase 3

`PROJECT.md` §4 promises fulfillment surfaces, but **none are specified or built yet**.
Order entry, allocation preview, split-hub explanation, hub zone capacity pressure, batch
expiry/write-off and return inspection will be added to this inventory in Phase 3 alongside
`MAP_UX.md` §0. Until then:

- Do not style or build a fulfillment component from the data model alone.
- Each new surface must declare its states (loading, empty, stale, error, permission-denied)
  and its tokens here before implementation, per the anti-slop rules.
- The existing token set is expected to suffice; a new colour or size means a new token with a
  measured contrast value, not a literal.
