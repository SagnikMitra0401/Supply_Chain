import { toObjectId } from '../lib/ids.js';

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
    this.code = 'INVALID_INPUT';
    this.expose = true;
  }
}

export function parseText(value, field, { maxLength = 200 } = {}) {
  if (typeof value !== 'string') {
    throw new ValidationError(`${field} must be a string.`);
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new ValidationError(`${field} is required.`);
  }
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters.`);
  }
  if (hasControlCharacters(trimmed)) {
    throw new ValidationError(`${field} contains unsupported characters.`);
  }

  return trimmed;
}

export function hasControlCharacters(value) {
  for (const character of value) {
    const code = character.codePointAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function parseEnum(value, allowed, field) {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new ValidationError(`${field} must be one of ${allowed.join(', ')}.`);
  }
  return value;
}

export function parseOptionalDate(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new ValidationError(`${field} must be an ISO 8601 string.`);
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  return date;
}

export function parseOptionalText(value, field, { maxLength = 200 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  return parseText(value, field, { maxLength });
}

export function parseOptionalId(value, field) {
  if (value === undefined || value === null || value === '') return null;
  const id = toObjectId(value);
  if (!id) {
    throw new ValidationError(`${field} must be a valid identifier.`);
  }
  return id;
}

export function parseRequiredId(value, field) {
  if (value === undefined || value === null || value === '') {
    throw new ValidationError(`${field} is required.`);
  }

  const id = toObjectId(value);
  if (!id) {
    throw new ValidationError(`${field} must be a valid identifier.`);
  }
  return id;
}
