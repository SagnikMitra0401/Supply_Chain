import { ValidationError, parseText } from './validation.js';

// ADR 0014: capacity is pooled per zone across every product stored there.
// A zone name identifies a storage condition, not a product.
export const ZONE_NAMES = Object.freeze(['ambient', 'cold', 'hazardous']);

export function validateZoneInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Hub zone payload must be an object.');
  }

  const capacityUnits = parseCapacity(input.capacityUnits);

  return {
    name: parseText(input.name, 'name', { maxLength: 40 }).toLowerCase(),
    capacityUnits,
  };
}

function parseCapacity(value) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError('capacityUnits must be a positive integer.');
  }
  return value;
}
