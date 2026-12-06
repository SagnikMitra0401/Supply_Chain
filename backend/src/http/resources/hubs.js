import { hubTier } from '../../domain/hubs.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toHubResource(hub) {
  return {
    id: String(hub._id),
    name: hub.name,
    location: hub.location ?? null,
    tier: hubTier(hub),
    region: hub.region ?? null,
    status: hub.status ?? 'active',
    createdAt: isoOrNull(hub.createdAt),
    updatedAt: isoOrNull(hub.updatedAt),
  };
}
