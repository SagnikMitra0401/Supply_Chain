// One mapping from an order to the hubs and zones that hold it. The queue
// (many orders) and the order detail (one order) read the same labels, so a
// hub name never means two things to the staff tracking the order.

// A hub is named with the zone it belongs to: the same hub name can exist in
// two zones, and the zone is what tells a cross-zone hand-off from a local one.
export function placeLabel(hub) {
  if (!hub) return null;
  const name = hub.name ?? 'Unnamed hub';
  return hub.zoneName ? `${name} (${hub.zoneName})` : name;
}

// The network overview already groups every hub under its geographic zone
// (ADR 0020): majors, minors and satellites inside a zone, then unassigned
// hubs. Build the labels from it, so a hub without a map point still gets a
// name, and so the zone is always the network zone the planner used — never a
// storage area (ADR 0019), whose id lives in a different collection.
export function networkHubIndex(overview, hubs = []) {
  const index = new Map();
  for (const zone of overview?.zones ?? []) {
    const members = [zone.major, ...(zone.minors ?? []), ...(zone.satellites ?? [])];
    for (const hub of members) {
      if (!hub?.id) continue;
      index.set(hub.id, { ...hub, zoneName: zone.name ?? null });
    }
  }
  for (const hub of overview?.unassigned ?? []) {
    if (!hub?.id) continue;
    index.set(hub.id, { ...hub, zoneName: null });
  }
  // The network request can fail while the hub list still loads. A hub that is
  // only in that list keeps its name and loses its zone, which is better than
  // an order reading "not allocated" when it is allocated.
  for (const hub of hubs ?? []) {
    if (!hub?.id || index.has(hub.id)) continue;
    index.set(hub.id, { ...hub, zoneName: null });
  }
  return index;
}

// A hub can be missing from both lists when it was deleted after allocation.
// Say so instead of dropping the order's source from the line.
const UNKNOWN_PLACE = 'Hub not in the network';

// The hubs that hold an order's stock, in allocation order and without repeats.
export function sourcePlaces(allocations = [], hubById = new Map()) {
  const labels = [];
  for (const allocation of allocations) {
    if (allocation.status === 'cancelled') continue;
    const label = placeLabel(hubById.get(allocation.hubId)) ?? UNKNOWN_PLACE;
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}

// The queue line: where the order is now, not only where it started. The open
// leg is the stock's current move, so the row answers "where is it?" without
// opening the order. Before any leg exists the source hubs are the best answer.
export function queueRoute(order, hubById = new Map()) {
  if (order?.status === 'cancelled') return 'Cancelled';

  const legs = order?.shipments ?? [];
  const open = legs.filter((leg) => leg.status !== 'delivered' && leg.status !== 'cancelled');
  if (open.length > 0) {
    const leg = open[0];
    const from = placeLabel(hubById.get(leg.fromHubId)) ?? UNKNOWN_PLACE;
    const to = leg.toHubId
      ? (placeLabel(hubById.get(leg.toHubId)) ?? UNKNOWN_PLACE)
      : 'customer';
    const extra = open.length - 1;
    return `${from} → ${to}${extra > 0 ? ` +${extra} leg${extra === 1 ? '' : 's'}` : ''}`;
  }
  if (legs.length > 0) return 'Delivered to customer';

  const places = sourcePlaces(order?.allocations, hubById);
  if (places.length === 0) return 'Not allocated yet';
  const extra = places.length - 1;
  if (extra === 0) return places[0];
  return `${places[0]} +${extra} hub${extra === 1 ? '' : 's'}`;
}

// Journey sources already carry their zone and role from the API.
export function routeSources(route) {
  return (route?.sources ?? []).map((hub) => {
    const place = placeLabel(hub) ?? 'Unnamed hub';
    return hub.role ? `${place} · ${hub.role}` : place;
  });
}

export function destinationZoneLabel(zone) {
  if (!zone) return 'No zone covers the destination';
  if (!zone.majorHub?.name) return `${zone.name} · no major hub set`;
  return `${zone.name} · major ${zone.majorHub.name}`;
}

// N7a: the journey says which rule picked the zone, so the operator never has
// to guess whether a boundary or the nearest major decided it.
export function zoneBasisLabel(basis) {
  if (basis === 'boundary') return 'from the zone boundary';
  if (basis === 'nearestMajor') return 'nearest major hub';
  return null;
}

// N8: the planned chain, in order, as places. Consecutive hops share a hub, so
// the shared hub is named once; the last hop ends at the customer. Only an
// operator reads this: the portal never shows a hub name.
export function routePlanChain(hops = []) {
  const places = [];
  for (const hop of hops) {
    const from = placeLabel(hop.fromHub) ?? 'Unknown hub';
    if (places[places.length - 1] !== from) places.push(from);
    if (!hop.toHub) {
      if (places[places.length - 1] !== 'customer') places.push('customer');
      continue;
    }
    const to = placeLabel(hop.toHub) ?? 'Unknown hub';
    if (places[places.length - 1] !== to) places.push(to);
  }
  return places;
}

// The hop an operator is waiting on next, in words, with its units and state.
export function routePlanNextHop(hops = []) {
  const open = hops.find((hop) => hop.status === 'planned' || hop.status === 'active') ?? null;
  if (!open) return 'Every hop is complete.';
  const from = placeLabel(open.fromHub) ?? 'Unknown hub';
  const to = open.toHub ? (placeLabel(open.toHub) ?? 'Unknown hub') : 'customer';
  return `${from} → ${to} · ${open.status} · ${open.quantity} units`;
}

// One leg's route in words: where it starts, where it goes. A delivery leg
// ends at the customer, so it must not read as a hub name. The journey resource
// embeds the hubs, the order resource carries only ids, and either can arrive
// alone, so the embedded hub is the second source for a name.
export function legRoute(leg, hubById = new Map()) {
  const from =
    placeLabel(hubById.get(leg?.fromHubId)) ??
    placeLabel(leg?.fromHub) ??
    leg?.fromHub?.name ??
    '—';
  if (!leg?.toHubId && !leg?.toHub) return `${from} → customer`;

  const to =
    placeLabel(hubById.get(leg?.toHubId)) ?? placeLabel(leg?.toHub) ?? 'another hub';
  return `${from} → ${to}`;
}
