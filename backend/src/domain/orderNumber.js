import { ValidationError } from './validation.js';

// C11: the customer-facing order number. The year and a per-organization
// sequence keep it readable on a phone, and six digits leave room for 999,999
// orders in one year. It is separate from `_id` (internal) and `reference`
// (the operator's unique reference).
export function formatOrderNumber({ year, sequence }) {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) {
    throw new ValidationError('Order number year is out of range.');
  }
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999999) {
    throw new ValidationError('Order number sequence is out of range.');
  }
  return `ORD-${year}-${String(sequence).padStart(6, '0')}`;
}
