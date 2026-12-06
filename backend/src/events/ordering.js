import { ValidationError } from '../domain/validation.js';
import { SHIPMENT_STATUSES } from '../domain/shipments.js';

const TERMINAL_STATUSES = Object.freeze(['delivered', 'cancelled']);
const TERMINAL_SET = new Set(TERMINAL_STATUSES);

export function isTerminalShipmentStatus(status) {
  return TERMINAL_SET.has(status);
}

export function shouldApplyStatusChange({
  currentStatus,
  incomingStatus,
  incomingOccurredAt,
  lastAppliedOccurredAt = null,
}) {
  if (incomingStatus === undefined || incomingStatus === null) {
    throw new ValidationError('incomingStatus is required.');
  }
  if (!SHIPMENT_STATUSES.includes(incomingStatus)) {
    throw new ValidationError(`incomingStatus must be one of ${SHIPMENT_STATUSES.join(', ')}.`);
  }

  const incomingAt = toTime(incomingOccurredAt, 'incomingOccurredAt');
  if (incomingAt === null) {
    throw new ValidationError('incomingOccurredAt must be a valid date.');
  }

  if (isTerminalShipmentStatus(currentStatus)) {
    return { apply: false, reason: 'terminal_state' };
  }

  const lastApplied = toTime(lastAppliedOccurredAt, 'lastAppliedOccurredAt');
  if (lastApplied !== null && incomingAt < lastApplied) {
    return { apply: false, reason: 'stale_event' };
  }

  return { apply: true, reason: 'applied' };
}

function toTime(value, field) {
  if (value === undefined || value === null) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be a valid date.`);
  }
  return date.getTime();
}
