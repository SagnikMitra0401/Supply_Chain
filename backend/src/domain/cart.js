import { ValidationError } from './validation.js';
import { toObjectId } from '../lib/ids.js';

// C7: the cart is a server-side draft. One cart per customer account and mode,
// replaced as a whole so a client can never send half an update.
export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 10_000;

export function validateCartLines(value) {
  if (!Array.isArray(value)) {
    throw new ValidationError('lines must be an array.');
  }
  if (value.length > MAX_CART_LINES) {
    throw new ValidationError(`A cart holds at most ${MAX_CART_LINES} lines.`);
  }

  const seen = new Set();
  return value.map((line, index) => {
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      throw new ValidationError(`lines[${index}] must be an object.`);
    }
    const productId = toObjectId(line.productId);
    if (!productId) {
      throw new ValidationError(`lines[${index}].productId must be a valid identifier.`);
    }
    if (seen.has(String(productId))) {
      throw new ValidationError('A product can appear only once in the cart.');
    }
    seen.add(String(productId));

    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new ValidationError(`lines[${index}].quantity must be a positive whole number.`);
    }
    if (line.quantity > MAX_LINE_QUANTITY) {
      throw new ValidationError(
        `lines[${index}].quantity must be at most ${MAX_LINE_QUANTITY}.`,
      );
    }

    return { productId, quantity: line.quantity };
  });
}

// The version is the whole concurrency control: a client that sends the version
// it last read either replaces that exact cart or is told it is stale.
export function parseCartVersion(value) {
  if (value === undefined || value === null || value === '') return 0;
  if (!Number.isInteger(value) || value < 0) {
    throw new ValidationError('version must be a whole number of zero or more.');
  }
  return value;
}
