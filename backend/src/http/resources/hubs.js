import { hubTier } from '../../domain/hubs.js';
import { hubRole } from '../../domain/network.js';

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
    // ADR 0020. `networkRole` is null until an operator configures the hub;
    // `effectiveRole` keeps legacy tiered hubs usable in the meantime.
    networkRole: hub.networkRole ?? null,
    effectiveRole: hubRole(hub),
    networkZoneId: hub.networkZoneId ? String(hub.networkZoneId) : null,
    parentHubId: hub.parentHubId ? String(hub.parentHubId) : null,
    coverageRadiusKm: hub.coverageRadiusKm ?? null,
    region: hub.region ?? null,
    status: hub.status ?? 'active',
    createdAt: isoOrNull(hub.createdAt),
    updatedAt: isoOrNull(hub.updatedAt),
  };
}
