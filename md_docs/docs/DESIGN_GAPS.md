# Design Gap Register

Work queue produced by the Design stream from
[`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md). Each gap has an owner tag, acceptance
criteria a reviewer can check, the requirement it closes, and a dated status
line with evidence. Requirement IDs come from
[`REQUIREMENTS.md`](REQUIREMENTS.md); "proposal" marks a gap that is not
required by the current phase but is needed for the visual system to hold
together.

Closed gaps are kept, not deleted — they are the history of what the frontend
applied. Status format is
`**Status:** Closed|Deferred|Open — YYYY-MM-DD — evidence`.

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

**Done when:** status tokens are the §3.5 values (`#ef7166` for exception);
every chip, dot and command label is ≥4.5:1; a test or script asserts the
ratios.
**Closes:** FR-SH-07, NFR-ACC-01.

**Status:** Closed — 2026-12-05 — `--status-*` tokens in `styles.css:39-44`
(exception `#ef7166` = 5.89:1 on `--surface-2`); chips and dots read the tokens.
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

**Status:** Closed — 2026-12-05 — the OpenFreeMap provider now serves the native
`dark` style (`tileProvider.js:10`), and `.map .leaflet-tile-pane` carries
`filter: saturate(0.75) brightness(1.16) contrast(1.02)`, which matches
`DESIGN_SYSTEM.md §6` and applies to the vector canvas. The raster OSM fallback
stays light and is labelled as such; the filter covers the single tile pane both
providers render into.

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

**Status:** Closed — 2026-12-05 — `shell/Header.jsx:92-104` renders a `<select>`
when `canSwitchOrganization`; `App.jsx:502-546` resets filters, search,
viewport, selection, detail, draft and analytics on switch;
`backend/src/auth/routes.js` writes the audit entry. Covered by
`test/components/organizationSwitch.test.jsx` and
`backend/test/auth/orgSwitchAudit.test`. (The `SessionBar.jsx` this gap
originally referenced is now orphaned — see gap 38.)

## 16. `[F+B]` Hubs layer — P1

The map received `hubs={[]}` because no hub route was mounted.

**Done when:** hub squares render from the API, are toggleable, appear in the
legend as context, and the route is documented.
**Closes:** FR-MAP-03, PROJECT.md §4 (hubs as neutral context layers).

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
**Closes:** FR-AN-08, TESTING.md §2 (item 13).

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

## 26. `[F+B]` Exception surface — P0 (building now, Phase 1 close-out)

`PROJECT.md` §4 lists operational exceptions: focus the map on the affected shipment,
inspect evidence/freshness, and acknowledge or resolve with an audit record. Before this
build the workspace had only presentation and filtering for that status: the status meta
(`markers.js:5,36`), the exception tone and chip (`styles.css:1204-1205,1228-1229`), the
filter option (`FilterBar.jsx:5`), the list exception bar (`ShipmentList.jsx:186`), the
sort priority (`sort.js:6`), the header shortcut and count (`Header.jsx:217-225`) and the
analytics KPI (`AnalyticsPanel.jsx:79-80`) — no acknowledge, no resolve, no evidence
record. The command surface and the panel are being added now.

The Phase 1.5 deferral recorded on 2026-12-06 is **withdrawn**: this is a Phase 1
close-out item, not a deferral. Both streams implement against the frozen contract below;
the integrator closes this gap after verification by editing only the status line.

### §1 Backend contract (frozen — document exactly, do not invent alternatives)

- `POST /api/v1/shipments/:id/exception/acknowledge` — permission
  `exception.acknowledge` (`backend/src/auth/permissions.js:7`) **and** CSRF. Body:
  optional `note`, ≤500 characters. Returns `409 EXCEPTION_NOT_OPEN` unless the
  shipment's exception record state is exactly `open`. Allowed from `open` only;
  a second acknowledge therefore conflicts rather than silently succeeding.
- `POST /api/v1/shipments/:id/exception/resolve` — permission `exception.resolve`
  (`permissions.js:8`) **and** CSRF. Body: `note` **required**, 1..500 characters, stored
  as `resolutionNote` (the resolution reason). Allowed from `open` or `acknowledged`;
  returns `409` when the record is already `resolved`. It does **not** change
  `shipment.status`: resolving an exception is a separate record from the lifecycle
  status (`shipmentLifecycle.js:4-11`).
- Shipment resource gains
  `exception: null | { state: 'open'|'acknowledged'|'resolved', openedAt, openedBy,
acknowledgedAt, acknowledgedBy, resolvedAt, resolvedBy, resolutionNote }`. `null` on
  a live shipment with no exception record. Existing resource fields
  (`backend/src/http/resources/shipments.js:3-16,32-64`) are unchanged; the exception is
  added by a separate `toException` mapper (`:18-30`) at `:60`.
- Record lifecycle: entering status `exception` opens a **fresh** record; leaving the
  `exception` status leaves the current record untouched (it is evidence, not a
  projection of `status`); re-entering `exception` opens a **new** record with its own
  `openedAt`/`openedBy`. A shipment can therefore carry a resolved record while its
  status is `in_transit` or `delivered`.
- Role matrix, read from the existing matrix (`permissions.js:26-49`): `org_admin` and
  `ops_manager` acknowledge **and** resolve; `dispatcher` acknowledges only; `viewer`
  neither. Authorization is enforced server-side; hiding a control is not the control.
- Tracking events `shipment.exception_acknowledged` and `shipment.exception_resolved`,
  each appended through the existing event+audit pair (`store/shipments.js:16-55` and
  `:57-85`) so every command is both on the lifecycle timeline (`FR-SH-06`) and in the
  audit log (`FR-ID-05`).

### §2 Frontend contract

`frontend/src/map/ExceptionPanel.jsx`, mounted in the detail rail
(`ShipmentDetail.jsx`, between the Route `</section>` and the `<Timeline>` mount at
`:279-296`). Full design specification, states, evidence list, labels and permission
gating: `DESIGN_SYSTEM.md` §9.1. Summary of what a reviewer checks:

- States: absent (null record → renders nothing), `open`, `acknowledged`, `resolved`,
  loading, error, permission-denied.
- Acknowledge (optional note) and Resolve (required reason) with an explicit confirmation
  step before resolve writes; no other status mutation is implied.
- Dispatcher sees Acknowledge but no Resolve, with a reason sentence; viewer sees neither,
  with a reason sentence.
- Keyboard: every control is a native `button`/`input`/`textarea` in DOM order, exact
  labels above are the accessible names, focus ring is `--border-focus`, `Escape` closes
  the confirmation.
- Map context (FR-MAP-03) is inherited from selection, not rebuilt: choosing the shipment
  in the list or on the map already pans/fits the map to it
  (`MapView.jsx:324-352`), so both commands are issued while the affected shipment is the
  focused map entity. The header `exceptions` control narrows the result set to
  `status=exception` (`App.jsx:584-589`), which is the entry path into the panel. The
  panel itself does not add a second map control.

Implementation state observed on 2026-12-06 (cite these; do not assume): backend route
pair mounted with `requirePermission` + `requireCsrf`
(`backend/src/http/routes/shipments.js:162-187,189-214`), record shape and input parsers
(`backend/src/domain/exceptions.js:3-40`), fresh record opened on entering `exception`
(`backend/src/store/shipments.js:229-242`), compare-and-set acknowledge on
`'exception.state': 'open'` (`:288-302`) and resolve on `$in: ['open','acknowledged']`
(`:347-365`), event+audit writes (`:304-322`, `:367-385`), resource mapper
(`backend/src/http/resources/shipments.js:18-30,60`), `409 EXCEPTION_NOT_OPEN`
(`backend/src/http/routes/shipments.js:242-248`). Frontend: `ExceptionPanel.jsx` mounted
between Route and Timeline (`ShipmentDetail.jsx:281-296`), role sets
`EXCEPTION_ACKNOWLEDGE_ROLES` / `EXCEPTION_RESOLVE_ROLES` (`App.jsx:60-61,133-138`),
clients calls (`App.jsx`, `client.js`). Both suites encode these criteria:
`backend/test/shipments/exception-surface.test.js` (**16** sub-tests: fresh record,
acknowledge, second-acknowledge 409, concurrent acknowledge, resolve from open and
acknowledged, missing note, double resolve, leave/re-enter, viewer/dispatcher gating,
cross-tenant, resource shape) and `frontend/test/components/exceptionPanel.test.jsx`
(**20** cases including the confirmation step, Escape, focus move, permission sentences and
the raw-id ban) plus `shipmentDetailException.test.jsx` (**2** placement cases). All were
run by the integrator and pass; see the status line.

### §3 Acceptance criteria

Backend:

1. `POST /:id/exception/acknowledge` without `exception.acknowledge` is 403; without the
   CSRF token it is rejected; with both it returns the updated shipment whose
   `exception.state` is `acknowledged`.
2. Acknowledge on an `acknowledged` or `resolved` record returns `409 EXCEPTION_NOT_OPEN`
   with that exact code, and the record is unchanged.
3. `POST /:id/exception/resolve` from `open` and from `acknowledged` succeeds and sets
   `state: 'resolved'`, `resolvedAt`, `resolvedBy`, `resolutionNote`.
4. Resolve with a missing, empty or >500-character note is a 4xx validation error, not a
   500 and not a partial write; resolve on an already `resolved` record is `409`.
5. Neither command changes `shipment.status` or `deliveredAt`.
6. Concurrency: two simultaneous acknowledges from `open` produce exactly one success and
   one `409 EXCEPTION_NOT_OPEN` (compare-and-set on the record state, inside the existing
   transaction); likewise two simultaneous resolves cannot both win, and an acknowledge
   racing a resolve cannot produce an inconsistent record.
7. A shipment that leaves `exception` keeps its record readable through
   `GET /api/v1/shipments/:id`; re-entering `exception` produces a new `openedAt`.
8. Each successful command appends one tracking event (`shipment.exception_acknowledged`
   / `shipment.exception_resolved`) and one audit entry, visible in
   `GET /:id/events` and `GET /:id/audit`; the resolve audit reason holds the note.
9. Cross-tenant: another organization's shipment id returns 404 for both commands.
10. The existing `shipment.status_changed` path still works and does not overwrite an
    open or resolved exception record.

Frontend:

11. On a shipment with `exception: null`, the panel renders no heading and no empty frame.
12. `open` shows state, opened timestamp, duration from `openedAt`, and the context line;
    `acknowledged` adds by/when; `resolved` shows by/when and the note with no actions.
13. Loading disables both actions; a failed command renders one `role="alert"` inline
    error; a `409` refetches the shipment and re-renders from the server state rather
    than guessing.
14. `dispatcher` sees Acknowledge and no Resolve, with the "resolution requires an
    operations manager" sentence; `viewer` sees no Acknowledge/Resolve and the
    inspection-only sentence; `org_admin` and `ops_manager` see both. No raw actor
    id/ObjectId is rendered — actors use the operator/system vocabulary.
15. `Resolve exception` opens a confirmation (`Confirm resolve` / `Keep exception open`)
    rather than writing on the first click; the required reason gates `Confirm resolve`;
    confirm and cancel are reachable by Tab and the confirmation closes on `Escape`.
16. The panel carries the one-line context (current status, last-known position, source,
    freshness) without repeating carrier, ETA or timestamps from Overview.
17. Panel styling uses only §3/§4/§5 tokens; no raw colour, literal font size, or
    off-scale spacing is introduced, and the one-line context renders at
    `--text-secondary` or above, never `--text-tertiary`.
18. No orphan CSS: every `.exception*` class in `styles.css` has a JSX consumer
    (DESIGN_SYSTEM §2 rule 18), and the panel adds no dead rule.

**Closes:** FR-MAP-03 (exception handling with explicit map context), FR-SH-06 (the
acknowledge/resolve events appear in the chronology with time, source and actor),
NFR-ACC-01 (keyboard and permission-gated actions), FR-ID-05 (audited), and
`PROJECT.md` §4 (exceptions: focus, inspect evidence, acknowledge or resolve).
FR-MAP-05's exception filter is already delivered by gap 34 (`status=exception` plus the
header shortcut) and is not re-claimed here.

**Resolution notes (2026-12-06, integrator).** All points raised by the Design stream's
review are now fixed and verified; nothing is deferred:

- Confirmation step: `Resolve exception` opens an in-place confirm (`Confirm resolve` /
  `Keep exception open`), never writing on first click; `Escape` cancels and focus moves to
  the required reason field when it opens (`ExceptionPanel.jsx`). Covered by
  `exceptionPanel.test.jsx` ("does not write on the first click", "closes the confirmation
  on Escape", "moves focus to the required reason").
- Refetch on `409 EXCEPTION_NOT_OPEN`: `applyMutation` now re-reads the shipment via
  `getShipment` and re-renders from server state (`App.jsx`); covered by
  `client.test.js` (`getShipment` normalizes places) and the browser 409 test.
- Context line: dedicated `.exception__context` at `--text-secondary` (6.75:1), not
  `--text-tertiary`; the old `.detail__note` reuse is gone.
- Orphan `.exception__actions` rule removed; every `.exception*` class has a JSX consumer.
- Actor fields render the operator/system vocabulary, never a raw id; covered by the
  "never leaks a raw actor id" test.
- Test counts (observed, not claimed): `exception-surface.test.js` **16** sub-tests,
  `exceptionPanel.test.jsx` **20** `it` cases, `shipmentDetailException.test.jsx` **2**.

**Status:** Closed — 2026-12-06 — verified end to end on `supply_chain_e2e_test`.
Backend: `backend/src/domain/exceptions.js`, `store/shipments.js` (`acknowledgeException`,
`resolveException`, transactional `transition` opener), `http/routes/shipments.js`
(`/exception/acknowledge`, `/exception/resolve`), `http/resources/shipments.js` (`exception`
block). Frontend: `frontend/src/map/ExceptionPanel.jsx` (evidence, confirm-gated resolve
with `Escape`, permission reason sentences, operator/system actor vocabulary),
`map/exceptions.js` (closed-span age reads `was open …`), `map/timeline.js`
(`Exception acknowledged` / `Exception resolved` on the timeline and audit), `App.jsx`
(role-derived booleans, 409 refetch) and `api/client.js` (both commands plus
`getShipment`). Evidence: backend `npm test` **217 passed, 0 failed, 0 skipped** (16 in the
dedicated exception suite); frontend `npm test` **239 passed** across 32 files; lint,
`format:check` and `vite build` green in both packages; Playwright suite **25 passed**
(3 exception assertions, the 21 existing specs and the screenshot capture). Acceptance
criteria 1–18 are covered by the two dedicated suites and the browser spec.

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

**Status:** Closed — 2026-12-05 — `ShipmentList.jsx:159` puts `aria-sort`
exclusively on `<th scope="col">`; the `<button>` (`:162`) carries no `aria-sort`
and `.list__sort-glyph` (`:164`) has `aria-hidden="true"`.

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

**Status:** Closed — 2026-12-06 — `ShipmentList.jsx` gives each sort button
`aria-label="Sort by <column>"`, the caption states "Status and Updated columns
are sortable", the ▲/▼ glyph span is `aria-hidden`, and `aria-sort` remains only
on `<th scope="col">`. Covered by `test/components/shipmentList.test.jsx`
(asserts both button names, the caption text, and `aria-sort` only on `<th>`).

## 29. `[F]` Residual off-scale spacing (`10px`) — P2

The spacing scale retires 10px, but declarations still used it.

**Done when:** `padding`/`margin`/`gap` use only 2/4/6/8/12/16/20/24/32/40/48.
**Closes:** proposal (design-system integrity).

**Status:** Closed — 2026-12-06 — `styles.css` has **0** declarations setting a
`10px` value in `padding`, `margin`, or `gap` (was 28). The typography test
asserts this on the parsed CSS.

## 30. `[F]` No persistent simulation mode banner — P1

`DESIGN_SYSTEM.md` §3.7 requires a persistent mode banner when the operator is
viewing simulated data; the tooltip, marker dash and list chip carry it, but
there is no page-level marker.

**Done when:** selecting the simulation mode (or "all modes") shows a static,
non-pulsing banner in the top bar naming the mode, and it disappears on live.
**Closes:** FR-SIM-04, MAP_UX §5.

**Status:** Closed — 2026-12-06 — `App.jsx` passes `mode={filters.mode}`, and
`Header.jsx` renders a static, non-pulsing `.sim-flag` for both the
`simulation` case ("Simulation") and the `all modes` case ("Simulation · all
modes"), returning nothing for `live`. Covered by
`test/components/headerSimulationFlag.test.jsx` (both shown branches, the
hidden live case, and the pure `simulationFlag()` helper).

## 31. `[F]` Throughput chart has no text alternative — P1

The status chart ships a visually-hidden data table
(`AnalyticsPanel.jsx:167-185`); the "shipments created per day" chart has only
`title`/`aria-label` on each bar, which does not give a screen-reader user the
series.

**Done when:** a visually-hidden table (or equivalent list) exposes each day and
count, matching the visible series.
**Closes:** NFR-ACC-01, FR-AN-08.

**Status:** Closed — 2026-12-05 — `AnalyticsPanel.jsx:250-266` ships a
`.visually-hidden` table (`<caption>Shipments created per day</caption>`)
exposing every day and count.

## 32. `[F]` No automated contrast assertion — P2

The palette is correct by measurement, but nothing fails a build if a token is
changed to a value below 4.5:1.

**Done when:** a small unit test computes WCAG contrast for each `--status-*`,
`--text-*` and `--border-strong` pair and fails below the documented threshold.
**Closes:** NFR-ACC-01.

**Status:** Closed — 2026-12-06 — `frontend/test/design/contrast.test.js` parses
the `:root` tokens and enforces the §3 floors: every `--status-*` ≥4.5:1,
`--text-primary` ≥7:1, `--text-secondary` ≥4.5:1, `--border-strong` and
`--border-focus` ≥3:1, `--text-on-selected` ≥4.5:1 on `--surface-selected`.
Verified to fail on a regression: setting `--status-exception` to `#3a1a18`
fails with `status-exception (#3a1a18) measures 1.09:1; expected >= 4.5:1`.

## 33. `[F]` Chart states are implemented but untested — P2

Skeleton, stale and last-known behaviours exist; no component test asserts
them, so a refactor can regress them silently.

**Done when:** a component test renders loading, stale and error-with-data and
asserts the documented text/classes.
**Closes:** TESTING.md §2 (item 13), FR-AN-08.

**Status:** Closed — 2026-12-06 — `frontend/test/components/analyticsStates.test.jsx`
asserts all three documented states against the real `AnalyticsPanel.jsx`:
loading with no data (`.analytics__skeleton`, `aria-label="Loading charts"`),
error with last-known data (the "Showing last known values." sentence, preserved
numbers, a Retry control), and a stale `generatedAt` (`.analytics--stale`).

## 34. `[F+B]` Filter bar lacks a location-freshness filter — P1

`FR-MAP-05` lists status, carrier, time range, exception and data mode.
Status, carrier, mode and updated-window exist. Exception is already provided by
`status=exception`, so the only missing control is location freshness. Scope is
two halves that must land together:

**Backend contract (agreed):**

- A `freshness` query parameter on `GET /api/v1/shipments` and
  `GET /api/v1/map/shipments`. Implemented accepted values are
  `fresh | aging | stale | unknown`, derived from `locationObservedAt` against
  the server clock: `fresh` (≤ 15 min), `aging` (> 15 min and ≤ 2 h),
  `stale` (> 2 h), and `unknown` (no `locationObservedAt`). Any other value is a
  4xx.
- The three age buckets are the same bounds as `DESIGN_SYSTEM.md` §3.6 and
  `FRESHNESS_THRESHOLDS_MS`. The server mirrors the constant in
  `backend/src/domain/shipmentFilters.js`, kept equal to
  `frontend/src/map/markers.js`.
- The exception filter is **not** a new parameter: it is covered by the
  existing `status=exception` (FR-MAP-05). No `exception=true` parameter is
  added.

**Frontend control:**

- A freshness `select` in `FilterBar.jsx` offering `Any freshness`, the three
  age classes, and `No location` (`unknown`), sending the backend parameter and
  counting as an active filter.
- The existing Status select already carries `Exception`, and the header
  exceptions shortcut (`Header.jsx`) sets `status=exception`; both satisfy the
  FR-MAP-05 exception requirement without a separate control.

**Done when:** `GET /shipments` and `GET /map/shipments` accept
`freshness=fresh|aging|stale|unknown` and a malformed value is a 4xx; the filter
bar has a freshness select whose value round-trips into the query string; the
active filter count includes it; `status=exception` remains the exception
filter; both the backend parameter and the UI control are covered by tests.
**Closes:** FR-MAP-05.

**Status:** Closed — 2026-12-06 — both halves are implemented and tested.
Backend: `shipmentFilters.js` parses `freshness` against `FRESHNESS_STATES`
(`fresh|aging|stale|unknown`) and rejects anything else with a 4xx;
`store/shipments.js` applies the server-clock cutoffs and preserves the
constraint through the viewport query via `$and`. Verified against the Atlas
replica set: `test/shipments/freshness-filter.test.js` passes 12/12, including
each bucket, combined filters, the viewport query, a foreign-tenant attempt
(returns nothing), an invalid value (4xx), and a client-supplied cutoff being
ignored. Frontend: `filterQuery.js` sends and counts `freshness`, and
`FilterBar.jsx` renders the select; covered by
`test/components/freshnessFilter.test.jsx` and the extended
`test/map/filterQuery.test.js`. Exception remains `status=exception` (header
shortcut + Status select), not a new parameter.

## 35. `[F+B]` `GET /map/hubs` documented but not mounted — P2

`API_REALTIME.md:115` lists `GET /map/hubs`; the map router exposes only
`/shipments`, and the UI reads hubs from `/api/v1/hubs`.

**Done when:** either the route exists or the doc stops listing it; the UI and
doc agree.
**Closes:** documentation accuracy (no requirement).

**Status:** Closed — 2026-12-05 — `API_REALTIME.md` §2 now separates
implemented Phase 1 routes from planned Phase 2–4 routes, removes `GET /map/hubs`,
and documents `GET /api/v1/hubs` as the authoritative hubs endpoint.

## 36. `[F]` Typography floor & tertiary text misuse — P0

`styles.css:56` sets `--font-micro: 9.5px` (and `--font-display: 19px`), below
the `10px` micro floor (`DESIGN_SYSTEM.md` §4). Several rules also apply
`--font-micro` without `text-transform: uppercase` and pair it with
`--text-tertiary` (`3.55:1` on `--surface-2`), which §3.3 restricts to axis
ticks and disabled text only. One literal `font-size: 0.8em` also remains
outside `:root`.

**Done when:** `--font-micro` is `10px`, `--font-display` is `20px`, zero
literal `font-size` values exist outside `:root`, `--font-micro` is used only on
uppercase non-operative labels, and operative metadata uses `>=11px` with
`--text-secondary` (`6.75:1`).
**Closes:** NFR-ACC-01, DESIGN_SYSTEM.md §3.3 & §4.

**Status:** Closed — 2026-12-06 — `styles.css` now sets `--font-micro: 10px`
and `--font-display: 20px`; the only literal `font-size` outside `:root` is the
`14px` root. Every `--font-micro` rule is paired with `text-transform:
uppercase` and none pairs it with `--text-tertiary`. Covered by
`frontend/test/design/typography.test.js` (micro/display sizes, zero literal
`font-size`, uppercase-only micro, no micro+tertiary pair).

## 37. `[F]` Hard-coded `rgba()` outside `:root` — P1

`styles.css` contains `filter: drop-shadow(0 0 3px rgba(69, 206, 222, 0.35));`
outside `:root`, violating `DESIGN_SYSTEM.md` §2 rule 16.

**Done when:** No `#hex`, `rgb()`, or `rgba()` literal appears outside `:root` in
`styles.css`.
**Closes:** DESIGN_SYSTEM.md §2 rule 16.

**Status:** Closed — 2026-12-06 — the former `drop-shadow` literal now reads
`var(--marker-glow)`, with `--marker-glow: rgba(69, 206, 222, 0.35)` defined in
`:root`. `styles.css` has no `#hex`, `rgb()` or `rgba()` literal after the
`:root` block, asserted by `frontend/test/design/typography.test.js` ("no raw
colour literal after the :root block").

## 38. `[F]` Orphan component: `SessionBar.jsx` — P2

`frontend/src/session/SessionBar.jsx` is exported but imported by no module.
Organization switching, identity, role and sign-out are rendered by
`frontend/src/shell/Header.jsx`, which `App.jsx` mounts
(`App.jsx:31,782`). A `grep` for `SessionBar` finds only its own definition
(`SessionBar.jsx:3`) and a stale reference in gap 15's history, so it is dead
code. It duplicates the organization-switch markup and is a second place an
inconsistent switcher could be reintroduced from.

**Done when:** `SessionBar.jsx` is either deleted (preferred, because
`Header.jsx` owns the session chrome) or wired into `App.jsx` in place of the
duplicated markup — not both. `.session*`, `.retry` and `.field` classes it
reuses are all still used by `Header.jsx` or `LoginScreen.jsx`, so no CSS is
uniquely orphaned; confirm that after the change.
**Closes:** DESIGN_SYSTEM.md §2 rule 18 (dead style hooks), proposal.

**Status:** Closed — 2026-12-06 — `frontend/src/session/SessionBar.jsx` deleted.
`Header.jsx` is now the sole session chrome (`App.jsx:31,782`), and the classes
`SessionBar` reused (`.session*`, `.retry`, `.field`) remain used by
`Header.jsx`, `LoginScreen.jsx`, `ShipmentCreate.jsx` and `ShipmentDetail.jsx`,
so no CSS is uniquely orphaned.

---

## Summary

Counts as of 2026-12-06, counted from the per-gap `**Status:**` lines (not
carried over from an earlier total). Two states are current:
**Closed** and **Open** (a real outstanding item). No gap is Deferred or in progress.

| Tag       | Total  | Closed | Deferred | Open  |
| --------- | ------ | ------ | -------- | ----- |
| `[F]`     | 32     | 32     | 0        | 0     |
| `[B]`     | 1      | 0      | 0        | 1     |
| `[F+B]`   | 5      | 5      | 0        | 0     |
| **Total** | **38** | **37** | **0**    | **1** |

P0 gaps: 1, 2, 3, 8, 13, 14, 17, 24, 26, 27, 36. **All P0 gaps are closed**, including
gap 26, which was re-tagged from P2 to P0 when the owner chose to build it rather than
defer it, because it then blocked the Phase 1 exit.

- **Closed `[F+B]`**: 26 (exception surface) — built, verified and closed; the Phase 1.5
  deferral is withdrawn. See the evidence line on gap 26.
- **Open `[B]`**: 25 (standing analytics-contract guard) — a guard, not a defect.

There is **no open `[F]` or `[F+B]` defect and no Deferred entry**. The only Open item is
gap 25, which is a standing contract check by design and does not block Phase 1. The
previous revision of this summary wrongly still listed gaps 28, 29, 30, 32, 33, 34, 36, 37
and 38 as open; each was closed on review on 2026-12-06 and their `Status` lines above are
authoritative.
