function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toHubZoneResource(zone) {
  return {
    id: String(zone._id),
    hubId: String(zone.hubId),
    name: zone.name,
    capacityUnits: zone.capacityUnits,
    createdAt: isoOrNull(zone.createdAt),
    updatedAt: isoOrNull(zone.updatedAt),
  };
}
