import { parsePolygon } from './geo.js';
import { hubTier } from './hubs.js';
import {
  ValidationError,
  parseEnum,
  parseOptionalId,
  parseOptionalText,
  parseText,
} from './validation.js';

// ADR 0020: a network zone is a geographic service region. It is NOT a storage
// area (ADR 0019) — storage areas carry pooled capacity, zones carry the hub
// hierarchy and the delivery extent.
export const NETWORK_ROLES = Object.freeze(['major', 'minor', 'satellite']);
export const MAX_RADIUS_KM = 20_000;

export function validateNetworkZoneInput(input = {}, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Network zone payload must be an object.');
  }

  const name =
    partial && input.name === undefined
      ? undefined
      : parseText(input.name, 'name', { maxLength: 120 });
  if (name === undefined && !partial) {
    throw new ValidationError('name is required.');
  }

  const maxDeliveryRadiusKm =
    input.maxDeliveryRadiusKm === undefined
      ? partial
        ? undefined
        : null
      : parseRadius(input.maxDeliveryRadiusKm, 'maxDeliveryRadiusKm');

  const notes =
    input.notes === undefined
      ? partial
        ? undefined
        : null
      : parseOptionalText(input.notes, 'notes', { maxLength: 500 });

  // ADR 0020 §6 / N7a: an optional boundary makes the destination zone a fact.
  // `null` clears it; an absent field leaves it unchanged on a patch.
  const boundary =
    input.boundary === undefined
      ? partial
        ? undefined
        : null
      : input.boundary === null
        ? null
        : parsePolygon(input.boundary, 'boundary');

  if (
    partial &&
    name === undefined &&
    maxDeliveryRadiusKm === undefined &&
    notes === undefined &&
    boundary === undefined
  ) {
    throw new ValidationError('Provide at least one field to update.');
  }

  return { name, maxDeliveryRadiusKm, notes, boundary };
}

export function validateHubNetworkInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Hub network payload must be an object.');
  }

  const role = parseEnum(input.role, NETWORK_ROLES, 'role');
  const networkZoneId = parseOptionalId(input.networkZoneId, 'networkZoneId');
  const parentHubId = parseOptionalId(input.parentHubId, 'parentHubId');
  const coverageRadiusKm =
    input.coverageRadiusKm === undefined || input.coverageRadiusKm === null || input.coverageRadiusKm === ''
      ? null
      : parseRadius(input.coverageRadiusKm, 'coverageRadiusKm');

  if (role === 'satellite') {
    if (!parentHubId) {
      throw new ValidationError('parentHubId is required for a satellite hub.');
    }
    if (networkZoneId) {
      throw new ValidationError('A satellite hub inherits its zone from its parent major.');
    }
  } else if (!networkZoneId) {
    throw new ValidationError('networkZoneId is required for a major or minor hub.');
  }

  if (role === 'major' && coverageRadiusKm !== null) {
    throw new ValidationError('A major hub covers its whole zone; coverageRadiusKm applies to minors and satellites.');
  }

  return { role, networkZoneId, parentHubId, coverageRadiusKm };
}

// Legacy hubs predate the hierarchy. Their tier still maps onto the new roles
// so allocation keeps working until an operator configures the network.
export function hubRole(hub) {
  if (NETWORK_ROLES.includes(hub?.networkRole)) return hub.networkRole;
  return hubTier(hub) === 'major' ? 'major' : 'minor';
}

export function hasNetworkAssignment(hub) {
  return NETWORK_ROLES.includes(hub?.networkRole);
}

// A major serves its whole zone. A minor or satellite only serves destinations
// inside its configured coverage; an unconfigured hub keeps the legacy
// behaviour (eligible) so existing organisations are not stranded.
export function hubCanServe(hub, distance) {
  const role = hubRole(hub);
  if (role === 'major') return true;
  if (!Number.isFinite(hub?.coverageRadiusKm)) return true;
  return distance <= hub.coverageRadiusKm;
}

// FR-NET-07 as amended by N8: a minor or satellite that does not cover the
// destination can still be the source. Its stock leaves through a zone major
// that can receive a transfer, and the last mile comes from a hub that covers
// the destination. `canRouteViaMajor` is that fact, already checked by the
// caller against the storage areas it loaded.
export function hubCanSource(hub, distance, canRouteViaMajor = false) {
  return hubCanServe(hub, distance) || canRouteViaMajor;
}

export function radiusAreaKm2(radiusKm) {
  if (!Number.isFinite(radiusKm) || radiusKm <= 0) return null;
  return Math.PI * radiusKm ** 2;
}

function parseRadius(value, field) {
  const number = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(number) || number <= 0 || number > MAX_RADIUS_KM) {
    throw new ValidationError(`${field} must be a number of kilometres between 0 and ${MAX_RADIUS_KM}.`);
  }
  return Number(number.toFixed(2));
}
