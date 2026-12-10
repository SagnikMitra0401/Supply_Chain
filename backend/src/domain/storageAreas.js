import { ValidationError, parseText } from './validation.js';

// ADR 0019: a storage area is organization-owned and named by the company. There is no
// fixed vocabulary — ambient/cold/hazardous are conventions, not constraints.
//
// Capacity is optional. `null` means an uncapped area (a yard, a staging bay, a
// cage): the pooled capacity check is skipped and the UI must say "uncapped"
// instead of implying a limit that does not exist (ADR 0014 still governs the
// storage areas that DO set a capacity).
export const MAX_ZONE_NAME = 40;

export function validateStorageAreaInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Zone payload must be an object.');
  }

  return {
    name: parseStorageAreaName(input.name),
    capacityUnits: parseCapacity(input.capacityUnits),
  };
}

export function parseStorageAreaName(value) {
  const name = parseText(value, 'name', { maxLength: MAX_ZONE_NAME }).trim();
  if (name.length === 0) throw new ValidationError('name is required.');
  return name;
}

export function parseCapacity(value) {
  if (value === undefined || value === null || value === '') return null;
  if (!Number.isInteger(value) || value <= 0) {
    throw new ValidationError('capacityUnits must be a positive integer or null for uncapped.');
  }
  return value;
}
