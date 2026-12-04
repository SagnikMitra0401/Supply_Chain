# Design System Direction

> Owner of interaction behaviour: [`MAP_UX.md`](MAP_UX.md). This file owns visual
> language, tokens, density, motion and the anti-slop rules. Where the two touch,
> `MAP_UX.md` decides *what the operator can do*; this file decides *how it looks*.
> `AGENT_RULES.md` wins over both.

## 1. Art direction

Build an **instrument, not a website**. The product is a dark, dense operations
console for people watching freight move in real time: flat data surfaces, thin
borders, one accent blue, type that gets out of the way, and colour reserved for
meaning (status, freshness, mode) rather than decoration. Chrome is quiet and
rectilinear; the only rounded things are markers and the one modal. Nothing
animates unless motion carries information, nothing glows, and no surface is
lifted off the page unless it is genuinely floating above the map. If a screen
would still make sense as a marketing page, it is wrong.

The current app already points this way: a three-column map workspace, 2–6px
radii, a dark neutral palette, and status carried by both colour and glyph
(`frontend/src/styles.css`, `frontend/src/map/markers.js`). This document keeps
that direction and removes the remaining tells.

## 2. Anti-slop rules

Each rule names the banned pattern, why it reads as machine-generated, the
replacement, and whether the pattern is present in the codebase **today**.

1. **Gradient hero sections (purple→blue, or any decorative gradient).
   *Why it reads generated:* it is the default output of every landing-page
   template and signals "marketing", not "tool".
   *Do instead:* flat surface, no gradient behind content. One optional 2%
   radial wash is permitted on the sign-in screen only.
   *Present today:* partially — `styles.css:1089` paints a radial gradient glow
   behind the login card. Reduce it or remove; never add gradients elsewhere.

2. **Three equal rounded cards in a row under a hero.
   *Why:* the canonical "features" strip; it separates content that has no
   reason to be separated.
   *Do instead:* use the workspace grid and real information hierarchy, not a
   card row. KPI tiles may sit in a single flat strip with shared borders
   (not floating cards).
   *Present today:* no. Keep it that way.

3. **Glassmorphism / backdrop blur / translucent panels.
   *Why:* borrowed from consumer UI trends; it destroys text contrast over a
   busy map and reads as decoration.
   *Do instead:* opaque panels (`--surface-2`) with a 1px border. Map overlays
   may be 92% opaque, never blurred.
   *Present today:* no `backdrop-filter` anywhere. Good.

4. **Large border radius on everything (≥12px on panels, buttons, inputs).
   *Why:* softness is the fastest way to make a dense tool look like a template.
   *Do instead:* 2px chips, 3px controls, 4px panels, 6px modal only. Circles
   only for map markers, status dots and avatars.
   *Present today:* no — radii are 2–6px. Enforce the cap.

5. **Emoji used as iconography.**
   *Why:* emoji render differently per OS, cannot inherit colour, and are the
   single strongest "generated" tell in an enterprise tool.
   *Do instead:* a 16px stroke icon set at 1.5px weight, or a text label. If an
   icon set is introduced, it must be a real dependency with a licence, added
   with a reason in the report.
   *Present today:* none in JSX; only `×` and `→` glyphs. Acceptable, but `×`
   must keep its `aria-label`.

6. **A decorative icon above or beside every heading.**
   *Why:* it adds no information and is used to make sparse layouts feel full.
   *Do instead:* headings are text. Icons appear only where they replace a
   repeated word (e.g. a sort arrow), never as ornament.
   *Present today:* no.

7. **Generic empty states ("Welcome back!", "Nothing here yet 😊", "Let's get
   started").
   *Why:* they address the reader as a visitor, not an operator with a task.
   *Do instead:* state the condition and the next action in the operator's
   vocabulary: "No shipments match these filters. Clear filters."
   *Present today:* mostly good — `App.jsx:579-582`, `ShipmentDetail.jsx:44`.
   Two exceptions to fix: the login screen's marketing hint and its duplicated
   second hint paragraph (`LoginScreen.jsx:14-16,61-63`).

8. **Centred marketing copy inside the operational tool.
   *Why:* centred multi-line prose is a landing-page layout; operators scan
   left-aligned data.
   *Do instead:* left-align everything inside the workspace. Centring is
   allowed only for the sign-in card and true modals.
   *Present today:* the sign-in card is centred (correct); its copy is
   marketing-flavoured (see rule 7).

9. **Drop shadows on flat data surfaces (tables, charts, lists, panels that are
   in the document flow).
   *Why:* shadow implies z-order that does not exist, and the blur reads as
   generic SaaS styling.
   *Do instead:* elevation only for things floating over the map or a modal.
   Lists, charts and panels use borders, never shadows.
   *Present today:* **yes, too much** — `.map__legend` (`styles.css:293`),
   `.map-panel` (`:507`) and `.map__tip` (`:383`) carry large blurred shadows.
   These are legitimate overlays but the blur radius is excessive; collapse to
   the two-step elevation scale in §5.

10. **Gradient text / `background-clip: text`.
    *Why:* pure decoration with no data meaning; breaks at high contrast.
    *Do instead:* solid text colour.
    *Present today:* no.

11. **Animated counters, count-ups, number tickers.**
    *Why:* motion on numbers makes an operational figure unreadable exactly
    when it changes, which is when it matters.
    *Do instead:* numbers change instantly; show the delta as text if needed.
    *Present today:* no. Never add.

12. **Illustration-style empty or error states (isometric boxes, mascots).
    *Why:* consumes vertical space in a tool where space is the product.
    *Do instead:* one sentence, one action, no image.
    *Present today:* no.

13. **A "dashboard" that is really a marketing page** (hero metrics, big
    friendly numbers, cards with rounded corners and generous padding).
    *Why:* it optimises for a screenshot, not for a shift.
    *Do instead:* charts are compact, bounded, and subordinate to the map
    (§7). Every number is traceable to a range, zone, mode and pipeline.
    *Present today:* no, and `AnalyticsPanel` already labels range/zone/mode/
    pipeline (`analytics/AnalyticsPanel.jsx:41-46`). Preserve that.

14. **Status colour reused for chrome** (green focus rings, blue "success"
    buttons, amber borders on neutral panels).
    *Why:* it steals the meaning of the status palette and makes a neutral
    control look like an alert.
    *Do instead:* chrome uses one accent (`--focus`) and neutrals only. Status
    hues appear exclusively on status-bearing elements.
    *Present today:* **yes** — `.retry:focus-visible` uses `--positive`
    (`styles.css:115`) while every other control focuses with `--info`. Fix.

15. **Colour as the only carrier of status, freshness or mode.**
    *Why:* ~8% of men have a colour-vision deficiency, and a screenshot in
    greyscale must still be readable.
    *Do instead:* the three orthogonal encodings in §4. Every marker has a
    shape and a text label in its tooltip and list row.
    *Present today:* partly — glyphs exist (`markers.js:21-28`) but freshness
    and mode rely on wording only, and the legend dot is not reachable by
    keyboard because the legend is `pointer-events: none` (`styles.css:292`).

16. **Pulsing / breathing "live" indicators, ambient animation, looping
    glows.**
    *Why:* it promises a data stream. This phase has no WebSocket, so a pulse
    would be a lie as well as a cliché.
    *Do instead:* static state, explicit "fetched 2 min ago — updates are not
    pushed" text (already implemented in `frontend/src/health/dataState.js`).
    *Present today:* no. Do not add until Phase 2 actually delivers pushes.

17. **Fake precision and invented numbers** (a chart axis that starts at a
    non-zero baseline for bars, a percentage with no denominator, a "trend"
    with one data point).
    *Why:* it is the machine-generated habit of filling a layout with plausible
    data.
    *Do instead:* bars always start at zero; label sparse data as sparse; never
    interpolate gaps.
    *Present today:* bars are relative to peak and zero-based
    (`analytics/analytics.js:64-69`). Keep; add an explicit "peak N/day" axis
    label, which exists (`AnalyticsPanel.jsx:152-158`).

18. **Token drift: hard-coded colours and sizes outside the token block.**
    *Why:* it is the fingerprint of generated CSS — values copied per rule
    rather than derived from a system.
    *Do instead:* every colour and spacing value comes from a token in §3/§5.
    *Present today:* **yes** — `#e0b070` (`styles.css:130,657`), `#e08a82`
    (`:817`), `#6bb0e0` (`:1345`), `#8fa3b8` (`:493`), `#c9d4e0`
    (`MapView.jsx:30`), plus five near-duplicate dark hexes. Consolidate.

19. **Layout coupled to magic pixel offsets** (`calc(100vh - 300px)`).
    *Why:* it betrays a layout assembled by trial and error, and it breaks when
    any chrome above it changes height.
    *Do instead:* flex/grid with `min-height: 0` and `flex: 1`, as the workspace
    already does (`styles.css:139-145`); give the map `flex: 1` inside its grid
    cell.
    *Present today:* **yes** — `.list/.detail` and `.map` both use
    `calc(100vh - 300px)` (`styles.css:154,267`).

20. **Dead style hooks / orphan classes.**
    *Why:* classes referenced by JSX with no CSS (or vice versa) mean the visual
    system and the components have drifted — a generated-code symptom.
    *Do instead:* every class in JSX resolves to a rule; every rule is used.
    *Present today:* **yes** — `workspace__map`, `analytics__status-label`,
    `create__steps`, `filters__search` are referenced but unstyled.

## 3. Colour tokens

Dark theme only in Phase 1 (`color-scheme: dark`). Light theme is deferred and
must not be half-built. Values are sRGB hex; contrast ratios are computed with
the WCAG 2.x relative-luminance formula and measured against the surface named
in each block. Body text needs ≥4.5:1; UI boundaries and meaningful graphics
need ≥3:1 (WCAG 2.2 SC 1.4.11); large text ≥3:1.

### 3.1 Surfaces

| Token | Value | Use |
|---|---|---|
| `--surface-0` | `#0d1116` | Map canvas backdrop, page background behind the map |
| `--surface-1` | `#12161b` | App background |
| `--surface-2` | `#171c22` | Panels, list, detail, analytics, inputs |
| `--surface-3` | `#1d242c` | Hover / pressed row |
| `--surface-selected` | `#1f3a52` | Selected row or marker callout |

`--surface-selected` is 1.46:1 against `--surface-2`, so **selection is never
signalled by this fill alone** — pair it with a 2px left accent bar and
`aria-pressed`/`aria-selected`.

### 3.2 Borders

| Token | Value | Ratio on `--surface-2` | Use |
|---|---|---|---|
| `--border-subtle` | `#2f3843` | 1.44:1 | Grouping separators only, never the sole cue for a control |
| `--border-strong` | `#5b6977` | 3.04:1 | Input/button boundaries, selected panel edge |
| `--border-focus` | `#6cb6e8` | 7.75:1 | Focus ring, 2px |

The current `--line #2b333d` is 1.3:1 on `--surface-2` and is the *only*
boundary on inputs and buttons (`styles.css:799`), which fails 1.4.11 for
controls. Split it into subtle/strong as above.

### 3.3 Text

| Token | Value | On `--surface-2` | Use |
|---|---|---|---|
| `--text-primary` | `#e7ebf1` | 14.32:1 | Values, headings, references |
| `--text-secondary` | `#9aa6b4` | 6.93:1 | Labels, metadata, helper text |
| `--text-tertiary` | `#6b7785` | 3.76:1 | Axis ticks and disabled text **only** — never body copy |
| `--text-on-selected` | `#e7ebf1` | 9.83:1 on `#1f3a52` | Selected-row text |
| `--text-on-status` | `#0d1116` | ≥6.0:1 on every status fill | Text inside a filled status pill |

### 3.4 Status (colour **and** glyph, never colour alone)

Measured on `--surface-2` `#171c22`.

| Status | Token | Value | Ratio | Glyph |
|---|---|---|---|---|
| `created` | `--status-created` | `#8fa3b8` | 6.61 | filled dot |
| `in_transit` | `--status-in-transit` | `#5aa2d6` | 6.18 | filled dot |
| `delayed` | `--status-delayed` | `#d9a24a` | 7.52 | filled dot, diamond |
| `exception` | `--status-exception` | `#e2705f` | 5.48 | filled dot, triangle |
| `delivered` | `--status-delivered` | `#5fae7f` | 6.40 | filled dot, check |
| `cancelled` | `--status-cancelled` | `#a3aeba` | 7.60 | hollow ring |

The `delayed`, `exception` and `delivered` shapes are proposals for Phase 1.5
iconography; until a shape set exists, the text label carries the distinction
and the dot colour is supplementary. The current `--danger #b3574f` is
3.58:1 on `--surface-2`, used as 10px chip text (`styles.css:229-258`) — a real
contrast failure that `#e2705f` fixes.

### 3.5 Freshness (no hue)

Freshness is **not** a status colour and must not borrow one.

| State | Rule | Encoding |
|---|---|---|
| `fresh` | observed ≤ 15 min | no marker decoration; text "Observed 4 min ago" |
| `aging` | 15 min – 2 h | 1px outer ring at 40% white on the marker |
| `stale` | > 2 h | dashed outer ring + text "Observed 6 h ago" |
| `unknown` | no `locationObservedAt` | no marker plotted; row shows "No location reported" |

Thresholds live in one constant and must match `freshnessLabel` in
`frontend/src/map/markers.js` so the text and the decoration never disagree.

### 3.6 Mode (no hue)

| State | Encoding |
|---|---|
| `live` | solid marker, no ring, text badge "Live" |
| `simulation` | **dashed** outer ring (`--status-delayed` at full strength) + always-visible text badge "Simulated" + a persistent mode banner in the top bar |

Simulation may reuse the amber hue internally, but the *meaning* is carried by
the dash pattern and the word. A simulated shipment must still show its own
status colour inside the dashed ring.

### 3.7 Charts

Categorical series (max 6, in order; all ≥5.4:1 on `--surface-2`):
`#5aa2d6`, `#57b8a6`, `#d9a24a`, `#e2705f`, `#93c47d`, `#d08fb8`.
Neighbouring hues alternate warm/cool so two adjacent series never rely on
similar luminance. Single-series charts use `--status-in-transit`.
Gridlines `#232b34` (decorative, 1.2:1 — allowed because the axis labels carry
the values). Axis text `--text-tertiary`.

## 4. Type scale

Root font size stays 14px (matches the existing app). All sizes in px.

| Token | Size / line-height | Weight | Use |
|---|---|---|---|
| `--font-micro` | 10 / 1.2 | 600, `.06em` tracking, uppercase | Eyebrows, legend group titles, axis ticks |
| `--font-caption` | 11 / 1.35 | 400 | Metadata, timestamps, pipeline name |
| `--font-body-sm` | 12 / 1.45 | 400 | List rows, form values, timeline |
| `--font-body` | 13 / 1.5 | 400 | Default body, panel prose |
| `--font-title-sm` | 14 / 1.3 | 600 | Reference in detail, panel titles |
| `--font-title` | 16 / 1.3 | 600 | Section titles, top-bar product name |
| `--font-display` | 20 / 1.2 | 600 | Only the sign-in heading |

Rules:
- **No operative text below 11px.** 10px is allowed only for uppercase micro
  labels. The current app sets 9.5px legend titles and 10.5px metadata
  (`styles.css:298,565`); raise them.
- Numerals are tabular (`font-variant-numeric: tabular-nums`) everywhere a
  count, duration, coordinate, percentage or timestamp appears — not only in
  the analytics tile.
- Monospace (`ui-monospace`) is for references, IDs and coordinates only.
- Font stack stays the system UI stack (`'Segoe UI', system-ui, …`); no web font
  is added without a reason in the report (bundle weight vs. gain).

## 5. Spacing, radius, elevation

**Spacing** (px, 4px base): `2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48`.
Use 2/4 inside a control, 6/8 between related items, 12/16 inside a panel,
20/24 between panels. Existing code uses 6/8/10/12/16 — 10 is retired.

**Layout metrics** (derived from the current app, `styles.css:139-145`):
- Workspace columns: `300px | minmax(0,1fr) | 320px`; 12px gutters.
- Below 1100px: `260px | 1fr`, detail moves full-width underneath.
- Below 760px: single column, map 60vh, list/detail capped at 260px.
- Panel padding 12px; panel header 28px tall; control height 24 / 28 / 32px.
- List row height 40px (two lines) or 28px (compact single line); map overlay
  chrome 26px; legend max width 194px.
- Map keeps `min-height: 320px`.

**Radius**: `--radius-chip 2`, `--radius-control 3`, `--radius-panel 4`,
`--radius-modal 6`, `--radius-round 999` (markers/dots only). Nothing above 6px
except circles.

**Elevation** (`box-shadow`):
- `--elevation-0`: none — every in-flow surface (list, detail, filters,
  analytics, charts, tables).
- `--elevation-1`: `0 1px 2px rgba(0,0,0,.40)` — sticky bars, popovers.
- `--elevation-2`: `0 8px 24px rgba(0,0,0,.50)` — only map overlays
  (legend, selected/cluster panel, tooltip) and the modal.

Rule: if an element is not floating above the map or a modal, it gets
`--elevation-0`.

## 6. Icons and symbols

- Status glyphs are drawn as CSS shapes today (`markers.js`, `styles.css`
  `.dot--hollow`, `.dot--dashed`). Keep that: it costs nothing and scales.
- If an SVG icon set is added, it must be 16px, 1.5px stroke, `currentColor`,
  and licensed. Record the dependency and licence in the report.
- Never use emoji. Never use a glyph as the only label for an action.
- `×` for close is acceptable only with `aria-label` (already present,
  `MapView.jsx:337-342`).

## 7. Data visualisation

**Hard rule: charts never displace the map.** The map is the primary canvas
(`PROJECT.md` §4, `MAP_UX.md` §1). Analytics is a bounded region *below* the
workspace, collapsible, with `max-height` fixed so a wide chart cannot push the
map off-screen. On screens under 1100px the analytics region scrolls into view
only when requested.

Chart anatomy (each chart must have all of these, per Carbon's chart-anatomy
guidance):
1. A title stating the question, not the chart type ("Shipments created per
   day", not "Bar chart").
2. Range, time zone, mode and pipeline name in the caption — already
   implemented (`AnalyticsPanel.jsx:41-46`).
3. Axis ticks at consistent increments; bar axes start at **zero**.
4. Direct labels where space allows; a legend only when ≥2 series.
5. A freshness stamp ("Updated 2 min ago", "stale" after 5 min — existing
   constants in `analytics/analytics.js:10-11`).

Rules:
- Bar or line only. No pie, donut or gauge for quantitative comparisons (they
  encode quantity as angle/area, which people read poorly — NN/g). The cluster
  donut is a categorical *badge*, not a chart, and is exempt.
- No 3D, no stacked bars by default, no dual axes.
- Never interpolate a gap; leave it empty and label the gap.
- Empty series → explicit sentence ("No live shipments in this range"), not an
  empty axis. Already present.
- Loading → skeleton bars of the real height, not a centred spinner and not a
  layout collapse.
- Stale → keep the last numbers, dim the frame, show the timestamp; do **not**
  recolour the data.
- Error → inline message plus a retry control; keep the last good numbers
  visible and labelled as last known.
- Every chart needs a table or text alternative for screen readers
  (`NFR-ACC-01`, `FR-MAP-08`).

Palette and contrast are in §3.7.

## 8. Map styling

- **Basemap**: dark, low-saturation, low-contrast so shipment markers dominate.
  OpenFreeMap `liberty` is not a dark style; apply a single wrapper filter on
  the vector canvas (`filter: saturate(.65) brightness(.8) contrast(.95)`) and
  verify labels stay legible. Raster fallback uses the same wrapper.
- Never let the basemap's own colours compete with status hues: avoid red/amber
  roads and POIs; if the provider style cannot be tuned, dim it further rather
  than recolouring markers.
- **Marker hierarchy** (largest to smallest visual weight):
  selected shipment > exception > delayed > other shipments > hubs > endpoints.
- Shipment marker: 12px dot, 2px `--surface-0` ring, 1px 45%-white halo.
  Selected: 15px, plus a 7px and 13px tone-tinted halo ring.
  Hover: tooltip only, `riseOnHover`, no scale animation.
- Cluster: 28–48px donut by status share, count in tabular numerals on an
  opaque inner disc. Cluster click either zooms to split or opens the
  same-point list (existing behaviour in `MapView.jsx:74-91`; keep it).
- Hub: 8px square outline, neutral — hubs are context, not status.
- Origin/destination: 5px dashed ring in `--text-secondary`, only when a
  shipment is selected.
- **Legend** has three separate groups, never merged: Status (glyph+colour+
  label), Freshness (ring style+text), Mode (dash+text). It must be
  keyboard-focusable and collapsible; the current legend is
  `pointer-events: none` and cannot be reached (`styles.css:292`).
- Unknown location is never plotted. It appears in the list with "No location
  reported" (`FR-SH-08`).

## 9. Density and layout

Derived from the app that exists today (`frontend/src/App.jsx`,
`styles.css`):

```
┌ top bar: product · readiness badge · org · user ─────────────┐
├ session bar ────────────────────────────────────────────────┤
├ filter bar: status · carrier · mode · window · search ──────┤
├ create shipment (collapsed one-line action) ────────────────┤
├──────────┬──────────────────────────────┬───────────────────┤
│ shipment │            map               │  detail + timeline│
│ list     │  legend (3 groups)           │  + audit + commands│
│ 300px    │  overlays: fit, selected     │  320px            │
├──────────┴──────────────────────────────┴───────────────────┤
├ analytics: KPI strip + 2 bounded charts (collapsible) ──────┤
└ footer: readiness detail · org · db check ──────────────────┘
```

- The map is the largest region at every breakpoint and never scrolls away
  while an operator is acting on a shipment.
- `MAP_UX.md` §2 offers a *suggested* layout with a left rail for filters and
  saved views and a bottom time-playback strip. The app ships the top filter
  bar shown above; it is the layout this specification styles. Moving filters
  into a rail is a layout change that needs its own change, not a styling
  tweak, and is not part of B1.
- Panels align to a 12px gutter grid; headings share one left edge.
- No horizontal scroll at 1280px. At 1024px the detail panel drops below.
- Dense rows, generous *between* sections: density inside a list is a feature;
  crowding the whole page is not.

## 10. Motion

- Durations: 120ms for colour/border, 180ms for panel reveal, ≤240ms for map
  pan/zoom (Leaflet's own default). Nothing exceeds 300ms.
- Easing: `cubic-bezier(0.2, 0, 0, 1)`.
- **Animation is never the only signal.** Every state change is also visible
  statically (text, glyph, border, position).
- `@media (prefers-reduced-motion: reduce)`: disable all transitions and set
  `animate: false` on Leaflet pan/fit. The current map calls `animate: true`
  in three places (`MapView.jsx:85,282,421`) with no reduced-motion branch —
  add one.
- No looping animation, no pulsing "live" dot (see anti-slop rule 16), no
  entrance animation for panels that already exist on load.

## 11. Component inventory (migration surface)

Every component below is mapped to the file that implements it **today**. The
"state gap" column is what must still be built; the work queue lives in
[`DESIGN_GAPS.md`](DESIGN_GAPS.md).

| Component | Implemented in | State gap |
|---|---|---|
| App shell / workspace grid | `frontend/src/App.jsx` + `.app/.workspace` | panel resize, focus order |
| Top bar | inline in `App.jsx:590-601` | no org name, no mode banner |
| Readiness badge | `session/SessionBar.jsx`, `health/status.js` | static only, fine for Phase 1 |
| Session bar | `session/SessionBar.jsx` | no organization switcher (`ADR 0009`) |
| Login screen | `session/LoginScreen.jsx` | marketing copy, duplicate hint |
| Filter bar | `map/FilterBar.jsx` | no freshness/exception filter (`FR-MAP-05`) |
| Shipment list | `map/ShipmentList.jsx` | no column header, no sort, no freshness glyph |
| Shipment detail | `map/ShipmentDetail.jsx` | no route, no hub hand-off |
| Timeline | `map/Timeline.jsx` + `map/timeline.js` | no source/received time until `A1.6` |
| Audit trail | `map/AuditTrail.jsx` | not paginated |
| Create shipment | `map/ShipmentCreate.jsx` + `map/createDraft.js` | defaults to **simulation** (`App.jsx:50`) — must default to live |
| Map canvas | `map/MapView.jsx` | no layer toggle, no reduced-motion |
| Marker + cluster render | `map/markers.js`, `map/clusters.js` | freshness encoding |
| Map legend | inline `MapView.jsx:311-329` | three groups, keyboard, collapsible |
| Map overlay panel | inline `MapView.jsx:331-401` | elevation, focus trap |
| Tile adapter | `map/tileProvider.js` | dark treatment |
| Status chip / tone | `styles.css .chip` + `markers.js` | contrast (`--danger`) |
| Analytics panel | `analytics/AnalyticsPanel.jsx` + `analytics/analytics.js` | loading skeleton, stale/error states |
| KPI strip | inline `analytics__kpis` | should share borders, not cards |
| Empty states | inline strings across components | inconsistent tone |
| **Missing:** organization switcher | — | `ADR 0009`, `FR-ID-02` |
| **Missing:** hub layer | `hubs={[]}` hard-coded, `App.jsx:652` | `FR-MAP-03` |
| **Missing:** exception panel | — | `PROJECT.md` §5.10 |
| **Missing:** simulation controls | — | Phase 3, do not build now |
| **Missing:** route polyline | — | Phase 3 |
| **Missing:** toast / inline feedback | scattered `form-error` | one feedback pattern |

## 12. Sources consulted

Read on 2026-12-04 while writing this specification. Patterns were extracted;
no screens, assets or branding were copied.

- Linear, *The Linear Method* — https://linear.app/method — restraint in
  chrome, dense-but-quiet product UI.
- Grafana, *Dashboard best practices* —
  https://grafana.com/docs/grafana/latest/dashboards/build-dashboards/best-practices/
  — a dashboard answers a question; reduce cognitive load; avoid unnecessary
  refresh; meaningful colour.
- IBM Carbon, *Data visualization — color palettes* —
  https://carbondesignsystem.com/building-blocks/data-visualization/color-palettes/
  — categorical hue ordering, gradients discouraged for quantitative data.
- IBM Carbon, *Chart anatomy* —
  https://carbondesignsystem.com/building-blocks/data-visualization/chart-anatomy/
  — required chart elements, direct labelling over legends.
- IBM Carbon, *Axes and labels* —
  https://carbondesignsystem.com/building-blocks/data-visualization/axes-and-labels/
  — zero baseline for bars, never interpolate gaps, landmark ticks.
- IBM Carbon, *Legends* —
  https://carbondesignsystem.com/building-blocks/data-visualization/legends/
  — legend placement, 80%-opacity overlay for geospatial, texture as an
  accessibility aid.
- IBM Carbon, *Spacing* —
  https://carbondesignsystem.com/building-blocks/foundations/spacing/
  — 2/4/8 spacing multiples, space as hierarchy.
- W3C WAI, *Understanding SC 1.4.11 Non-text Contrast* —
  https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html — 3:1 for
  control boundaries, focus indicators and meaningful graphics.
- Nielsen Norman Group, *Dashboards: Making Charts and Graphs Easier to
  Understand* — https://www.nngroup.com/articles/dashboards-preattentive/
  — operational vs analytical dashboards; length and 2D position encode
  quantity; colour is a categorical cue, not a quantitative one.
- GitHub Primer — https://primer.style/ — neutral-first chrome for dense
  developer tools (index page only; no token values copied).

Product references already recorded in `RESEARCH_REFERENCES.md` (project44,
FourKites, AfterShip) were used as category context only; no UI was inspected
closely enough to cite a specific pattern.
