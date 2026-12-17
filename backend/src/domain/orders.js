import { parsePoint } from './geo.js';
import { normalizeReference, parseReference } from './reference.js';
import { validateOrderTransport } from './transport.js';
import {
  ValidationError,
  parseEnum,
  parseOptionalDate,
  parseOptionalText,
  parseRequiredId,
} from './validation.js';

export const RESERVATION_TTL_MS = 15 * 60 * 1000;

export function validateOrderInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Order payload must be an object.');
  }

  const { reference } = parseReference(input.reference);
  const destination = parseDestination(input.destination);
  const requestedDeliveryFrom = parseOptionalDate(
    input.requestedDeliveryFrom,
    'requestedDeliveryFrom',
  );
  const requestedDeliveryTo = parseOptionalDate(input.requestedDeliveryTo, 'requestedDeliveryTo');

  if (
    requestedDeliveryFrom &&
    requestedDeliveryTo &&
    requestedDeliveryFrom.getTime() > requestedDeliveryTo.getTime()
  ) {
    throw new ValidationError('requestedDeliveryFrom must not be after requestedDeliveryTo.');
  }

  const lines = parseOrderLines(input.lines);
  const transport = validateOrderTransport(input);
  const mode = input.mode === undefined || input.mode === null || input.mode === ''
    ? 'live'
    : parseEnum(input.mode, ['live', 'simulation'], 'mode');

  return {
    reference,
    referenceNormalized: normalizeReference(reference),
    destination,
    requestedDeliveryFrom,
    requestedDeliveryTo,
    mode,
    lines,
    serviceLevel: transport.serviceLevel,
    transportServiceId: transport.transportServiceId,
    // ADR 0023: a customer's own purchase-order reference. Optional, and never
    // used as the organization-unique order reference.
    customerReference: parseOptionalText(input.customerReference, 'customerReference', {
      maxLength: 64,
    }),
  };
}

export function parseDestination(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError('destination is required.');
  }

  const point = parsePoint(value.point ?? value, 'destination.point');
  const label = parseOptionalText(value.label, 'destination.label', { maxLength: 200 });

  return { point, label };
}

export function parseOrderLines(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ValidationError('lines must contain at least one product line.');
  }
  if (value.length > 50) {
    throw new ValidationError('lines must contain at most 50 product lines.');
  }

  return value.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      throw new ValidationError(`lines[${index}] must be an object.`);
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new ValidationError(`lines[${index}].quantity must be a positive integer.`);
    }

    return {
      productId: parseRequiredId(line.productId, `lines[${index}].productId`),
      quantity: line.quantity,
    };
  });
}

export function orderStatusAfterAllocation({ requested, allocated }) {
  if (allocated === 0) return 'placed';
  if (allocated < requested) return 'partially_allocated';
  return 'allocated';
}

export function isTerminalOrderStatus(status) {
  return status === 'fulfilled' || status === 'cancelled' || status === 'closed';
}
