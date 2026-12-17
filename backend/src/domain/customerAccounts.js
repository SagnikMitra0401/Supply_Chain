import { parseDestination } from './orders.js';
import { ValidationError, parseEnum, parseText } from './validation.js';

// ADR 0023: a customer account is the organization-side record a portal user is
// scoped to. It is never an operator identity: it holds no permissions and is
// only ever read through its membership.
export const CUSTOMER_ACCOUNT_STATUSES = ['active', 'suspended'];
export const MAX_CONTACTS = 5;

export function validateCustomerAccountInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Customer account payload must be an object.');
  }

  const code = parseText(input.code, 'code', { maxLength: 32 });
  const name = parseText(input.name, 'name', { maxLength: 120 });

  return {
    code,
    codeNormalized: code.toUpperCase(),
    name,
    contacts: parseContacts(input.contacts ?? []),
    defaultDestination:
      input.defaultDestination === null || input.defaultDestination === undefined
        ? null
        : parseDestination(input.defaultDestination),
    status:
      input.status === undefined || input.status === null || input.status === ''
        ? 'active'
        : parseEnum(input.status, CUSTOMER_ACCOUNT_STATUSES, 'status'),
  };
}

export function validateCustomerAccountPatch(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Customer account payload must be an object.');
  }

  const patch = {};
  if (input.name !== undefined) patch.name = parseText(input.name, 'name', { maxLength: 120 });
  if (input.contacts !== undefined) patch.contacts = parseContacts(input.contacts);
  if (input.defaultDestination !== undefined) {
    patch.defaultDestination =
      input.defaultDestination === null ? null : parseDestination(input.defaultDestination);
  }
  if (input.status !== undefined) {
    patch.status = parseEnum(input.status, CUSTOMER_ACCOUNT_STATUSES, 'status');
  }

  if (Object.keys(patch).length === 0) {
    throw new ValidationError('Nothing to update.');
  }
  return patch;
}

function parseContacts(value) {
  if (!Array.isArray(value)) {
    throw new ValidationError('contacts must be an array.');
  }
  if (value.length > MAX_CONTACTS) {
    throw new ValidationError(`contacts must contain at most ${MAX_CONTACTS} entries.`);
  }

  return value.map((contact, index) => {
    if (!contact || typeof contact !== 'object' || Array.isArray(contact)) {
      throw new ValidationError(`contacts[${index}] must be an object.`);
    }
    const email = contact.email === undefined || contact.email === null || contact.email === ''
      ? null
      : parseText(contact.email, `contacts[${index}].email`, { maxLength: 200 }).toLowerCase();
    if (email && !email.includes('@')) {
      throw new ValidationError(`contacts[${index}].email must be an email address.`);
    }
    const phone = contact.phone === undefined || contact.phone === null || contact.phone === ''
      ? null
      : parseText(contact.phone, `contacts[${index}].phone`, { maxLength: 40 });

    return {
      name: parseText(contact.name, `contacts[${index}].name`, { maxLength: 120 }),
      email,
      phone,
    };
  });
}
