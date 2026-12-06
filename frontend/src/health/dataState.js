// The workspace must never say "not pushed" while a socket is actually live.
// Without a push state it keeps the Phase 1 wording, so older callers and tests
// are unaffected.
export function describeDataFetch(fetchedAt, now = Date.now(), { pushState = 'poll' } = {}) {
  const live = pushState === 'live';
  const suffix = live ? 'Push events are being applied.' : 'Updates are not pushed.';

  if (!fetchedAt) {
    return 'Shipments have not been fetched yet.';
  }

  const fetched = new Date(fetchedAt).getTime();
  if (Number.isNaN(fetched)) {
    return `Shipment fetch time unknown. ${suffix}`;
  }

  const seconds = Math.max(0, Math.round((now - fetched) / 1000));
  if (seconds < 60) {
    return `Shipments fetched just now. ${suffix}`;
  }

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `Shipments fetched ${minutes} min ago. ${suffix}`;
  }

  return `Shipments fetched ${Math.round(minutes / 60)} h ago. ${suffix}`;
}
