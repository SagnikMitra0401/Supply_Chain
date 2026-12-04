import { validateHubInput } from '../domain/hubs.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export function createHubStore(db) {
  const hubs = db.collection('hubs');

  return {
    async create({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateHubInput(input);
      const now = new Date();
      const document = {
        organizationId: organization,
        ...fields,
        createdAt: now,
        updatedAt: now,
      };

      const { insertedId } = await hubs.insertOne(document);
      return { ...document, _id: insertedId };
    },

    async list({ organizationId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      return hubs.find({ organizationId: organization }).sort({ name: 1 }).toArray();
    },
  };
}
