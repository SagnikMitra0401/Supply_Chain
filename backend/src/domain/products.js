import { ValidationError, parseEnum, parseOptionalId, parseText } from './validation.js';

// C7: the unit is the measure a cart line is sold in. A quantity is always a
// whole number of these units, so weight and length stay countable for the ledger.
export const PRODUCT_UNITS = Object.freeze([
  'each',
  'kg',
  'litre',
  'case',
  'metre',
  'square_metre',
]);
export const PRODUCT_STATUSES = Object.freeze(['active', 'inactive']);
export const DEFAULT_SHELF_LIFE_BUFFER = 0.2;

// ADR 0019: a product no longer names a storage area from a fixed list. It may declare a
// default storage area (resolved per organization at creation time); the area actually
// used is still chosen per receipt, because a company may store the same product
// in different areas.
export function validateProductInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Product payload must be an object.');
  }

  return {
    sku: parseSku(input.sku),
    name: parseText(input.name, 'name', { maxLength: 120 }),
    categoryId: parseOptionalId(input.categoryId, 'categoryId'),
    unit: parseEnum(input.unit, PRODUCT_UNITS, 'unit'),
    defaultZoneId: parseOptionalId(input.defaultZoneId, 'defaultZoneId'),
    shelfLifeDays: parseShelfLifeDays(input.shelfLifeDays),
    shelfLifeBufferRatio: parseBufferRatio(input.shelfLifeBufferRatio),
    // N7b: the initial low-stock policy. Null means the product never asks for
    // replenishment. ADR 0013's per-hub point can layer on top later.
    reorderPointUnits: parseReorderPoint(input.reorderPointUnits),
    serialised: parseBoolean(input.serialised, false),
    status: parseOptionalStatus(input.status),
  };
}

// SKU is the operator-facing identity, so it is normalized the same way a
// shipment reference is: trim, collapse spaces, uppercase (ADR 0010 precedent).
export function validateCategoryInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Category payload must be an object.');
  }

  return {
    name: parseText(input.name, 'name', { maxLength: 80 }),
    parentCategoryId: parseOptionalId(input.parentCategoryId, 'parentCategoryId'),
  };
}

export function parseSku(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('sku must be a string.');
  }
  const normalized = value.trim().replace(/\s+/g, ' ').toUpperCase();
  if (normalized.length === 0) throw new ValidationError('sku is required.');
  if (normalized.length > 40) throw new ValidationError('sku must be at most 40 characters.');
  return normalized;
}

function parseShelfLifeDays(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError('shelfLifeDays must be a positive integer or null.');
  }
  return value;
}

function parseBufferRatio(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_SHELF_LIFE_BUFFER;
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value > 1) {
    throw new ValidationError('shelfLifeBufferRatio must be a number between 0 and 1.');
  }
  return value;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') {
    throw new ValidationError('serialised must be true or false.');
  }
  return value;
}

function parseReorderPoint(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = typeof value === 'string' ? Number(value) : value;
  if (!Number.isInteger(number) || number <= 0) {
    throw new ValidationError('reorderPointUnits must be a positive integer or null.');
  }
  return number;
}

function parseOptionalStatus(value) {
  if (value === undefined || value === null || value === '') return 'active';
  return parseEnum(value, PRODUCT_STATUSES, 'status');
}
