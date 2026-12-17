import { parsePoint } from './geo.js';
import { ValidationError, parseOptionalText, parseText } from './validation.js';

// C9: a customer account keeps a short list of delivery sites. Every address is
// a real point the planner can use, so the promise and the allocation follow the
// site the customer picked, not one fixed account default.
export const MAX_ADDRESSES = 20;

export function validateAddressInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Address payload must be an object.');
  }

  return {
    label: parseText(input.label, 'label', { maxLength: 80 }),
    point: parsePoint(input.point, 'point'),
    contactName: parseOptionalText(input.contactName, 'contactName', { maxLength: 120 }),
    contactPhone: parseOptionalText(input.contactPhone, 'contactPhone', { maxLength: 40 }),
  };
}
