# Design Gap Register

Work queue produced by the Design stream from
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md). Each gap has an owner tag, acceptance
criteria a reviewer can check, and the requirement it closes. Requirement IDs
come from [`REQUIREMENTS.md`](REQUIREMENTS.md); "proposal" marks a gap that is
not required by the current phase but is needed for the visual system to hold
together.

Owner tags:
- `[F]` frontend stream (`frontend/**`, `MAP_UX.md`)
- `[B]` backend stream (`backend/**`, contracts)
- `[F+B]` needs a contract change plus UI

Priorities: **P0** blocks the Phase 1 / M8 exit or contradicts a stated rule;
**P1** needed for the visual system to be coherent; **P2** polish.

---

## 1. `[F]` Restore contrast on control boundaries — P0

Current `--line #2b333d` is the only border on inputs, selects and buttons and
measures 1.34:1 against `--surface-2`, so a control's boundary fails WCAG 2.2
SC 1.4.11 (3:1). Affects `styles.css:98-103,188-190,795-807,996-1000`.

**Done when:** inputs, selects and secondary buttons use `--border-strong`
`#5b6977` (3.04:1 on `--surface-2`); separators keep `--border-subtle`;
screenshot contrast check passes.
**Closes:** NFR-ACC-01, FR-MAP-08.

## 2. `[F]` Fix the status palette contrast — P0

`--danger #b3574f` is 3.58:1 on `--surface-2` and is used as 10px chip text
(`styles.css:229-258`), below 4.5:1 for small text. `--danger` also appears as
background for status commands.

**Done when:** status tokens are the §3.4 values (`#e2705f` for exception);
every chip, dot and command label is ≥4.5:1; a test or script asserts the
ratios.
**Closes:** FR-SH-07, NFR-ACC-01.

## 3. `[F]` One focus treatment, never a status colour — P0

`.retry:focus-visible` uses `--positive` (`styles.css:115`) while everything
else uses `--info`. Green focus reads as "success".

**Done when:** every `:focus-visible` uses `--border-focus` `#6cb6e8` at 2px
with 2px offset; no focus rule references a status token.
**Closes:** NFR-ACC-01.

## 4. `[F]` Merge duplicated tokens and remove hard-coded colours — P1

Hard-coded values bypass the palette: `#e0b070` (`styles.css:130,657`),
`#e08a82` (`:817`), `#6bb0e0` (`:1345`), `#8fa3b8` (`:493`),
`#c9d4e0` (`MapView.jsx:30`), and near-duplicate dark hexes in the map overlay
rules.

**Done when:** no colour literal exists outside the `:root` token block except
`transparent`, `currentColor` and the two gradient stops retired by gap 6.
**Closes:** proposal (design-system integrity).

## 5. `[F]` Replace magic-height layout with grid/flex — P1

`.list`, `.detail` and `.map` use `calc(100vh - 300px)`
(`styles.css:154,267`), which breaks when any chrome above changes height and
is the single clearest sign of trial-and-error layout.

**Done when:** `.workspace` uses `min-height: 0; flex: 1` and the map fills its
grid cell with `height: 100%`; resizing the window from 1280×720 to 2560×1440
never clips the map or shows a scrollbar on the workspace row.
**Closes:** FR-MAP-01.

## 6. `[F]` Remove the login gradient and marketing copy — P1

`styles.css:1089` paints a radial gradient glow; `LoginScreen.jsx:14-16,61-63`
carries two marketing-style hint paragraphs, one of which repeats itself.

**Done when:** sign-in is flat `--surface-1` (a ≤2% radial wash is the only
permitted exception), one sentence explains what the workspace is, one states
that access needs an organization membership. No gradient text, no second
marketing paragraph.
**Closes:** anti-slop rules 1, 7, 8.

## 7. `[F]` Cap elevation to map overlays and the modal — P1

Legend, map panel and tooltip carry 16–24px blurred shadows
(`styles.css:293,383,507`); in-flow panels correctly have none, but the map
overlays are two steps heavier than the scale allows.

**Done when:** overlays use `--elevation-2`; sticky top bar and session bar use
`--elevation-1`; list, detail, filters, analytics and charts are
`--elevation-0`. No `box-shadow` on an in-flow surface.
**Closes:** anti-slop rule 9.

## 8. `[F]` Legend covers status, freshness and mode separately and is
keyboard-reachable — P0

`MapView.jsx:311-329` merges status and mode into one list, omits freshness
entirely, and `.map__legend { pointer-events: none }` (`styles.css:292`) makes
it unreachable by keyboard. `FR-MAP-06` requires a legend explaining status,
freshness and location-source semantics.

**Done when:** the legend renders three labelled groups — Status (glyph +
colour + label), Freshness (ring style + text), Mode (dash + text); it is
focusable, collapsible, and its expanded state is announced; `pointer-events`
is restored on interactive children.
**Closes:** FR-MAP-06, NFR-ACC-01.

## 9. `[F]` Give markers a non-colour freshness and mode encoding — P1

`markers.js:21-28` encodes status as a glyph but freshness and mode are text
only, so two stale and fresh shipments look identical on the map.

**Done when:** markers show the §3.5 freshness ring and the §3.6 dashed
simulation ring; the encoding functions are unit-tested; greyscale screenshot
still distinguishes fresh/aging/stale and live/simulation.
**Closes:** FR-SH-07, FR-MAP-06.

## 10. `[F]` Dark-basemap treatment for the tile layer — P1

OpenFreeMap `liberty` is a light basemap (`tileProvider.js:4-10`); it competes
with status hues and makes the dark chrome look unfinished.

**Done when:** the vector canvas gets the documented saturation/brightness
filter (or a dark style if one is adopted), the label text is legible, and the
raster fallback is filtered the same way. No marker colour changes.
**Closes:** FR-MAP-01, FR-MAP-06.

## 11. `[F]` Type scale and minimum sizes — P1

The app uses 9.5–10.5px for metadata and legend titles
(`styles.css:298,565,677`), below the 11px operative minimum, and tabular
numerals appear only in the analytics tile.

**Done when:** the §4 scale is the only source of `font-size`; no operative
text below 11px; every count, timestamp, coordinate and percentage uses
`tabular-nums`.
**Closes:** NFR-ACC-01.

## 12. `[F]` Shipment list needs a header row and sort — P1

`ShipmentList.jsx` is an unlabelled `ul` of buttons: no column meaning and no
sort, so scanning a long list is guesswork. The count is only reachable as part
of the heading text ("Shipments 2").

**Done when:** the list is a real table or an ARIA grid with reference, status,
freshness, carrier and updated columns; sortable by updated time and status;
the selected row exposes `aria-selected` and keeps the left accent bar.
**Closes:** FR-MAP-02, NFR-ACC-01.

## 13. `[F]` Create shipment must default to live, not simulation — P0

`App.jsx:50` sets `EMPTY_FORM.mode = 'simulation'` and `ShipmentCreate.jsx:74`
puts Simulation first, so every new shipment is born simulated. This directly
contradicts `AGENT_RULES.md` §5 (live is the default; simulation is opt-in).

**Done when:** the form defaults to `live`, Live is the first option, and a
new shipment created without touching the mode field is `live`.
**Closes:** PROJECT.md §7 (simulation excluded from live operations by
default), AGENT_RULES §5. Default-to-live at creation is a proposal, not a
separate requirement.

## 14. `[F]` Hide simulation entry points when the server disallows it — P0

Backend A1.3 adds a server-side mode policy that can disable simulation in
production. The UI must not offer what the server will reject.

**Done when:** the create form and mode filter read the allowed modes from the
session/config response and hide or disable the simulation option when it is
off, with an explanatory hint; a test covers both branches.
**Closes:** FR-SIM-06, AGENT_RULES §5.

## 15. `[F+B]` Organization switcher — P1

`SessionBar.jsx` shows the active organization as text. `ADR 0009` makes
switching an explicit session action (`POST /auth/session/active-organization`)
and the endpoint exists, but there is no control; a user in two organizations
cannot leave the first.

**Done when:** a control lists the user's memberships from `/auth/session`,
switching calls the endpoint with the CSRF header, then resets filters,
selection, map extent and analytics before refetching. Audit the switch
(backend A2.9).
**Closes:** FR-ID-02, ADR 0009.

## 16. `[F+B]` Hubs layer — P1

`MapView.jsx` receives `hubs={[]}`; `App.jsx:652` hard-codes an empty array
because no hub route is mounted. Backend A3.12 adds `GET/POST /hubs`.

**Done when:** hub squares render from the API, are toggleable, appear in the
legend as context (not status), and `GET /map/hubs` or `GET /hubs` is
documented in `API_REALTIME.md`.
**Closes:** FR-MAP-03, PROJECT.md §5.3.

## 17. `[F]` Map and list selection synchronisation under filtering — P0

`selection.js` exists but is not wired into `App.jsx`, which duplicates the
logic inline (`App.jsx:172-174,585-586`).

**Done when:** both call `reconcileSelection` and `buildMapList`; selecting in
the list pans the map, selecting on the map highlights the list row, and a
filter that removes the selected shipment clears the selection exactly once.
Component tests cover the three cases.
**Closes:** FR-MAP-02, PROJECT.md §7.

## 18. `[F]` Honest fetch state, no fake live indicator — P1

Phase 1 has no WebSocket. `health/dataState.js` correctly avoids claiming
pushes, but nothing in the UI surfaces it, so an operator may assume the list
is live.

**Done when:** the workspace shows "Fetched N min ago — updates are not
pushed" using `describeDataFetch`, refreshed on each fetch; no pulsing
indicator exists anywhere.
**Closes:** FR-RT-06 (deferred content, honest placeholder), anti-slop rule 16.

## 19. `[F]` Chart state completeness — P1

`AnalyticsPanel.jsx` has loading text, an error line and an empty sentence,
but no skeleton, no stale frame treatment and no "last known" retention on
error.

**Done when:** loading shows skeleton bars at the final height; stale (already
detected by `isStale`) dims the frame and keeps the numbers; error keeps the
last good values labelled "last known" plus a retry; every state is reachable
in a test.
**Closes:** FR-AN-08, TESTING.md §2.13.

## 20. `[F]` Charts must not displace the map — P1

The analytics region is a fixed block below the workspace; at short viewport
heights it can push the map out of the first screen, violating the design
system's hard rule.

**Done when:** the analytics region is collapsible, bounded by a max height,
and collapsing it gives the height back to the map; at 1280×720 the map is the
largest element and fully visible without scrolling.
**Closes:** PROJECT.md §4, FR-MAP-01.

## 21. `[F]` One feedback pattern — P2

Errors appear as `.form-error` in seven places (`ShipmentCreate`,
`ShipmentDetail`, `LoginScreen`, `SessionBar`, `Timeline`, `AuditTrail`,
`AnalyticsPanel`) with different placement and no consistent live region.

**Done when:** field errors are inline next to the field; action errors are a
single inline banner with `role="alert"`; success is a short status line, not
a toast that steals focus; no error is shown twice.
**Closes:** NFR-ACC-01.

## 22. `[F]` Empty-state copy standard — P2

Empty states are reasonable but inconsistent: some are sentences, some are
fragments, and `App.jsx:579-582` combines a filter message with a
create-first-shipment message.

**Done when:** every empty state follows "condition. next action." in the
operator's vocabulary, states the difference between "none exist" and "none
match the filters", and never uses "Welcome" or an emoji.
**Closes:** anti-slop rules 7, 12.

## 23. `[F]` Reduce motion and keyboard map operations — P1

Leaflet pans/fits call `animate: true` in three places (`MapView.jsx:85,282,
421`) with no `prefers-reduced-motion` branch; markers are keyboard-disabled
(`keyboard: false`) and only reachable via the list.

**Done when:** reduced-motion users get instant pans; the list is a complete
keyboard path to every shipment; the map container has an accessible name and
a text description of the current view.
**Closes:** NFR-ACC-01, FR-MAP-08.

## 24. `[F]` Timeline shows source, received time and freshness — P0

`Timeline.jsx` renders occurrence time and actor only. `FR-SH-06` requires
occurrence time, received time, source and location when available; backend
A1.6 is adding those fields to the event resource.

**Done when:** each entry shows source type, occurred time and received time
(marked when they differ by more than a minute), and a location label when
present; missing values render as "not recorded", not blank.
**Closes:** FR-SH-06.

## 25. `[B]` Analytics must keep mode, range, zone and pipeline in every
response — verified, keep — P1

Already implemented (`store/analytics.js`, `pipelines.js`) and tested. Listed
here so a later refactor does not quietly drop the metadata the design system
depends on.

**Done when:** the existing contract tests still assert `pipeline`, `mode`,
`window.timeZone`, `window.from/to` and `generatedAt` on both endpoints.
**Closes:** FR-AN-06, FR-AN-08.

## 26. `[F]` Exception surface — P2 (proposal, Phase 1.5)

`PROJECT.md` §5.10 lists operational exceptions; the map styles an
`exception` status but there is no panel, no acknowledgement and no
resolution flow.

**Done when:** a selected exception shows its evidence (last events, freshness,
affected geography), acknowledgement/resolution are permission-gated
(`exception.acknowledge` / `exception.resolve`) and audited. Scope this only
once the backend exposes the commands; do not invent the workflow in the UI.
**Closes:** PROJECT.md §5.10 (deferred detail).

---

## Summary

| Tag | Count |
|---|---|
| `[F]` | 23 |
| `[B]` | 1 |
| `[F+B]` | 2 |
| **Total** | **26** |

P0: 1, 2, 3, 8, 13, 14, 17, 24. P0 gaps map to the Phase 1 exit criteria or to
an explicit `AGENT_RULES.md` rule and should be scheduled first. P1 gaps make
the visual system coherent; P2 gaps are polish that can wait for Phase 1.5.
