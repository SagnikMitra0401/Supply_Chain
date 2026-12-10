import {
  ValidationError,
  parseEnum,
  parseOptionalId,
  parseOptionalText,
  parseText,
} from './validation.js';

// ADR 0021: transport services are an organization-owned catalogue. Orders
// pick a service level; a service pins the transit time and the per-leg
// capacity used when one shipment has to be split across vehicles.
export const TRANSPORT_MODES = Object.freeze(['road', 'rail', 'air', 'sea']);
export const SERVICE_LEVELS = Object.freeze(['standard', 'express', 'scheduled']);
export const DEFAULT_SERVICE_LEVEL = 'standard';

export function validateTransportServiceInput(input = {}, { partial = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Transport service payload must be an object.');
  }

  const code =
    partial && input.code === undefined
      ? undefined
      : parseText(input.code, 'code', { maxLength: 24 }).toUpperCase();
  if (code !== undefined && !/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(code)) {
    throw new ValidationError('code must use letters, numbers and dashes, starting with a letter or number.');
  }

  const name =
    partial && input.name === undefined
      ? undefined
      : parseText(input.name, 'name', { maxLength: 120 });
  const mode = partial && input.mode === undefined ? undefined : parseEnum(input.mode, TRANSPORT_MODES, 'mode');
  const serviceLevel =
    partial && input.serviceLevel === undefined
      ? undefined
      : parseEnum(input.serviceLevel ?? DEFAULT_SERVICE_LEVEL, SERVICE_LEVELS, 'serviceLevel');
  const transitHours =
    partial && input.transitHours === undefined
      ? undefined
      : parseTransitHours(input.transitHours);
  const capacityUnits =
    input.capacityUnits === undefined || input.capacityUnits === null || input.capacityUnits === ''
      ? partial
        ? undefined
        : null
      : parseCapacity(input.capacityUnits);
  const active = input.active === undefined ? (partial ? undefined : true) : Boolean(input.active);
  const notes =
    input.notes === undefined
      ? partial
        ? undefined
        : null
      : parseOptionalText(input.notes, 'notes', { maxLength: 300 });

  if (!partial) {
    if (code === undefined || name === undefined) {
      throw new ValidationError('code and name are required.');
    }
    if (mode === undefined || transitHours === undefined) {
      throw new ValidationError('mode and transitHours are required.');
    }
  }

  if (partial) {
    const provided = [code, name, mode, serviceLevel, transitHours, capacityUnits, active, notes];
    if (provided.every((value) => value === undefined)) {
      throw new ValidationError('Provide at least one field to update.');
    }
  }

  return { code, name, mode, serviceLevel, transitHours, capacityUnits, active, notes };
}

export function validateOrderTransport(input = {}) {
  const serviceLevel =
    input.serviceLevel === undefined || input.serviceLevel === null || input.serviceLevel === ''
      ? null
      : parseEnum(input.serviceLevel, SERVICE_LEVELS, 'serviceLevel');
  const transportServiceId = parseOptionalId(input.transportServiceId, 'transportServiceId');
  return { serviceLevel, transportServiceId };
}

function parseTransitHours(value) {
  const number = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(number) || number <= 0 || number > 720) {
    throw new ValidationError('transitHours must be between 0 and 720 hours.');
  }
  return Number(number.toFixed(2));
}

function parseCapacity(value) {
  const number = typeof value === 'string' ? Number(value) : value;
  if (!Number.isInteger(number) || number <= 0 || number > 1_000_000) {
    throw new ValidationError('capacityUnits must be a positive whole number.');
  }
  return number;
}
