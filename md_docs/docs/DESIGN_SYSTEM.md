# Design System Direction

> Owner of interaction behaviour: [`MAP_UX.md`](MAP_UX.md). This file owns visual
> language, tokens, density, motion and the anti-slop rules. Where the two touch,
> `MAP_UX.md` decides *what the operator can do*; this file decides *how it looks*.
> `AGENT_RULES.md` wins over both.
>
> **Implementation status, 2026-12-05:** this specification is implemented in
> `frontend/src/styles.css` (tokens in `:root`, block ends line 94) and the
> components named in §11. The "present today" notes in §2 record the state at
> the time each rule was written; where the code has since changed, the note now
> says so. Open work lives in [`DESIGN_GAPS.md`](DESIGN_GAPS.md).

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
   *Present today:* **fixed 2026-12-05.** The radial glow is gone; `.login`
   is flat `--surface-1` and the card is `--surface-2` with a
   `--border-strong` edge (`styles.css:1344-1361`). Never add a gradient
   elsewhere.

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
   *Present today:* **fixed 2026-12-05.** `LoginScreen.jsx:14-17` now carries
   one hint: what the workspace is, plus that access needs an organization
   membership. The duplicate second paragraph is gone.

8. **Centred marketing copy inside the operational tool.
   *Why:* centred multi-line prose is a landing-page layout; operators scan
   left-aligned data.
   *Do instead:* left-align everything inside the workspace. Centring is
   allowed only for the sign-in card and true modals.
   *Present today:* the sign-in card is centred (correct) and its copy is now
   operational rather than marketing (`LoginScreen.jsx:14-17`). Good.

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
    *Present today:* **fixed 2026-12-05.** Every `:focus-visible` uses
    `--focus-ring` (for example `styles.css:196,353,1149,1489-1491`); no focus
    rule references a status token.

15. **Colour as the only carrier of status, freshness or mode.**
    *Why:* ~8% of men have a colour-vision deficiency, and a screenshot in
    greyscale must still be readable.
    *Do instead:* the three orthogonal encodings in §4. Every marker has a
    shape and a text label in its tooltip and list row.
    *Present today:* **fixed 2026-12-05.** Glyphs exist (`markers.js:21-28`);
    freshness is now a marker ring and a list glyph (`ship--freshness-*`,
    `list__freshness--*`, `styles.css:415-455,682-710`); mode is a dashed ring;
    and the legend is a `<details>` element reachable by keyboard
    (`MapView.jsx:365`). Two residual issues are tracked as gaps 27 and 28.

16. **Pulsing / breathing "live" indicators, ambient animation, looping
    glows.**
    *Why:* it promises a data stream. This phase has no WebSocket, so a pulse
    would be a lie as well as a cliché.
    *Do instead:* static state, explicit "fetched 2 min ago — updates are not
    pushed" text (`frontend/src/health/dataState.js`, rendered in the footer at
    `App.jsx:618,740`).
    *Present today:* no pulse, and the honest fetch-age line is shown. Covers
    gap 18. Do not add a glow until Phase 2 actually delivers pushes.

17. **Fake precision and invented numbers** (a chart axis that starts at a
    non-zero baseline for bars, a percentage with no denominator, a "trend"
    with one data point).
    *Why:* it is the machine-generated habit of filling a layout with plausible
    data.
    *Do instead:* bars always start at zero; label sparse data as sparse; never
    interpolate gaps.
    *Present today:* bars are relative to peak and zero-based
    (`analytics/analytics.js:64-69`) and the chart captions its range and peak
    (`AnalyticsPanel.jsx`). Keep; no invented trend.

18. **Token drift: hard-coded colours and sizes outside the token block.**
    *Why:* it is the fingerprint of generated CSS — values copied per rule
    rather than derived from a system.
    *Do instead:* every colour and spacing value comes from a token in §3/§5.
    *Present today:* **fixed 2026-12-05.** No raw colour exists outside the
    `:root` token block: the last colour literal after line 94 is none, and
    `MapView.jsx` no longer carries a hex (the old `ENDPOINT_COLOR` is gone). Verify
    with the grep in gap 4.

19. **Layout coupled to magic pixel offsets** (`calc(100vh - 300px)`).
    *Why:* it betrays a layout assembled by trial and error, and it breaks when
    any chrome above it changes height.
    *Do instead:* flex/grid with `min-height: 0` and `flex: 1`, as the workspace
    already does (`styles.css:139-145`); give the map `flex: 1` inside its grid
    cell.
    *Present today:* **fixed 2026-12-05.** No `calc(100vh - Npx)` remains;
    `.workspace` uses `flex: 1; min-height: 0` with `300px | 1fr | 320px`, and
    `.workspace__map` and the panels fill their cells (`styles.css:239-262`).

20. **Dead style hooks / orphan classes.**
    *Why:* classes referenced by JSX with no CSS (or vice versa) mean the visual
    system and the components have drifted — a generated-code symptom.
    *Do instead:* every class in JSX resolves to a rule; every rule is used.
    *Present today:* **fixed 2026-12-05.** All four classes now resolve to a
    rule (`workspace__map`, `analytics__status-label`, `create__steps`,
    `filters__search`; `styles.css`). Keep a periodic orphan check.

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

The old `--line #2b333d` (1.34:1 on `--surface-2`) is retired. Inputs, selects
and buttons now use `--border-strong` (`styles.css:1134-1138`); separators use
`--border-subtle`.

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
and the dot colour is supplementary. The retired `--danger #b3574f` was 3.58:1
on `--surface-2` and was used as 10px chip text; `#e2705f` replaces it and the
status tokens are the only status hues in `:root` (`styles.css:28-34`).

### 3.5 Freshness (no hue)

Freshness is **not** a status colour and must not borrow one.

| State | Rule | Encoding |
|---|---|---|
| `fresh` | observed ≤ 15 min | no marker decoration; text "Observed 4 min ago" |
| `aging` | 15 min – 2 h | 1px outer ring at 40% white on the marker |
| `stale` | > 2 h | dashed outer ring + text "Observed 6 h ago" |
| `unknown` | no `locationObservedAt` | no marker plotted; row shows "No location reported" |

Thresholds live in one constant, `FRESHNESS_THRESHOLDS_MS`
(`frontend/src/map/markers.js:51-54`), and the label and the marker ring read
the same source, so the text and the decoration cannot disagree. Implemented.

### 3.6 Mode (no hue)

| State | Encoding |
|---|---|
| `live` | solid marker, no ring, text badge "Live" |
| `simulation` | **dashed** outer ring (`--status-delayed` at full strength) + always-visible text badge "Simulated" per marker and row. A persistent top-bar mode banner is **not** implemented; the marker dash, the list chip and the "Simulated" tooltip currently carry it (gap 30). |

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
  labels. This is enforced: every `--font-micro` use in `styles.css` is paired
  with `text-transform: uppercase`, and no literal `font-size` remains outside
  the token block.
- Numerals are tabular (`font-variant-numeric: tabular-nums`) everywhere a
  count, duration, coordinate, percentage or timestamp appears. This is now
  applied in 15 rules (list count/meta/freshness, detail facts, timeline,
  filters summary, analytics, footer), not only the analytics tile.
- Monospace (`ui-monospace`) is for references, IDs and coordinates only.
- Font stack stays the system UI stack (`'Segoe UI', system-ui, …`); no web font
  is added without a reason in the report (bundle weight vs. gain).

## 5. Spacing, radius, elevation

**Spacing** (px, 4px base): `2, 4, 6, 8, 12, 16, 20, 24, 32, 40, 48`.
Use 2/4 inside a control, 6/8 between related items, 12/16 inside a panel,
20/24 between panels. 10 is retired; a handful of `padding: … 10px` declarations
remain (gaps 29).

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
- `--elevation-1`: `0 1px 2px rgba(0,0,0,.40)` — top bar, session bar,
  popovers.
- `--elevation-2`: `0 8px 24px rgba(0,0,0,.50)` — only map overlays
  (legend, selected/cluster panel, tooltip) and the modal.

Rule: a surface gets elevation only if it floats above the map, is a modal, or
is the sticky top/session bar that separates chrome from data. Everything else
is `--elevation-0`.

Implementation state (2026-12-05): legend, map panel and tooltip use
`--elevation-2` (`styles.css:565,648,785`); the top bar and session bar use
`--elevation-1` (`:125,1311`); list, detail, create, filters and analytics use
`--elevation-0` (`:262,1162,1267,1415`). The login card — the one true modal —
uses `--elevation-2` (`:1361`) on a `100vh` scrim, which is correct.

## 6. Icons and symbols

- Status glyphs are drawn as CSS shapes today (`markers.js`, `styles.css`
  `.dot--hollow`, `.dot--dashed`). Keep that: it costs nothing and scales.
- If an SVG icon set is added, it must be 16px, 1.5px stroke, `currentColor`,
  and licensed. Record the dependency and licence in the report.
- Never use emoji. Never use a glyph as the only label for an action.
- `×` for close is acceptable only with `aria-label` (present,
  `MapView.jsx` cluster/selected overlay close buttons).

## 7. Data visualisation

**Hard rule: charts never displace the map.** The map is the primary canvas
(`PROJECT.md` §4, `MAP_UX.md` §1). Analytics is a bounded region *below* the
workspace with `max-height: 260px` on its body and a Hide/Show control
(`AnalyticsPanel.jsx:58-66,105`; `styles.css:1432-1435`), so a wide chart cannot
push the map off-screen. This is implemented.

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
  layout collapse. Implemented (`analytics__skeleton`).
- Stale → keep the last numbers, dim the frame, show the timestamp; do **not**
  recolour the data. Implemented (`analytics--stale`, `analytics__stale-note`).
- Error → inline message plus a retry control; keep the last good numbers
  visible and labelled as last known. Implemented
  (`AnalyticsPanel.jsx:92-97`).
- Every chart needs a table or text alternative for screen readers
  (`NFR-ACC-01`, `FR-MAP-08`). The status chart ships a hidden data table
  (`AnalyticsPanel.jsx:167-185`); the throughput chart still lacks one — gap 31.

Palette and contrast are in §3.7.

## 8. Map styling

- **Basemap**: dark, low-saturation, low-contrast so shipment markers dominate.
  Implemented as one wrapper filter,
  `filter: saturate(0.65) brightness(0.8) contrast(0.95)` on
  `.map__basemap` (`styles.css:548`), applied to both the vector canvas and the
  raster fallback because the class sits on the map wrapper.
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
  label), Freshness (ring style+text), Mode (dash+text), plus a Context group
  for hubs and clusters. Implemented as `<details className="map__legend">`
  with a focusable `<summary>` (`MapView.jsx:365-393`;
  `styles.css:551-613`), so it is keyboard-reachable and collapsible. The
  `pointer-events: none` that made the old legend inert is gone; the only
  remaining occurrence is the map-picking rule (`styles.css:1698`).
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
- The list is a real `<table>` with a sticky header row, a visually-hidden
  caption, and sortable Status/Updated columns (`ShipmentList.jsx:26-56`;
  `styles.css:285-363`). The sort contract and its ARIA defect are covered in
  gaps 27–28.

## 10. Motion

- Durations: 120ms for colour/border, 180ms for panel reveal, ≤240ms for map
  pan/zoom (Leaflet's own default). Nothing exceeds 300ms.
- Easing: `cubic-bezier(0.2, 0, 0, 1)`.
- **Animation is never the only signal.** Every state change is also visible
  statically (text, glyph, border, position).
- `@media (prefers-reduced-motion: reduce)`: disable all transitions and set
  `animate: false` on Leaflet pan/fit. Implemented: a `reducedMotionRef` reads
  the media query and every `animate:` option is `!reducedMotionRef.current`
  (`MapView.jsx:57-68,105,121,308`), with the CSS block at
  `styles.css:1801`.
- No looping animation, no pulsing "live" dot (see anti-slop rule 16), no
  entrance animation for panels that already exist on load.

## 11. Component inventory (migration surface)

Every component below is mapped to the file that implements it **today**, as of
2026-12-05. "Remaining" is what must still be built; the work queue lives in
[`DESIGN_GAPS.md`](DESIGN_GAPS.md).

| Component | Implemented in | Remaining |
|---|---|---|
| App shell / workspace grid | `frontend/src/App.jsx` + `.app/.workspace` (`styles.css:239-247`) | panel resize; explicit focus order |
| Top bar | inline in `App.jsx:718-730` + `.topbar` | no org name or mode banner in the bar; the org sits in the session bar and the footer |
| Readiness badge | `health/status.js` + `.badge` | static by design in Phase 1 |
| Session bar | `session/SessionBar.jsx` + `session/organizationSwitch.js` | implemented incl. organization switcher; covers gap 15 |
| Login screen | `session/LoginScreen.jsx` | implemented; one operational hint, no duplicate |
| Boot / session-check screen | `App.jsx` (`session === undefined`) | none |
| Filter bar | `map/FilterBar.jsx` + `map/filterQuery.js` | no freshness or exception filter (`FR-MAP-05`) |
| Create shipment | `map/ShipmentCreate.jsx` + `map/createDraft.js` | **defaults to `live`** (`App.jsx:56`); mode list comes from `session/allowedModes.js` |
| Shipment list | `map/ShipmentList.jsx` + `map/sort.js` | real `<table>`, sticky header, sortable Status/Updated; ARIA sort defect in gap 27 |
| Shipment detail | `map/ShipmentDetail.jsx` | no route or hub hand-off (Phase 3) |
| Timeline | `map/Timeline.jsx` + `map/timeline.js` | shows source, occurred and received time; location label |
| Audit trail | `map/AuditTrail.jsx` | not paginated |
| Map canvas | `map/MapView.jsx` | layer toggle and reduced motion implemented |
| Marker + cluster render | `map/markers.js`, `map/clusters.js` | freshness ring + dashed simulation ring implemented |
| Map legend | `MapView.jsx` `<details>` + `markers.js` `LEGEND_GROUPS` | three groups (Status/Freshness/Mode) plus Context; keyboard-reachable |
| Map overlay panel | inline `MapView.jsx` | `--elevation-2`; no focus trap |
| Hub layer | `MapView.jsx` hub markers + `map__layers` toggle, fed by `listHubs()` | implemented with toggle and "Hubs n/a" degraded state |
| Tile adapter | `map/tileProvider.js` + `.map__basemap` filter | dark treatment implemented |
| Status chip / tone | `styles.css .chip` + `markers.js` | status tokens per §3.4 |
| Analytics panel | `analytics/AnalyticsPanel.jsx` + `analytics/analytics.js` | collapsible, skeleton, stale and last-known states; throughput chart lacks a text alternative (gap 31) |
| KPI strip | `analytics__kpis` | implemented as a flat bordered strip, not cards |
| Feedback banner | `.feedback` + `role="alert"/"status"` | one pattern; covers gap 21 |
| Footer | inline `App.jsx:846-853` | shows readiness detail, org, DB check and fetch age |
| **Missing:** exception panel | — | `PROJECT.md` §5.10; gap 26 |
| **Missing:** simulation controls | — | Phase 3, do not build now |
| **Missing:** route polyline | — | Phase 3 |

## 12. Sources consulted

Read on 2026-12-04 while writing this specification, and re-checked on
2026-12-05 for the sortable-table ARIA pattern. Patterns were extracted; no
screens, assets or branding were copied.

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
- W3C WAI-ARIA 1.2, `aria-sort` property —
  https://www.w3.org/TR/wai-aria-1.2/#aria-sort — "Used in Roles: columnheader,
  rowheader"; authors SHOULD apply it to only one header per table.
- W3C WAI-ARIA APG, *Sortable Table Example* and *Table Pattern* —
  https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/ ,
  https://www.w3.org/WAI/ARIA/apg/patterns/table/ — `aria-sort` on the `<th>`,
  header text wrapped in a `<button>`, icons `aria-hidden`.
- W3C WAI-ARIA APG, *Grid and Table Properties* —
  https://www.w3.org/WAI/ARIA/apg/practices/grid-and-table-properties/ —
  caution against `aria-sort` on more than one column.
- Nielsen Norman Group, *Dashboards: Making Charts and Graphs Easier to
  Understand* — https://www.nngroup.com/articles/dashboards-preattentive/
  — operational vs analytical dashboards; length and 2D position encode
  quantity; colour is a categorical cue, not a quantitative one.
- GitHub Primer — https://primer.style/ — neutral-first chrome for dense
  developer tools (index page only; no token values copied).

Product references already recorded in `RESEARCH_REFERENCES.md` (project44,
FourKites, AfterShip) were used as category context only; no UI was inspected
closely enough to cite a specific pattern.
