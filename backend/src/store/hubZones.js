import { validateZoneInput } from '../domain/hubZones.js';
import { HttpError } from '../auth/httpError.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';

export function createHubZoneStore(db) {
  const zones = db.collection('hubZones');
  const hubs = db.collection('hubs');

  return {
    async create({ organizationId, hubId, input }) {
      const organization = toObjectId(organizationId);
      const hub = toObjectId(hubId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      if (!hub) throw new ValidationError('hubId is invalid.');

      const hubExists = await hubs.findOne({ _id: hub, organizationId: organization });
      if (!hubExists) {
        throw new HttpError(404, 'HUB_NOT_FOUND', 'Hub was not found.');
      }

      const fields = validateZoneInput(input);
      const now = new Date();
      const document = {
        organizationId: organization,
        hubId: hub,
        ...fields,
        createdAt: now,
        updatedAt: now,
      };

      try {
        const { insertedId } = await zones.insertOne(document);
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new HttpError(409, 'HUB_ZONE_TAKEN', 'This hub already has a zone with that name.');
        }
        throw error;
      }
    },

    async list({ organizationId, hubId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];

      const filter = { organizationId: organization };
      if (hubId !== undefined && hubId !== null) {
        const hub = toObjectId(hubId);
        if (!hub) return [];
        filter.hubId = hub;
      }

      return zones.find(filter).sort({ name: 1 }).toArray();
    },

    async findById({ organizationId, zoneId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(zoneId);
      if (!organization || !id) return null;
      return zones.findOne({ _id: id, organizationId: organization });
    },
  };
}
