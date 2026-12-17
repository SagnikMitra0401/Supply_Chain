import { radiusAreaKm2 } from '../../domain/network.js';
import { toHubResource } from './hubs.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toNetworkZoneResource(zone, group = {}) {
  return {
    id: String(zone._id ?? zone.id),
    name: zone.name,
    maxDeliveryRadiusKm: zone.maxDeliveryRadiusKm ?? null,
    estimatedAreaKm2: radiusAreaKm2(zone.maxDeliveryRadiusKm),
    // N7a: the ring is returned unchanged; `hasBoundary` is the flag a client
    // needs to draw an outline without parsing the polygon.
    boundary: zone.boundary ?? null,
    hasBoundary: Boolean(zone.boundary),
    notes: zone.notes ?? null,
    major: group.major ? toHubResource(group.major) : null,
    minors: (group.minors ?? []).map(toHubResource),
    satellites: (group.satellites ?? []).map(toHubResource),
    hubCount: (group.major ? 1 : 0) + (group.minors?.length ?? 0) + (group.satellites?.length ?? 0),
    createdAt: isoOrNull(zone.createdAt),
    updatedAt: isoOrNull(zone.updatedAt),
  };
}

export function toNetworkOverviewResource(overview) {
  return {
    zones: (overview.zones ?? []).map((group) => toNetworkZoneResource(group.zone, group)),
    unassigned: (overview.unassigned ?? []).map(toHubResource),
  };
}
