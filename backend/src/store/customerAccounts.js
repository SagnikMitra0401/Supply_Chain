import { HttpError } from '../auth/httpError.js';
import {
  validateCustomerAccountInput,
  validateCustomerAccountPatch,
} from '../domain/customerAccounts.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export function createCustomerAccountStore(db) {
  const accounts = db.collection('customerAccounts');

  return {
    async create({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateCustomerAccountInput(input);
      const now = new Date();
      const document = { organizationId: organization, ...fields, createdAt: now, updatedAt: now };

      try {
        const { insertedId } = await accounts.insertOne(document);
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new HttpError(
            409,
            'CUSTOMER_CODE_TAKEN',
            'This organization already has a customer with that code.',
          );
        }
        throw error;
      }
    },

    async list({ organizationId, limit = 200 }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      const capped = Math.min(Math.max(Number(limit) || 200, 1), 500);
      return accounts
        .find({ organizationId: organization })
        .sort({ name: 1 })
        .limit(capped)
        .toArray();
    },

    async findById({ organizationId, customerAccountId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(customerAccountId);
      if (!organization || !id) return null;
      return accounts.findOne({ _id: id, organizationId: organization });
    },

    async update({ organizationId, customerAccountId, input }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(customerAccountId);
      if (!organization || !id) throw new ValidationError('customerAccountId is invalid.');

      const patch = validateCustomerAccountPatch(input);
      const result = await accounts.findOneAndUpdate(
        { _id: id, organizationId: organization },
        { $set: { ...patch, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
      if (!result) {
        throw new HttpError(404, 'CUSTOMER_NOT_FOUND', 'Customer account was not found.');
      }
      return result;
    },
  };
}
