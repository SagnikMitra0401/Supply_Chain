function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toLocation(location, locationType) {
  if (!location) return null;
  return { point: location, type: locationType ?? 'unknown' };
}

export function toTrackingEventResource(event) {
  return {
    id: String(event._id),
    eventType: event.eventType,
    occurredAt: isoOrNull(event.occurredAt),
    receivedAt: isoOrNull(event.receivedAt),
    sourceType: event.sourceType ?? null,
    location: toLocation(event.location, event.locationType),
    sequence: event.sequence,
    fromStatus: event.fromStatus ?? null,
    toStatus: event.toStatus ?? null,
    note: event.note ?? null,
    actorType: event.actorType,
  };
}
