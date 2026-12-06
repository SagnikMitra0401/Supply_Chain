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

// ADR 0012: a shipment is one transport leg. Existing Phase 1 shipments predate
// the leg kinds, so a missing kind reads as `delivery` (see shipmentKind()).
export const SHIPMENT_KINDS = Object.freeze(['transfer', 'delivery', 'return']);
export const DEFAULT_SHIPMENT_KIND = 'delivery';

export function shipmentKind(shipment) {
  return SHIPMENT_KINDS.includes(shipment?.kind) ? shipment.kind : DEFAULT_SHIPMENT_KIND;
}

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
    kind: parseKind(input.kind),
    orderId: parseOptionalId(input.orderId, 'orderId'),
    fromHubId: parseOptionalId(input.fromHubId, 'fromHubId'),
    toHubId: parseOptionalId(input.toHubId, 'toHubId'),
    origin: parsePlace(input.origin, 'origin'),
    destination: parsePlace(input.destination, 'destination'),
    carrierId: parseOptionalId(input.carrierId, 'carrierId'),
    expectedDeliveryAt: parseOptionalDate(input.expectedDeliveryAt, 'expectedDeliveryAt'),
  };
}

function parseKind(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_SHIPMENT_KIND;
  return parseEnum(value, SHIPMENT_KINDS, 'kind');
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
