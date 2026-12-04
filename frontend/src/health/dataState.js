// Phase 1 has no WebSocket, so the workspace can only say when the shipment
// rows were last fetched. This must never read as a real-time "live" indicator
// (FR-RT-06 is deferred with the event pipeline).
export function describeDataFetch(fetchedAt, now = Date.now()) {
  if (!fetchedAt) {
    return 'Shipments have not been fetched yet.';
  }

  const fetched = new Date(fetchedAt).getTime();
  if (Number.isNaN(fetched)) {
    return 'Shipment fetch time unknown. Updates are not pushed.';
  }

  const seconds = Math.max(0, Math.round((now - fetched) / 1000));
  if (seconds < 60) {
    return 'Shipments fetched just now. Updates are not pushed.';
  }

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `Shipments fetched ${minutes} min ago. Updates are not pushed.`;
  }

  return `Shipments fetched ${Math.round(minutes / 60)} h ago. Updates are not pushed.`;
}
