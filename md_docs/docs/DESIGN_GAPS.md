# Design Gap Register

Work queue produced by the Design stream from
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md). Each gap has an owner tag, acceptance
criteria a reviewer can check, the requirement it closes, and a dated status
line with evidence. Requirement IDs come from
[`REQUIREMENTS.md`](REQUIREMENTS.md); "proposal" marks a gap that is not
required by the current phase but is needed for the visual system to hold
together.

Closed gaps are kept, not deleted — they are the history of what the frontend
applied. Status format is `**Status:** Closed|Open — 2026-12-05 — evidence`.

Owner tags:
- `[F]` frontend stream (`frontend/**`, `MAP_UX.md`)
- `[B]` backend stream (`backend/**`, contracts)
- `[F+B]` needs a contract change plus UI

Priorities: **P0** blocks the Phase 1 / M8 exit or contradicts a stated rule;
**P1** needed for the visual system to be coherent; **P2** polish.

---

## 1. `[F]` Restore contrast on control boundaries — P0

Current `--line #2b333d` was the only border on inputs, selects and buttons and
measured 1.34:1 against `--surface-2`, so a control's boundary failed WCAG 2.2
SC 1.4.11 (3:1).

**Done when:** inputs, selects and secondary buttons use `--border-strong`
`#5b6977` (3.04:1 on `--surface-2`); separators keep `--border-subtle`;
screenshot contrast check passes.
**Closes:** NFR-ACC-01, FR-MAP-08.

**Status:** Closed — 2026-12-05 — `styles.css:6-19` defines
`--border-subtle/strong/focus`; inputs and selects use `--border-strong`
(`styles.css:1134-1138`); no `--line` token remains.

## 2. `[F]` Fix the status palette contrast — P0

`--danger #b3574f` was 3.58:1 on `--surface-2` and was used as 10px chip text,
below 4.5:1 for small text.

**Done when:** status tokens are the §3.4 values (`#e2705f` for exception);
every chip, dot and command label is ≥4.5:1; a test or script asserts the
ratios.
**Closes:** FR-SH-07, NFR-ACC-01.

**Status:** Closed — 2026-12-05 — `--status-*` tokens in `styles.css:28-34`
(exception `#e2705f` = 5.48:1 on `--surface-2`); chips and dots read the tokens.
Caveat: no automated contrast assertion exists yet — that part moved to gap 32.

## 3. `[F]` One focus treatment, never a status colour — P0

`.retry:focus-visible` used `--positive` while everything else used `--info`,
so a green focus ring read as "success".

**Done when:** every `:focus-visible` uses `--border-focus` `#6cb6e8` at 2px
with 2px offset; no focus rule references a status token.
**Closes:** NFR-ACC-01.

**Status:** Closed — 2026-12-05 — every focus rule uses `--focus-ring`
(`styles.css:196,353,384,578,818,883,956,961,1104,1149,1182,1214,1489-1491`).

## 4. `[F]` Merge duplicated tokens and remove hard-coded colours — P1

Hard-coded values bypassed the palette (`#e0b070`, `#e08a82`, `#6bb0e0`,
`#8fa3b8`, `#c9d4e0`, near-duplicate dark hexes).

**Done when:** no colour literal exists outside the `:root` token block except
`transparent`, `currentColor` and the retired gradient stops.
**Closes:** proposal (design-system integrity).

**Status:** Closed — 2026-12-05 — no `#hex` or `rgb()`/`rgba()` after line 94 of
`styles.css`; `MapView.jsx` no longer declares a colour. Re-verify with:
`Select-String -Path frontend/src/styles.css | …` after slicing from line 95.

## 5. `[F]` Replace magic-height layout with grid/flex — P1

`.list`, `.detail` and `.map` used `calc(100vh - 300px)`.

**Done when:** `.workspace` uses `min-height: 0; flex: 1` and the map fills its
grid cell; resizing never clips the map.
**Closes:** FR-MAP-01.

**Status:** Closed — 2026-12-05 — `.workspace` is `flex: 1; min-height: 0`
(`styles.css:239-245`); `.workspace__map` fills its cell (`:247-251`); no
`calc(100vh - …)` remains outside the intended `min-height: 100vh` rules.

## 6. `[F]` Remove the login gradient and marketing copy — P1

A radial gradient glow sat behind the login card and two marketing-style hint
paragraphs repeated each other.

**Done when:** sign-in is flat `--surface-1`; one sentence explains the
workspace, one states the membership requirement.
**Closes:** anti-slop rules 1, 7, 8.

**Status:** Closed — 2026-12-05 — `.login` is `background: var(--surface-1)`
with no gradient (`styles.css:1280-1286`); one hint paragraph
(`LoginScreen.jsx:14-17`).

## 7. `[F]` Cap elevation to map overlays and the modal — P1

Legend, map panel and tooltip carried 16–24px blurred shadows; the scale allowed
two steps.

**Done when:** overlays use `--elevation-2`; sticky top bar and session bar use
`--elevation-1`; in-flow surfaces are `--elevation-0`.
**Closes:** anti-slop rule 9.

**Status:** Closed — 2026-12-05 — legend `.map__legend` `--elevation-2`
(`styles.css:565`), tooltip `:648`, map panel `:785`; top bar `:125` and
session bar `:1311` `--elevation-1`; list/detail `:262`, create `:1162`,
filters `:1267`, analytics `:1415` `--elevation-0`. The login card is a modal
and correctly uses `--elevation-2` (`:1361`). The written rule was amended in
§5 to allow elevation-1 on the sticky chrome rather than change the code.

## 8. `[F]` Legend covers status, freshness and mode separately and is keyboard-reachable — P0

The legend merged status and mode, omitted freshness, and
`pointer-events: none` made it unreachable.

**Done when:** three labelled groups (Status glyph+colour+label, Freshness
ring+text, Mode dash+text); focusable, collapsible, state announced.
**Closes:** FR-MAP-06, NFR-ACC-01.

**Status:** Closed — 2026-12-05 — `<details className="map__legend">` with a
focusable `<summary>` (`MapView.jsx:365-393`) fed by `LEGEND_GROUPS`
(`markers.js:56-73`), plus a Context group for hubs and clusters.
`pointer-events: none` now only applies to map-picking (`styles.css:1698`).

## 9. `[F]` Give markers a non-colour freshness and mode encoding — P1

Freshness and mode were text only, so two stale and fresh shipments looked
identical on the map.

**Done when:** markers show a freshness ring and a dashed simulation ring; the
encoding is unit-tested; greyscale still distinguishes the states.
**Closes:** FR-SH-07, FR-MAP-06.

**Status:** Closed — 2026-12-05 — `ship--freshness-aging/stale` and
`ship--simulated` (`styles.css:692-710`), applied from
`freshnessState()`/`mode` (`MapView.jsx:511-515`); list glyphs at
`styles.css:415-455`; covered by `test/map/markers.test.js`.

## 10. `[F]` Dark-basemap treatment for the tile layer — P1

OpenFreeMap `liberty` is a light basemap and competed with status hues.

**Done when:** a documented saturation/brightness filter on the vector canvas,
legible labels, same treatment on the raster fallback.
**Closes:** FR-MAP-01, FR-MAP-06.

**Status:** Closed — 2026-12-05 — `filter: saturate(0.65) brightness(0.8)
contrast(0.95)` on `.map__basemap` (`styles.css:548`), which wraps both the
vector and raster layers.

## 11. `[F]` Type scale and minimum sizes — P1

The app used 9.5–10.5px for metadata, and tabular numerals only in analytics.

**Done when:** the §4 scale is the only `font-size` source; no operative text
below 11px; numeric fields are tabular.
**Closes:** NFR-ACC-01.

**Status:** Closed — 2026-12-05 — the only literal `font-size` outside `:root`
is the 14px root; every `--font-micro` use is uppercase; 15 rules use
`tabular-nums`.

## 12. `[F]` Shipment list needs a header row and sort — P1

The list was an unlabelled `ul` of buttons with no column meaning or sort.

**Done when:** a table/grid with reference, status, freshness, carrier and
updated columns; sortable; selected row exposes `aria-selected`.
**Closes:** FR-MAP-02, NFR-ACC-01.

**Status:** Closed — 2026-12-05 — real `<table>` with sticky header
(`styles.css:292-304`), caption and sortable columns
(`ShipmentList.jsx:26-56`; `sort.js`); selected row carries `aria-selected` and
a left accent bar (`styles.css:318-323`). The ARIA implementation defect this
introduced is gap 27.

## 13. `[F]` Create shipment must default to live, not simulation — P0

`EMPTY_FORM.mode` was `'simulation'` and Simulation was listed first, so every
new shipment was born simulated.

**Done when:** the form defaults to `live`, Live is the first option.
**Closes:** PROJECT.md §7 (simulation excluded from live operations by
default), AGENT_RULES §5. Default-to-live at creation is a proposal.

**Status:** Closed — 2026-12-05 — `App.jsx:61` sets
`EMPTY_FORM = { reference: '', mode: 'live', expectedDeliveryAt: '' }`; the
option order comes from `modeOptions()`, which lists `live` first
(`session/allowedModes.js:21-29`).

## 14. `[F]` Hide simulation entry points when the server disallows it — P0

The UI must not offer a mode the server will reject.

**Done when:** the create form and mode filter read allowed modes from the
session, hide simulation when off, and show a hint; a test covers both branches.
**Closes:** FR-SIM-06, AGENT_RULES §5.

**Status:** Closed — 2026-12-05 — `allowedModes.js` reads `session.allowedModes`
and clamps selections; `FilterBar.jsx:3,19,96` and `ShipmentCreate.jsx:2,16,25`
use it and show `SIMULATION_DISABLED_HINT`; covered by
`test/session/allowedModes.test.js` and `test/components/allowedModes.test.jsx`.

## 15. `[F+B]` Organization switcher — P1

The session bar showed the active organization as text, so a user in two
organizations could not leave the first.

**Done when:** a control lists memberships, switching calls the endpoint with
CSRF, then resets filters, selection, extent and analytics; the switch is
audited.
**Closes:** FR-ID-02, ADR 0009.

**Status:** Closed — 2026-12-05 — `SessionBar.jsx:20-35` renders a select when
`canSwitchOrganization`; `App.jsx:469-511` resets state and refetches;
`backend/src/auth/routes.js:88-91` writes the audit entry. Covered by
`test/components/organizationSwitch.test.jsx` and
`backend/test/auth/orgSwitchAudit.test.js`.

## 16. `[F+B]` Hubs layer — P1

The map received `hubs={[]}` because no hub route was mounted.

**Done when:** hub squares render from the API, are toggleable, appear in the
legend as context, and the route is documented.
**Closes:** FR-MAP-03, PROJECT.md §5.3.

**Status:** Closed — 2026-12-05 — `GET/POST /api/v1/hubs` mounted
(`backend/src/http/app.js:35`); `App.jsx:135-151` loads them; `MapView.jsx`
renders and toggles them (`:240-245,345-365,378-388`) with a "Hubs n/a"
degraded state; documented in `API_REALTIME.md:94-115`. Covered by
`test/components/hubs.test.jsx` and `hubLayer.test.jsx`.

## 17. `[F]` Map and list selection synchronisation under filtering — P0

`selection.js` existed but `App.jsx` duplicated the logic inline.

**Done when:** both call `reconcileSelection` and `buildMapList`; the three
cases are tested.
**Closes:** FR-MAP-02, PROJECT.md §7.

**Status:** Closed — 2026-12-05 — `App.jsx:226,714` call
`reconcileSelection` and `buildMapList`; covered by
`test/components/selection.test.jsx` and `test/map/selection.test.js`.

## 18. `[F]` Honest fetch state, no fake live indicator — P1

Phase 1 has no WebSocket and nothing surfaced the fetch age.

**Done when:** the workspace shows "Fetched N min ago — updates are not pushed";
no pulsing indicator.
**Closes:** FR-RT-06 (deferred content, honest placeholder), anti-slop rule 16.

**Status:** Closed — 2026-12-05 — `describeDataFetch` rendered in the footer
(`App.jsx:711,848`); text ends "Updates are not pushed"
(`health/dataState.js:16,21`); no pulse animation exists.

## 19. `[F]` Chart state completeness — P1

The panel had loading text, an error line and an empty sentence, but no
skeleton, no stale frame and no last-known retention.

**Done when:** skeleton at final height; stale dims the frame and keeps numbers;
error keeps last good values labelled "last known" plus retry; tested.
**Closes:** FR-AN-08, TESTING.md §2.13.

**Status:** Closed — 2026-12-05 — skeleton (`AnalyticsPanel.jsx:107-113`),
stale note (`:99-103`), last-known on error (`:92-97`), retry control (`:81-88`).
Caveat: no component test asserts these four states yet — gap 33.
## 20. `[F]` Charts must not displace the map — P1

The analytics block could push the map out of the first screen at short
viewport heights.

**Done when:** collapsible, bounded by a max height, height returns to the map.
**Closes:** PROJECT.md §4, FR-MAP-01.

**Status:** Closed — 2026-12-05 — Hide/Show control with `aria-expanded`
(`AnalyticsPanel.jsx:58-66,105`) and `max-height: 260px` on the body
(`styles.css:1432-1435`).

## 21. `[F]` One feedback pattern — P2

Errors appeared as `.form-error` in seven places with different placement.

**Done when:** field errors inline; action errors in one `role="alert"` banner;
success is a status line, not a focus-stealing toast.
**Closes:** NFR-ACC-01.

**Status:** Closed — 2026-12-05 — one `.feedback` pattern with
`--error/--warning/--notice/--inline` modifiers (`styles.css:201-233`); every
former `form-error` usage was migrated (grep for `form-error` returns 0).

## 22. `[F]` Empty-state copy standard — P2

Empty states mixed sentences and fragments.

**Done when:** every empty state reads "condition. next action." and
distinguishes "none exist" from "none match the filters".
**Closes:** anti-slop rules 7, 12.

**Status:** Closed — 2026-12-05 — `App.jsx:706-709` already distinguishes the
two cases; audit, timeline, list, detail and analytics each have a specific
sentence; no "Welcome" or emoji.

## 23. `[F]` Reduce motion and keyboard map operations — P1

Leaflet pans/fits always animated and markers were keyboard-disabled.

**Done when:** reduced-motion users get instant pans; the list is a complete
keyboard path; the map has an accessible name and a text description.
**Closes:** NFR-ACC-01, FR-MAP-08.

**Status:** Closed (motion half only) — 2026-12-05 — `reducedMotionRef` gates
every `animate:` option (`MapView.jsx:57-68,105,121,308`) and
`styles.css:1801` disables transitions; the map is described by
`#map-view-summary`. Markers still set `keyboard: false` by design because the
list is the keyboard path; a fully keyboard-operable map canvas remains a
Phase 2 concern.

## 24. `[F]` Timeline shows source, received time and freshness — P0

The timeline rendered occurrence time and actor only.

**Done when:** each entry shows source, occurred and received time (flagged
when they diverge by more than a minute) and a location label; missing values
read "not recorded".
**Closes:** FR-SH-06.

**Status:** Closed — 2026-12-05 — `Timeline.jsx:25-36` renders source, actor,
received time (only when lag exceeds one minute) and a location label;
`receivedLabel` returns "Received time not recorded" when absent
(`timeline.js:43-53`). Covered by `test/map/timeline.test.js`.

## 25. `[B]` Analytics must keep mode, range, zone and pipeline in every response — verified, keep — P1

Already implemented and tested; listed so a refactor cannot quietly drop the
metadata the design system depends on.

**Done when:** contract tests still assert `pipeline`, `mode`,
`window.timeZone`, `window.from/to` and `generatedAt`.
**Closes:** FR-AN-06, FR-AN-08.

**Status:** Open (guard, not a defect) — 2026-12-05 — assertions still present
(`backend/test/analytics/analytics-api.test.js:145-185`). Keep this gap open as
a standing contract check.

## 26. `[F]` Exception surface — P2 (proposal, Phase 1.5)

`PROJECT.md` §5.10 lists operational exceptions; the map styles an `exception`
status but there is no panel, acknowledgement or resolution flow.

**Done when:** a selected exception shows its evidence, and
acknowledge/resolve are permission-gated and audited. Do not invent the
workflow before the backend exposes the commands.
**Closes:** PROJECT.md §5.10 (deferred detail).

**Status:** Open — 2026-12-05 — no `ExceptionPanel` or acknowledge/resolve
component exists (grep of `frontend/src` finds only the status string).

## 27. `[F]` `aria-sort` duplicated on the header cell **and** the button — P0

`ShipmentList.jsx:34-42` and `:46-54` set `aria-sort` on both the `<th>` and the
`<button>` inside it.

ARIA 1.2 defines `aria-sort` as a property "Used in Roles: `columnheader`,
`rowheader`" (https://www.w3.org/TR/wai-aria-1.2/#aria-sort). A `button` is
neither, so the instance on the button is invalid and creates a second, wrong
sort announcement for the same column. The APG Sortable Table example puts
`aria-sort` on the `<th>` only and wraps the label in a `<button>`
(https://www.w3.org/WAI/ARIA/apg/patterns/table/examples/sortable-table/).

**Done when:** `aria-sort` appears only on the `<th>`; the button carries no
`aria-sort` and its glyph is `aria-hidden`; AT announces the sort once.
**Closes:** NFR-ACC-01, FR-MAP-02.

**Status:** Open — 2026-12-05 — `ShipmentList.jsx:39` and `:51` pass
`aria-sort={ariaSortFor(...)}` to the `<button>`.

## 28. `[F]` Sortable header affordance: button inside an unfocusable header — P1

The `<th>` is not focusable and contains a `<button>`; this is the **correct**
pattern (the table is a static table, not a grid, so each control is its own tab
stop — APG Table Pattern and Sortable Table Example). What is missing is the
announcement of the header's role in the sorting: the button's accessible name
is just "Status"/"Updated", and screen-reader users are not told that the column
is sortable or which column is sorted before they reach it.

Correct pattern: keep the native `<th scope="col" aria-sort="…">`, put the
`<button>` inside it, add an off-screen description (the APG example appends it
to the caption) such as "Sort by status", and mark the ▲/▼ pseudo-element
decoration `aria-hidden` or use a real span with `aria-hidden="true"` so the
arrow is not read as a name fragment.

**Done when:** the caption or a visually-hidden element explains that Status
and Updated are sortable; each button's name includes "Sort by <column>"; the
arrow characters are hidden from AT; `aria-sort` remains only on the `<th>`.
**Closes:** NFR-ACC-01.

**Status:** Open — 2026-12-05 — `ShipmentList.jsx:35-42` button name is the
plain column label; the ▲/▼ glyphs are CSS `::after` content
(`styles.css:358-364`) with no accessibility treatment.

## 29. `[F]` Residual off-scale spacing (`10px`) — P2

The spacing scale retires 10px, but six declarations still use it.

**Done when:** `padding`/`margin`/`gap` use only 2/4/6/8/12/16/20/24/32/40/48.
**Closes:** proposal (design-system integrity).

**Status:** Open — 2026-12-05 — `styles.css:180,977,1172,1309,1398,1545` use
`… 10px`; replace with 8 or 12 per context.

## 30. `[F]` No persistent simulation mode banner — P1

§3.6 requires a persistent mode banner when the operator is viewing simulated
data; the tooltip, marker dash and list chip carry it, but there is no
page-level marker.

**Done when:** selecting the simulation mode (or "all modes") shows a static,
non-pulsing banner in the top bar naming the mode, and it disappears on live.
**Closes:** FR-SIM-04, MAP_UX §7.

**Status:** Open — 2026-12-05 — no banner component exists (grep for
`banner`, `simulation-mode` in `frontend/src` returns only `.feedback`
usages).

## 31. `[F]` Throughput chart has no text alternative — P1

The status chart ships a visually-hidden data table
(`AnalyticsPanel.jsx:167-185`); the "shipments created per day" chart has only
`title`/`aria-label` on each bar, which does not give a screen-reader user the
series.

**Done when:** a visually-hidden table (or equivalent list) exposes each day and
count, matching the visible series.
**Closes:** NFR-ACC-01, FR-AN-08.

**Status:** Open — 2026-12-05 — `AnalyticsPanel.jsx:188-215` has no table.

## 32. `[F]` No automated contrast assertion — P2

The palette is correct by measurement, but nothing fails a build if a token is
changed to a value below 4.5:1.

**Done when:** a small unit test computes WCAG contrast for each `--status-*`,
`--text-*` and `--border-strong` pair and fails below the documented threshold.
**Closes:** NFR-ACC-01.

**Status:** Open — 2026-12-05 — no test references tokens or contrast
(`frontend/test` grep returns none).

## 33. `[F]` Chart states are implemented but untested — P2

Skeleton, stale and last-known behaviours exist; no component test asserts
them, so a refactor can regress them silently.

**Done when:** a component test renders loading, stale and error-with-data and
asserts the documented text/classes.
**Closes:** TESTING.md §2.13, FR-AN-08.

**Status:** Open — 2026-12-05 — `frontend/test/components` covers selectors,
selection, hubs, org switch and allowed modes only.

## 34. `[F]` Filter bar lacks freshness/exception/time-of-event filters — P1

`FR-MAP-05` lists status, carrier, time range, exception and data mode. Status,
carrier, mode and updated-window exist; exception and location freshness do not.

**Done when:** exception and freshness filters exist and map to documented API
parameters (backend change needed for freshness).
**Closes:** FR-MAP-05.

**Status:** Open — 2026-12-05 — `FilterBar.jsx` has status, carrier, mode,
updated window and reference search only.

## 35. `[F+B]` `GET /map/hubs` documented but not mounted — P2

`API_REALTIME.md:115` lists `GET /map/hubs`; the map router exposes only
`/shipments`, and the UI reads hubs from `/api/v1/hubs`.

**Done when:** either the route exists or the doc stops listing it; the UI and
doc agree.
**Closes:** documentation accuracy (no requirement).

**Status:** Open — 2026-12-05 — `backend/src/http/routes/map.js` has one route;
`API_REALTIME.md:115` still lists the hubs route.

---

## Summary

Counts as of 2026-12-05. "Open" includes the two standing checks (25) and the
proposal (26).

| Tag | Total | Closed | Open |
|---|---|---|---|
| `[F]` | 31 | 22 | 9 |
| `[B]` | 1 | 0 | 1 |
| `[F+B]` | 3 | 2 | 1 |
| **Total** | **35** | **24** | **11** |

P0 gaps: 1, 2, 3, 8, 13, 14, 17, 24, 27. All P0 gaps are closed except **27**
(`aria-sort` duplicated on the button), which is a small fix and the first item
the frontend should take.

Open `[F]`: 26 (exception surface, Phase 1.5), 27 (`aria-sort`), 28 (sort
announcement), 29 (off-scale spacing), 30 (mode banner), 31 (throughput text
alternative), 32 (contrast test), 33 (chart-state test), 34 (exception/freshness
filters). Open `[B]`: 25 (standing contract check). Open `[F+B]`: 35 (map/hubs
doc drift).
