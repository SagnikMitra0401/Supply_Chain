// Map and list share one selection. Filtering may remove the selected shipment
// from the list; the selection must then clear rather than point at a row that
// no longer exists (FR-MAP-02, NFR-ACC-01).
export function reconcileSelection(previousId, rows) {
  if (!previousId) return null;
  return rows.some((shipment) => shipment.id === previousId) ? previousId : null;
}

// A selected shipment that falls outside the fetched viewport still has to stay
// on the map, otherwise selecting it in the list would appear to do nothing.
export function buildMapList(mapShipments, selected) {
  if (!selected) return mapShipments;
  if (mapShipments.some((shipment) => shipment.id === selected.id)) return mapShipments;

  return [...mapShipments, selected];
}
