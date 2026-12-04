function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toAuditLogResource(entry) {
  return {
    id: String(entry._id),
    action: entry.action,
    actorType: entry.actorType,
    occurredAt: isoOrNull(entry.occurredAt),
    reason: entry.reason ?? null,
  };
}
