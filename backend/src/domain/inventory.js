import { ValidationError, parseEnum, parseOptionalId, parseRequiredId } from './validation.js';
import { MODES } from './shipments.js';

// ADR 0011: the movement vocabulary is the whole ledger. A new stock change is a
// new movement type, never an editable counter.
export const MOVEMENT_TYPES = Object.freeze([
  'receipt',
  'reservation',
  'reservation_release',
  'allocation',
  'transfer_out',
  'transfer_in',
  'dispatch',
  'return_quarantine',
  'return_restock',
  'write_off',
]);

// The sign a type contributes to availability. `reserved` follows the fold in
// stockFold.js, not this table; see that file for why an allocation is neutral.
export const MOVEMENT_DIRECTION = Object.freeze({
  receipt: 1,
  transfer_in: 1,
  return_restock: 1,
  reservation: -1,
  reservation_release: 1,
  allocation: -1,
  transfer_out: -1,
  dispatch: -1,
  return_quarantine: -1,
  write_off: -1,
});

export const ON_HAND_TYPES = Object.freeze([
  'receipt',
  'transfer_in',
  'return_restock',
  'dispatch',
  'transfer_out',
  'write_off',
]);

export const WRITE_OFF_REASONS = Object.freeze(['expired', 'damaged', 'obsolete']);

export function directionFor(type) {
  return MOVEMENT_DIRECTION[type] ?? null;
}

// ADR 0019: a movement references a storageAreaId, never a storage area name, so an area can be
// renamed without rewriting the ledger.
export function validateMovementInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Movement payload must be an object.');
  }

  const type = parseEnum(input.type, MOVEMENT_TYPES, 'type');
  const occurredAt = toDate(input.occurredAt, 'occurredAt') ?? new Date();

  return {
    organizationId: parseRequiredId(input.organizationId, 'organizationId'),
    mode: parseEnum(input.mode, MODES, 'mode'),
    hubId: parseRequiredId(input.hubId, 'hubId'),
    storageAreaId: parseRequiredId(input.storageAreaId, 'storageAreaId'),
    productId: parseRequiredId(input.productId, 'productId'),
    batchId: parseRequiredId(input.batchId, 'batchId'),
    type,
    quantity: parseQuantity(input.quantity, 'quantity'),
    reason: type === 'write_off' ? parseEnum(input.reason, WRITE_OFF_REASONS, 'reason') : null,
    refType: parseOptionalText(input.refType, 'refType', { maxLength: 40 }),
    refId: parseOptionalId(input.refId, 'refId'),
    actorId: parseOptionalId(input.actorId, 'actorId'),
    correlationId: parseOptionalText(input.correlationId, 'correlationId', { maxLength: 200 }),
    occurredAt,
    effectiveAt: toDate(input.effectiveAt, 'effectiveAt') ?? occurredAt,
  };
}

export function validateReceiptInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Receipt payload must be an object.');
  }

  return {
    mode: parseMode(input.mode),
    hubId: parseRequiredId(input.hubId, 'hubId'),
    storageAreaId: parseRequiredId(input.storageAreaId, 'storageAreaId'),
    productId: parseRequiredId(input.productId, 'productId'),
    quantity: parseQuantity(input.quantity, 'quantity'),
    lotCode: parseOptionalText(input.lotCode, 'lotCode', { maxLength: 100 }),
    serialCode: parseOptionalText(input.serialCode, 'serialCode', { maxLength: 100 }),
    expiryAt: toDate(input.expiryAt, 'expiryAt'),
  };
}

export function validateWriteOffInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Write-off payload must be an object.');
  }

  return {
    mode: parseMode(input.mode),
    batchId: parseRequiredId(input.batchId, 'batchId'),
    quantity: parseQuantity(input.quantity, 'quantity'),
    reason: parseEnum(input.reason, WRITE_OFF_REASONS, 'reason'),
  };
}

export function parseMode(value) {
  if (value === undefined || value === null || value === '') return 'live';
  return parseEnum(value, MODES, 'mode');
}

function parseQuantity(value, field) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError(`${field} must be a positive integer.`);
  }
  return value;
}

function parseOptionalText(value, field, { maxLength = 200 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError(`${field} must be a string.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters.`);
  }
  return trimmed.length === 0 ? null : trimmed;
}

function toDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' && !(value instanceof Date)) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  return date;
}
