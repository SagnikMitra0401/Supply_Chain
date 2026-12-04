function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toTrackingEventResource(event) {
  return {
    id: String(event._id),
    eventType: event.eventType,
    occurredAt: isoOrNull(event.occurredAt),
    sequence: event.sequence,
    fromStatus: event.fromStatus ?? null,
    toStatus: event.toStatus ?? null,
    note: event.note ?? null,
    actorType: event.actorType,
  };
}
