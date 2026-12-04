import { SHIPMENT_STATUSES } from './shipments.js';
import { ValidationError, parseEnum, parseOptionalText } from './validation.js';

export const STATUS_TRANSITIONS = Object.freeze({
  created: Object.freeze(['in_transit', 'cancelled']),
  in_transit: Object.freeze(['delayed', 'exception', 'delivered', 'cancelled']),
  delayed: Object.freeze(['in_transit', 'exception', 'delivered', 'cancelled']),
  exception: Object.freeze(['in_transit', 'delivered', 'cancelled']),
  delivered: Object.freeze([]),
  cancelled: Object.freeze([]),
});

export function allowedNextStatuses(status) {
  return [...(STATUS_TRANSITIONS[status] ?? [])];
}

export function canTransition(fromStatus, toStatus) {
  return allowedNextStatuses(fromStatus).includes(toStatus);
}

export function parseStatusChange(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Status change payload must be an object.');
  }

  return {
    status: parseEnum(input.status, SHIPMENT_STATUSES, 'status'),
    note: parseOptionalText(input.note, 'note', { maxLength: 500 }),
  };
}
