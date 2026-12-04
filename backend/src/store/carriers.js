import { validateCarrierInput } from '../domain/carriers.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export function createCarrierStore(db) {
  const carriers = db.collection('carriers');

  return {
    async create({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateCarrierInput(input);
      const now = new Date();
      const document = {
        organizationId: organization,
        ...fields,
        createdAt: now,
        updatedAt: now,
      };

      const { insertedId } = await carriers.insertOne(document);
      return { ...document, _id: insertedId };
    },

    async list({ organizationId, limit = 100 }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];

      const capped = Math.min(Math.max(Number(limit) || 100, 1), 200);
      return carriers
        .find({ organizationId: organization })
        .sort({ name: 1 })
        .limit(capped)
        .toArray();
    },
  };
}
