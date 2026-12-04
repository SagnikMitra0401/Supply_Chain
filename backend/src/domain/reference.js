import { ValidationError, hasControlCharacters } from './validation.js';

const MAX_REFERENCE_LENGTH = 64;

export function normalizeReference(reference) {
  return reference.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function parseReference(value) {
  if (typeof value !== 'string') {
    throw new ValidationError('reference is required.');
  }

  const reference = value.trim();
  if (reference.length === 0) {
    throw new ValidationError('reference is required.');
  }
  if (reference.length > MAX_REFERENCE_LENGTH) {
    throw new ValidationError(`reference must be at most ${MAX_REFERENCE_LENGTH} characters.`);
  }
  if (hasControlCharacters(reference)) {
    throw new ValidationError('reference contains unsupported characters.');
  }

  return { reference, referenceNormalized: normalizeReference(reference) };
}
