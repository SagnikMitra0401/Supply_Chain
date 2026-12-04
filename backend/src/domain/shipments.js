import { parsePoint } from './geo.js';
import { parseReference } from './reference.js';
import {
  ValidationError,
  parseEnum,
  parseOptionalDate,
  parseOptionalId,
  parseText,
} from './validation.js';

export const MODES = Object.freeze(['live', 'simulation']);

export const SHIPMENT_STATUSES = Object.freeze([
  'created',
  'in_transit',
  'delayed',
  'exception',
  'delivered',
  'cancelled',
]);

export const LOCATION_TYPES = Object.freeze([
  'gps',
  'carrier_scan',
  'operator_reported',
  'estimated',
  'simulated',
  'unknown',
]);

export function validateShipmentInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Shipment payload must be an object.');
  }

  const parsedReference = parseReference(input.reference);

  return {
    ...parsedReference,
    mode: parseEnum(input.mode, MODES, 'mode'),
    origin: parsePlace(input.origin, 'origin'),
    destination: parsePlace(input.destination, 'destination'),
    carrierId: parseOptionalId(input.carrierId, 'carrierId'),
    expectedDeliveryAt: parseOptionalDate(input.expectedDeliveryAt, 'expectedDeliveryAt'),
  };
}

function parsePlace(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(`${field} is required.`);
  }

  const point = parsePoint(value.point, `${field}.point`);
  const label =
    value.label === undefined || value.label === null
      ? null
      : parseText(value.label, `${field}.label`, { maxLength: 200 });

  return { point, label };
}
