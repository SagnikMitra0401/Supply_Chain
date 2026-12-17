# Inventory network workstream — one stock pool across hubs and zones

> **Status 2026-12-16:** I1 (network stock overview and hub ledger in the admin Stock
> tab) and I2 (replenishment transfer execution — ADR 0026) are implemented. I3–I6
> are the plan for a working network of hubs that gathers supplies and sends out
> deliveries. Each planned slice states its own contract before work starts. This
> plan does not change ADR 0011, 0014, 0019, 0020, 0021 or 0022.

The owner wants a network of hubs that **gathers supplies** at zone hubs and **sends out
deliveries** to customers without breaking the hierarchy: one major per geographic zone,
minors inside its coverage, satellites under a major, and majors exchanging between
zones. Inventory must be visible and controllable across that whole network, not one hub
at a time.

## 1. Vocabulary (do not conflate)

| Word | Collection | Meaning |
|---|---|---|
| Network zone | `networkZones` | Geographic service region with an extent and optional boundary (ADR 0020) |
| Storage area | `storageAreas` | Physical space with optional pooled capacity; hubs join it (ADR 0019) |
| Hub role | `hubs.networkRole` | `major`, `minor` or `satellite` |
| Ledger | `inventoryMovements` | Append-only stock movements; every number is folded from it (ADR 0011) |
| Level | folded ledger | `onHand`, `reserved`, `allocated`, `available` for one hub, storage area, product and batch |
| Transfer leg | `shipments` kind `transfer` | One physical hub-to-hub movement, backed by `transfer_out` and `transfer_in` |
| Leg plan | `orderLegPlans` | The planned hub chain for an order allocation; the leg alone moves stock |
| Stock transfer | `stockTransfers` | A replenishment or surplus move between two hubs, no customer or order (ADR 0026) |

## 2. What exists today

- **Ledger and fold** (ADR 0011): receipts, reservations, allocations, transfers, dispatch
  and write-offs; a movement that would make available negative is refused; mode is part of
  the key, so live and simulated stock never fold together.
- **Storage areas** (ADR 0019): hubs join areas; capacity is pooled across the hubs in an
  area and may be uncapped; FEFO dispatch (ADR 0014).
- **Hierarchy** (ADR 0020): zones, one major, minors with coverage radius, satellites
  under a parent major; legal flow is major ↔ major, minor ↔ own major, satellite ↔
  parent major. Cross-zone demand is routed through the majors.
- **Serving orders** (N2, N5, N8): allocation is network-aware; dispatch plans the hop
  chain (`orderLegPlans`) and creates only the first hop; a transfer is received at the
  receiving hub, which books `transfer_in` and releases the next hop; legs split by
  service capacity (N4).
- **Replenishment suggestions** (N7b): a read-only list per hub. A minor reads from its
  zone major, a satellite from its parent major, a major has no source. Nothing is
  stored.
- **I1 — network stock control** (2026-12-16): the admin Stock tab shows all hubs grouped
  by zone with on hand, available, low lines and units in transit; a product × hub matrix;
  and the recent ledger movements of the selected hub. See §4.
- **I2 — stock transfer execution** (2026-12-16, ADR 0026): a replenishment suggestion
  can be sent as a real transfer along the hierarchy; the first hop leaves at creation,
  later hops are released by the receive gate, and the legs appear on the Shipments map
  and list. See §5.

## 3. The model: how inventory works across hubs and zones

### 3.1 Where stock sits

- **Zone major**: the zone's buffer and its only link to other zones. It receives supply
  from suppliers and from other zone majors, and feeds its minors and satellites.
- **Minor / satellite**: holds the stock it can deliver inside its coverage radius. A
  customer order is served from the nearest eligible hub; when the local hub is short,
  the existing allocation and leg planner already route the order through the zone major
  (and another zone's major when needed).
- **Inter-zone**: only major ↔ major. A zone short of stock is refilled by another zone
  major that holds surplus, never minor ↔ minor.

### 3.2 Gathering supplies (inbound)

Today supply arrives as a manual receipt at any hub into an attached storage area. The
network model keeps that contract and adds a rule for where supply should land:

- Suppliers deliver to **zone majors** (the gathering points of the network).
- A zone major keeps a buffer and sends stock down to its minors and satellites as they
  fall below their point (I2).
- Majors exchange stock between zones when one zone is short and another has surplus
  (a major → major stock transfer works in I2; automatic proposals are I5).
- Supply intake should be driven by a per-zone target (sum of hub targets plus zone
  buffer) minus on hand minus in transit, shown as a suggestion on the zone major. It
  never creates a purchase order; a receipt still records the goods (ADR 0011 boundary).

### 3.3 Sending deliveries (outbound)

- Customer orders allocate from the network by the rules already in code and travel the
  planned chain (minor → own major → foreign major → serving hub → customer). The
  customer leg cannot start before the receiving hub books the transfer in.
- Replenishment moves stock **before** demand: a major sends a minor or satellite stock
  to bring it back to its policy (I2), and a minor or satellite may return surplus to its
  major. It uses the same ledger movements (`transfer_out`, `transfer_in`), the same
  hierarchy edges and the same receive gate as order transfers.

### 3.4 Inventory control (what an operator must be able to answer)

| Question | Answer today |
|---|---|
| How much is at each hub and in which zone? | Stock tab, **Stock across the network** (I1) |
| Where is a product across the network, and is any hub low? | Product × hub matrix (I1) |
| What arrived, left, was reserved or written off at this hub? | **Recent movements** panel (I1) |
| What should this hub receive from its major? | Replenishment suggestions (N7b) |
| How do I send that stock? | **Send transfer** from a suggestion, or **New transfer**, then **Receive** at the hub (I2) |
| Is the transfer on the map and shipments list? | Yes — each hop is a `transfer` shipment leg (I2) |
| What is a hub's own reorder point or target? | Not built — I3 |
| How much should each zone major gather next? | Not built — I4 |
| Which major should send stock to which other zone? | Not built — I5 |

## 4. I1 — Network stock overview and hub ledger ✅ implemented 2026-12-16

**Backend**

- `GET /api/v1/inventory/overview?mode=live|simulation` (permission `shipment.read`):
  - Every figure is folded from `inventoryMovements` for the requested mode; nothing is
    stored and nothing is written.
  - `zones[]` groups hubs by network zone (major, then minors, then satellites, each by
    name) with `totals`; hubs outside a zone are in `unassigned[]`.
  - Each hub carries `onHand`, `available`, `lowStockCount`, `stockLines`,
    `inTransitUnits`, `role`, `zoneId`, `zoneName`.
  - `products[]` carries every product with `reorderPointUnits`, network totals and only
    the hub cells that hold the product or have stock inbound. A cell carries `onHand`,
    `reserved`, `allocated`, `available`, `stocked`, `low`, `inTransitUnits`.
  - **Low** means: the hub has a folded level for the product in this mode, the product
    has a positive reorder point, and `available < reorderPointUnits`. A hub that has
    never held the product is not counted as low; per-hub assortment and policy come in I3.
  - **In transit** counts open `transfer` legs (`created`, `in_transit`, `delayed`,
    `exception`) that have not been received, by receiving hub and product: order legs
    through their `orderLegPlans` row and stock transfer legs through their
    `stockTransfers` document (I2). Split hops count each part. Customer delivery legs
    are not inbound stock.
- `GET /api/v1/hubs/:hubId/movements?limit=25&mode=live|simulation` (permission
  `shipment.read`): the hub's latest ledger rows, newest first, with type, direction,
  quantity, product/SKU, storage area name, batch lot/serial and the reference. `limit`
  is clamped to 1–200; an unknown or foreign hub answers `404 HUB_NOT_FOUND`.
- Code: `backend/src/domain/networkStock.js` (pure builder and low rule),
  `backend/src/store/stockOverview.js` (reads and in-transit join),
  `backend/src/http/resources/stock.js`, routes in `http/routes/stock.js` and
  `hubs.js`.

**Admin portal (Stock tab under Network)**

- **Stock across the network** panel: totals line, one row per hub (role, zone, on hand,
  available, in transit, low lines, **Show stock**) and a product × hub matrix with
  available units, a `low` chip and `+N in transit` per cell. **Show stock** selects that
  hub in the existing hub selector below.
- **Recent movements at <hub>** panel: time, movement in plain words (write-off shows its
  reason), product, signed quantity, storage area, batch; newest first, refreshed after a
  receipt or write-off.
- Reads fail in their own panel without hiding the other stock panels.

**Proof:** `backend/test/domain/networkStock.test.js` (low rule, zone grouping, satellite
zone, unassigned hub, inbound-only cell, totals) and
`backend/test/fulfillment/inventory-overview-api.test.js` (folded live stock, one low
line, open transfer counted as in transit, simulation separated, ledger order and names,
cross-tenant 404); `frontend/test/components/inventoryOverview.test.jsx`.

**Exit:** met — an operator sees the whole network's stock in one read and can open any
hub's ledger, with no stored counter and no tenant or mode leak.

## 5. I2 — Replenishment transfer execution ✅ implemented 2026-12-16 (ADR 0026)

**Contract as built** (owner decisions: the first hop leaves at creation; transfers
appear on the Shipments map and list; the per-hub policy remains the recommended
direction for I3):

- **Transfer aggregate.** Collection `stockTransfers`: `organizationId`, `mode`,
  `reference` (`ST-<YYYY>-<6 digits>`, unique per organization and mode), `productId`,
  `quantity`, `fromHubId`, `toHubId`, `status` (`in_transit → received`; `planned` and
  `cancelled` are reserved), `currentHopIndex`, `hops[]`, `transportServiceId`,
  `suggestionBasis`, `createdBy`, timestamps. One product per transfer. Each hop stores
  `{ index, fromHubId, toHubId, fromStorageAreaId, toStorageAreaId, status:
  'planned'|'in_transit'|'received', shipmentIds[], receivedAt }`.
- **Legal edges** are the ADR 0020 flow rules and nothing else: major ↔ major across
  zones; major ↔ own-zone minor; major ↔ its satellite; minor or satellite → its own or
  parent major. A route that needs more than one edge is planned as an ordered hop chain
  (minor → own major → foreign major → foreign minor) and created one hop at a time like
  `orderLegPlans`. Same hub answers `409 SAME_HUB`; a hub outside the hierarchy answers
  `409 NO_TRANSFER_ROUTE`.
- **Immediate departure.** `POST /api/v1/inventory/transfers` (`inventory.write`, CSRF)
  validates the product, hubs, route and service, selects source batches FEFO, writes
  `transfer_out` for the first hop and creates the first-hop legs in one transaction.
  No hold movement type is added; the existing ledger invariant still refuses any
  movement that would make available negative; the source storage area row is touched in
  the transaction so concurrent transfers retry and cannot oversell the source
  (`409 INSUFFICIENT_SOURCE_STOCK`).
- **Legs.** Every FEFO source-batch load of a hop is a real `shipments` document with
  `kind: 'transfer'`, `orderId: null`, `stockTransferId`, `hopIndex`, `partIndex`,
  `partCount`, `quantity`, `sourceBatchId`, origin/destination/current location from the
  hubs and an expected time from the service's transit hours. A service with
  `capacityUnits` splits any load larger than one vehicle into further parts (N4), and
  part quantities sum to the hop. References are `ST-<YYYY>-<6 digits>-H<hop>` with
  `-P<n>` when a hop has several parts. Because the legs are ordinary transfer
  shipments, they appear on the Shipments map and list.
- **Receipt.** `POST /api/v1/shipments/:shipmentId/receive` branches on the shipment's
  source: an order transfer releases the next order hop, a stock transfer marks its hop
  received and releases the next planned stock-transfer hop. The receiving hub must be
  attached to a storage area (`409 HUB_STORAGE_REQUIRED`), pooled capacity is checked at
  receipt (`409 ZONE_CAPACITY_EXCEEDED`), `transfer_in` is written into a new batch that
  keeps the source lot and expiry, and a second receipt is refused
  (`409 TRANSFER_ALREADY_RECEIVED`). A split hop releases the next hop only after its
  last part. A receipt refused for capacity leaves the leg open.
- **Reads.** `GET /api/v1/inventory/transfers?hubId=&mode=&limit=` (`shipment.read`)
  returns the transfers that start or end at the hub, newest first, with their hops and
  legs. The response includes `orderId: null` and `stockTransferId` on the receive gate
  when a stock transfer leg is received; shipment resources carry `stockTransferId` and
  `hopIndex`.
- **Events and modes.** `inventory.transferred` on departure and receipt, `shipment.created`
  and `shipment.status_changed` tracking events on the legs; actor and reference on every
  movement (`refType: 'stock_transfer'`). Simulation transfers use simulation movements
  only and never change live stock, the live overview or the live transfer list.
- **UI.** The Stock tab adds **Send transfer** on each replenishment suggestion
  (product, from hub, to hub, quantity and basis pre-filled) and **New transfer** for a
  manual move. **Stock transfers** lists the transfers touching the selected hub with
  status, route, hop position and a **Receive** button per open leg into that hub. After
  a send or receipt the stock panels, overview, ledger and transfer list refresh.
- **Errors:** `404 PRODUCT_NOT_FOUND`, `404 HUB_NOT_FOUND`,
  `404 TRANSPORT_SERVICE_NOT_FOUND`, `404 STOCK_TRANSFER_NOT_FOUND`,
  `409 SAME_HUB`, `409 NO_TRANSFER_ROUTE`, `409 HUB_LOCATION_MISSING`,
  `409 HUB_STORAGE_REQUIRED`, `409 INSUFFICIENT_SOURCE_STOCK`,
  `409 ZONE_CAPACITY_EXCEEDED`, `409 TRANSFER_ALREADY_RECEIVED`,
  `409 TRANSFER_REQUIRES_RECEIPT`, `409 TRANSFER_CANNOT_BE_CANCELLED`.

**Code:** `backend/src/domain/stockTransfers.js` (pure edge rules, chain planner,
input validation), `backend/src/store/stockTransfers.js` (create, receive, list,
FEFO loads, capacity and concurrency guards), `backend/src/http/resources/stockTransfers.js`,
routes in `http/routes/stock.js` and `http/routes/shipments.js` (receive branch),
`backend/src/store/stockOverview.js` (in-transit join), indexes in `db/indexes.js`.
Frontend: `frontend/src/fulfillment/InventoryView.jsx`,
`frontend/src/api/client.js`, `frontend/src/App.jsx` and `map/ShipmentDetail.jsx`
(stock-transfer wording on receive).

**Proof:** `backend/test/domain/stockTransfers.test.js` (legal and illegal edges per
role, direct and chained routes, same-hub and unassigned failures, input validation),
`backend/test/fulfillment/stock-transfer-api.test.js` (suggestion → transfer, FEFO
batch, immediate ledger and overview in transit, leg on the Shipments list and map
query, split by source batch and by service capacity, partial and double receipt,
multi-hop major → foreign major → foreign minor with cross-dock ledger, surplus return,
illegal routes, destination capacity refusal, simulation isolation, two concurrent
transfers cannot oversell the source, viewer permission and cross-tenant scope);
`frontend/test/components/stockTransfers.test.jsx` (prefilled send, receive per part,
read-only role) plus updated mocks in `replenishment.test.jsx`,
`inventoryOverview.test.jsx` and `inventoryMigration.test.jsx`.

**Exit:** met — stock moves from a major to a minor or satellite on a suggestion, a
minor returns surplus to its major, majors exchange stock across zones, the source and
destination ledgers show every movement, the legs appear on the Shipments map and list,
and no purchase order or money record is involved.

## 6. Planned slices

### I3 — Stock policy per hub and product

- New collection `stockPolicies` keyed by `(organizationId, hubId, productId)` with
  `reorderPointUnits` and `targetUnits` (order-up-to level); absence falls back to the
  product's `reorderPointUnits` as today (ADR 0013 says the per-hub point layers on top).
- Recommended direction (to confirm when I3 starts): per-hub policy with the product
  value as default.
- The low flag in I1 and the replenishment suggestions use the hub policy first. A hub
  that is not assigned the product (no policy, never stocked) is no longer counted as low
  or suggested.
- UI: per-hub policy table in the Stock tab; policy values editable with
  `inventory.write`.
- Proof: policy overrides product default; target drives quantity; missing policy keeps
  current behaviour.

### I4 — Zone supply plan (gathering supplies)

- A read model per zone major: for each product, zone target (major buffer + sum of
  member targets) minus zone on hand minus zone in-transit = suggested intake; shown on
  the zone major's card with its basis in words.
- Recording the supplier receipt stays the existing receipt; no supplier purchase orders
  (ADR 0011 boundary).
- Proof: arithmetic on a multi-hub zone, in-transit subtracted, zero when above target.

### I5 — Inter-zone balancing proposals

- Deterministic rule (ADR 0015 ladder): if a zone major is below its zone target and
  another zone major holds surplus above its own target plus safety, propose a
  major → major stock transfer (I2) for the smaller of shortfall and surplus.
- Proposals are read-only until approved; small moves inside a configured threshold may
  be straight-through approved and sampled, every decision logged with a reason.
- Proof: no proposal below threshold, no proposal that breaks the source zone's target,
  cross-zone major → major only.

### I6 — In-transit detail and reconciliation

- A list of open stock and order transfers per destination hub (reference, product,
  quantity, from, due, part i/n), and a rebuild/compare check of `stockLevels` against the
  ledger so drift is named, not hidden.
- Proof: overview in-transit count equals the open transfer list; a tampered projection
  is reported and rebuilt.

## 7. Setup playbook (what an operator does today)

1. **Network tab → Network**: create each geographic zone (name, extent; optional boundary
   polygon), create hubs and place one as major per zone, then minors with a coverage
   radius and satellites under a parent major.
2. **Network tab → Storage areas**: create each storage area with an optional capacity and
   add every hub that may receive stock into it. A hub with no storage area cannot hold or
   receive stock, and a transfer to it is refused.
3. **Network tab → Stock**: add products (SKU, name, unit, shelf life, reorder point).
4. **Receive supply** into a zone major's storage area (Record a receipt); receive local
   stock where it should be sold from. Use **Stock across the network** to confirm totals,
   low lines and inbound stock, and **Recent movements** to check the ledger.
5. **Orders**: allocate and dispatch customer orders; the planner decides the hub chain
   and the receive gate moves transfers hop by hop.
6. **Replenish**: read the per-hub replenishment suggestions. Press **Send transfer** on a
   suggestion to send the suggested quantity from the major (or **New transfer** for any
   legal move), then receive each part at the destination hub from the **Stock transfers**
   list or from the Shipments detail panel. The I1 overview counts the open legs as in
   transit and the matrix shows the new stock after receipt.

## 8. Boundaries

- No supplier purchase orders, invoicing, pricing, bin locations, pick waves or cycle
  counts on the ledger (ADR 0011 out-of-scope list).
- The system never creates hubs, zones or transfer requests automatically without an
  explicit policy and an audit reason.
- Live and simulation stock never mix; every new read and write is mode-scoped.
- No new dependency, framework or database is needed for any slice.
- A stock transfer never links to a customer order, a reservation or a customer-facing
  record; the customer portal never sees hubs, storage areas or stock counts.

## 9. Decisions (resolved for I2)

1. **Transfer departure:** a stock transfer leaves the source hub at creation
   (decided 2026-12-16; no hold movement type, ADR 0011 unchanged).
2. **Policy granularity:** recommended — per-hub reorder point and target with the
   product value as default; applied when I3 is built.
3. **Visibility:** a stock transfer appears on the Shipments map and list like an order
   transfer leg (decided 2026-12-16; each hop is a transfer shipment).
