# Design System Direction

## 1. Visual direction

Aim for a polished enterprise logistics control tower:
- Dark neutral map workspace as the default concept, with a light theme considered later.
- High information density without visual clutter.
- Strong hierarchy between map, shipment status, exceptions and analytics.
- Restrained accent colours.
- Clear typography and compact operational labels.
- Avoid decorative gradients, oversized cards and unnecessary animations.

## 2. Information hierarchy

1. Operational map and active shipment.
2. Exceptions requiring action.
3. Shipment status and event freshness.
4. Network-level KPI summaries.
5. Historical charts and secondary analytics.

Do not let charts push the map out of the primary workspace.

## 3. Status semantics

Use text labels and icons in addition to colour:
- Created / pending.
- Assigned.
- Picked up.
- In transit.
- At hub.
- Out for delivery.
- Delivered.
- Delayed.
- Exception.
- Cancelled.

Location freshness is a separate visual dimension:
- Fresh.
- Aging.
- Stale.
- Unknown.

Mode is also separate:
- Live.
- Simulation.

Do not encode status, freshness and mode in one colour alone.

## 4. Map interactions

- Selected shipment: strong outline/highlight and focused route.
- Hover: concise identity/status tooltip.
- Cluster: count and severity summary.
- Exception: visible icon/shape plus label.
- Route: distinguish planned, observed and simulated paths.
- Unknown position: show in a side list, not at a fake map coordinate.

## 5. Components

Suggested reusable components:
- `ControlTowerLayout`
- `OperationsMap`
- `MapToolbar`
- `MapLegend`
- `ShipmentMarker`
- `ShipmentRoute`
- `ShipmentList`
- `ShipmentDetailPanel`
- `ShipmentTimeline`
- `ExceptionPanel`
- `SimulationControls`
- `ConnectionStatus`
- `KpiStrip`
- `AnalyticsChart`

Names are suggestions; inspect existing code before creating duplicates.

## 6. Charts

Use charts to answer operational questions, not decorate the page:
- Shipment volume over time.
- Status distribution.
- On-time vs delayed trend.
- Carrier comparison.
- Hub dwell time.
- Exception trend.

Every chart must expose filters/time range and a loading, empty, stale and error state.

## 7. Interaction quality

- Confirm destructive actions.
- Provide clear success/error feedback.
- Preserve selected shipment when filters allow.
- Keep keyboard focus visible.
- Provide empty and degraded states.
- Show timestamps with timezone context.
- Do not make animation the only way to communicate movement or status.
