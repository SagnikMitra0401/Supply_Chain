import { randomUUID } from 'node:crypto';
import { parsePoint } from '../domain/geo.js';
import { MODES } from '../domain/shipments.js';
import { ValidationError, parseEnum, parseText } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';
import { isKnownEventType } from './types.js';

export const SOURCE_TYPES = Object.freeze(['operator', 'carrier', 'gps', 'simulation', 'system']);

export const LOCATION_TYPES = Object.freeze([
  'gps',
  'carrier_scan',
  'operator_reported',
  'estimated',
  'simulated',
  'unknown',
]);

export const ACTOR_TYPES = Object.freeze(['user', 'system']);

const SCHEMA_VERSION = 1;
const IDEMPOTENCY_KEY_MAX = 300;

export function buildEnvelope(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Event envelope must be an object.');
  }

  const eventId = input.eventId
    ? parseText(input.eventId, 'eventId', { maxLength: 200 })
    : randomUUID();
  const organizationId = parseRequiredId(input.organizationId, 'organizationId');
  const sourceType = parseEnum(input.sourceType, SOURCE_TYPES, 'sourceType');
  const idempotencyKey = input.idempotencyKey
    ? parseText(input.idempotencyKey, 'idempotencyKey', { maxLength: IDEMPOTENCY_KEY_MAX })
    : `${String(organizationId)}:${sourceType}:${eventId}`;

  return parseEnvelope({ ...input, eventId, organizationId, sourceType, idempotencyKey });
}

export function parseEnvelope(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Event envelope must be an object.');
  }

  if (!isKnownEventType(input.eventType)) {
    throw new ValidationError('eventType must be a known event type.');
  }

  const actorId = parseActorId(input.actorId);
  const eventType = input.eventType;

  return {
    eventId: parseText(input.eventId, 'eventId', { maxLength: 200 }),
    idempotencyKey: parseText(input.idempotencyKey, 'idempotencyKey', {
      maxLength: IDEMPOTENCY_KEY_MAX,
    }),
    organizationId: parseRequiredId(input.organizationId, 'organizationId'),
    shipmentId: parseOptionalId(input.shipmentId, 'shipmentId'),
    orderId: parseOptionalId(input.orderId, 'orderId'),
    eventType,
    sourceType: parseEnum(input.sourceType, SOURCE_TYPES, 'sourceType'),
    sourceId: parseOptionalText(input.sourceId, 'sourceId'),
    mode: parseEnum(input.mode, MODES, 'mode'),
    occurredAt: parseRequiredDate(input.occurredAt, 'occurredAt'),
    effectiveAt: parseRequiredDate(input.effectiveAt, 'effectiveAt'),
    receivedAt: parseOptionalDate(input.receivedAt, 'receivedAt') ?? new Date(),
    sequence: parseSequence(input.sequence),
    location: parseLocation(input.location),
    locationType:
      parseOptionalEnum(input.locationType, LOCATION_TYPES, 'locationType') ?? 'unknown',
    actorType:
      parseOptionalEnum(input.actorType, ACTOR_TYPES, 'actorType') ?? (actorId ? 'user' : 'system'),
    actorId,
    payload: parsePayload(input.payload),
    schemaVersion: parseSchemaVersion(input.schemaVersion),
  };
}

function parseRequiredId(value, field) {
  if (value === undefined || value === null || value === '') {
    throw new ValidationError(`${field} is required.`);
  }
  const id = toObjectId(value);
  if (!id) {
    throw new ValidationError(`${field} must be a valid identifier.`);
  }
  return id;
}

function parseOptionalId(value, field) {
  if (value === undefined || value === null || value === '') return null;
  return parseRequiredId(value, field);
}

function parseRequiredDate(value, field) {
  if (value === undefined || value === null || value === '') {
    throw new ValidationError(`${field} is required.`);
  }

  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (typeof value !== 'string' && !(value instanceof Date)) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  return date;
}

function parseOptionalDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  return parseRequiredDate(value, field);
}

function parseSequence(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new ValidationError('sequence must be a non-negative integer.');
  }
  return value;
}

function parseSchemaVersion(value) {
  if (value === undefined || value === null) return SCHEMA_VERSION;
  if (!Number.isInteger(value) || value < 1) {
    throw new ValidationError('schemaVersion must be a positive integer.');
  }
  return value;
}

function parsePayload(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('payload must be an object.');
  }
  return { ...value };
}

function parseActorId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'string') return parseText(value, 'actorId', { maxLength: 200 });
  if (typeof value === 'object') return value;
  throw new ValidationError('actorId must be a string.');
}

function parseOptionalText(value, field) {
  if (value === undefined || value === null || value === '') return null;
  return parseText(value, field, { maxLength: 300 });
}

function parseOptionalEnum(value, allowed, field) {
  if (value === undefined || value === null || value === '') return null;
  return parseEnum(value, allowed, field);
}

function parseLocation(value) {
  if (value === undefined || value === null) return null;

  // parsePoint already validates [longitude, latitude] order and the numeric
  // ranges; a reversed or out-of-range pair is rejected there with a clear
  // message, so no second ad-hoc check is needed here.
  return parsePoint(value, 'location');
}
