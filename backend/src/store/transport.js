import { HttpError } from '../auth/httpError.js';
import { toObjectId } from '../lib/ids.js';
import { ValidationError } from '../domain/validation.js';
import { validateTransportServiceInput } from '../domain/transport.js';

export function createTransportStore(db) {
  const services = db.collection('transportServices');

  return {
    async create({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      const fields = validateTransportServiceInput(input);
      const now = new Date();
      const document = { organizationId: organization, ...fields, createdAt: now, updatedAt: now };

      try {
        const { insertedId } = await services.insertOne(document);
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new HttpError(409, 'TRANSPORT_CODE_TAKEN', 'This organization already has a service with that code.');
        }
        throw error;
      }
    },

    async list({ organizationId, includeInactive = false }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      const query = { organizationId: organization };
      if (!includeInactive) query.active = { $ne: false };
      return services.find(query).sort({ serviceLevel: 1, code: 1 }).toArray();
    },

    async findById({ organizationId, serviceId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(serviceId);
      if (!organization || !id) return null;
      return services.findOne({ _id: id, organizationId: organization });
    },

    async update({ organizationId, serviceId, input }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(serviceId);
      if (!organization || !id) throw new ValidationError('transportServiceId is invalid.');

      const fields = validateTransportServiceInput(input, { partial: true });
      const { matchedCount } = await services.updateOne(
        { _id: id, organizationId: organization },
        { $set: { ...fields, updatedAt: new Date() } },
      );
      if (matchedCount === 0) {
        throw new HttpError(404, 'TRANSPORT_SERVICE_NOT_FOUND', 'Transport service was not found.');
      }
      return services.findOne({ _id: id, organizationId: organization });
    },
  };
}
