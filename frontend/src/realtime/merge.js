function eventKey(event) {
  if (!event) return null;
  if (event.id) return event.id;
  if (event.eventId) return event.eventId;
  if (event.sequence !== undefined && event.sequence !== null) {
    return `${event.sequence}-${event.occurredAt ?? ''}`;
  }
  return null;
}

// At-least-once delivery means the same event can arrive twice. Keep the first
// copy and insert a new one in sequence order when the server provides one.
export function mergeTimeline(events, event) {
  if (!event) return events;

  const key = eventKey(event);
  if (key && events.some((entry) => eventKey(entry) === key)) return events;

  const next = [...events, event];
  const sequence = Number(event.sequence);
  if (!Number.isFinite(sequence)) return next;

  const alreadyOrdered = next.every((entry, index) => {
    if (index === 0) return true;
    const previous = Number(next[index - 1].sequence);
    const current = Number(entry.sequence);
    return !Number.isFinite(previous) || !Number.isFinite(current) || previous <= current;
  });
  if (alreadyOrdered) return next;

  return next.sort((left, right) => {
    const leftSequence = Number(left.sequence);
    const rightSequence = Number(right.sequence);
    if (!Number.isFinite(leftSequence)) return 1;
    if (!Number.isFinite(rightSequence)) return -1;
    return leftSequence - rightSequence;
  });
}

// A socket event may be older than the row already in the list. It must not
// overwrite newer state, and it must not rewrite updatedAt or the list would
// reorder before the next poll confirms the order.
export function patchShipment(shipment, event) {
  if (!shipment || !event) return shipment;

  const occurredAt = event.occurredAt ? new Date(event.occurredAt).getTime() : NaN;
  const updatedAt = shipment.updatedAt ? new Date(shipment.updatedAt).getTime() : NaN;
  if (Number.isFinite(occurredAt) && Number.isFinite(updatedAt) && occurredAt < updatedAt) {
    return shipment;
  }

  const patch = {};
  if (event.toStatus && event.toStatus !== shipment.status) patch.status = event.toStatus;
  if (event.location?.point) {
    patch.currentLocation = {
      point: event.location.point,
      type: event.location.type ?? 'unknown',
      observedAt: event.occurredAt ?? null,
    };
  }

  return Object.keys(patch).length === 0 ? shipment : { ...shipment, ...patch };
}
