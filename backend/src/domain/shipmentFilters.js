import { MODES, SHIPMENT_STATUSES } from './shipments.js';
import {
  ValidationError,
  parseEnum,
  parseOptionalDate,
  parseOptionalId,
  parseText,
} from './validation.js';

const SEARCH_MAX_LENGTH = 64;

// Must stay equal to frontend/src/map/markers.js FRESHNESS_THRESHOLDS_MS so the
// filter and the marker ring classify the same shipment the same way.
export const FRESHNESS_THRESHOLDS_MS = Object.freeze({
  aging: 15 * 60 * 1000,
  stale: 2 * 60 * 60 * 1000,
});

export const FRESHNESS_STATES = Object.freeze(['fresh', 'aging', 'stale', 'unknown']);

export function parseShipmentFilters(query = {}) {
  return {
    status: optionalEnum(query.status, SHIPMENT_STATUSES, 'status'),
    mode: optionalEnum(query.mode, MODES, 'mode'),
    carrierId: parseOptionalId(query.carrierId, 'carrierId'),
    updatedAfter: parseOptionalDate(query.updatedAfter, 'updatedAfter'),
    updatedBefore: parseOptionalDate(query.updatedBefore, 'updatedBefore'),
    freshness: optionalEnum(query.freshness, FRESHNESS_STATES, 'freshness'),
    search:
      query.search === undefined || query.search === ''
        ? null
        : parseText(query.search, 'search', { maxLength: SEARCH_MAX_LENGTH }),
  };
}

export function parseBbox(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError('bbox is required as west,south,east,north.');
  }

  const parts = value.split(',');
  if (parts.length !== 4 || parts.some((part) => part.trim() === '')) {
    throw new ValidationError('bbox must have exactly four comma-separated numbers.');
  }

  const bounds = parts.map(Number);
  if (bounds.some((bound) => !Number.isFinite(bound))) {
    throw new ValidationError('bbox values must be numbers.');
  }

  const [west, south, east, north] = bounds;
  if (west < -180 || east > 180 || south < -90 || north > 90) {
    throw new ValidationError('bbox must stay inside valid longitude and latitude bounds.');
  }
  if (west >= east || south >= north) {
    throw new ValidationError(
      'bbox must be west,south,east,north; the antimeridian is not supported.',
    );
  }

  return { west, south, east, north };
}

function optionalEnum(value, allowed, field) {
  if (value === undefined || value === '') return null;
  return parseEnum(value, allowed, field);
}
