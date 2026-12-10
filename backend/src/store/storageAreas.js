import { HttpError } from '../auth/httpError.js';
import { ValidationError } from '../domain/validation.js';
import { parseStorageAreaName, parseCapacity, validateStorageAreaInput } from '../domain/storageAreas.js';
import { toObjectId } from '../lib/ids.js';

// ADR 0019. Two collections:
//   storageAreas     — organization-owned, company-named, optional capacity
//   hubStorageAreas  — a membership link { hubId, storageAreaId }; a storage area can serve many hubs
export function createStorageAreaStore(db) {
  const areas = db.collection('storageAreas');
  const hubStorageAreas = db.collection('hubStorageAreas');
  const hubs = db.collection('hubs');

  return {
    async create({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const fields = validateStorageAreaInput(input);
      const now = new Date();
      const document = {
        organizationId: organization,
        ...fields,
        createdAt: now,
        updatedAt: now,
      };

      try {
        const { insertedId } = await areas.insertOne(document);
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new HttpError(409, 'STORAGE_AREA_NAME_TAKEN', 'This organization already has that storage area.');
        }
        throw error;
      }
    },

    async list({ organizationId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];

      const rows = await areas.find({ organizationId: organization }).sort({ name: 1 }).toArray();
      if (rows.length === 0) return [];

      // Attach the hubs joined to each storage area so the UI can show membership without
      // a second round trip per storage area.
      const links = await hubStorageAreas
        .find({ organizationId: organization, storageAreaId: { $in: rows.map((row) => row._id) } })
        .toArray();
      const hubIds = [...new Set(links.map((link) => String(link.hubId)))];
      const hubDocs = hubIds.length
        ? await hubs
            .find({ organizationId: organization, _id: { $in: links.map((link) => link.hubId) } })
            .toArray()
        : [];
      const hubById = new Map(hubDocs.map((hub) => [String(hub._id), hub]));

      return rows.map((area) => ({
        ...area,
        hubs: links
          .filter((link) => String(link.storageAreaId) === String(area._id))
          .map((link) => {
            const hub = hubById.get(String(link.hubId));
            return { id: String(link.hubId), name: hub?.name ?? null };
          }),
      }));
    },

    async findById({ organizationId, storageAreaId }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(storageAreaId);
      if (!organization || !id) return null;
      const area = await areas.findOne({ _id: id, organizationId: organization });
      if (!area) return null;

      const links = await hubStorageAreas.find({ organizationId: organization, storageAreaId: id }).toArray();
      const hubDocs = links.length
        ? await hubs
            .find({ organizationId: organization, _id: { $in: links.map((link) => link.hubId) } })
            .toArray()
        : [];
      const hubById = new Map(hubDocs.map((hub) => [String(hub._id), hub]));

      return {
        ...area,
        hubs: links.map((link) => ({
          id: String(link.hubId),
          name: hubById.get(String(link.hubId))?.name ?? null,
        })),
      };
    },

    async rename({ organizationId, storageAreaId, name }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(storageAreaId);
      if (!organization || !id) return null;

      const parsed = parseStorageAreaName(name);
      const updated = await areas.findOneAndUpdate(
        { _id: id, organizationId: organization },
        { $set: { name: parsed, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
      if (!updated) return null;

      // Renaming never rewrites the ledger: movements keep the storage area id.
      return updated;
    },

    async setCapacity({ organizationId, storageAreaId, capacityUnits }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(storageAreaId);
      if (!organization || !id) return null;

      const capacity = parseCapacity(capacityUnits);
      return areas.findOneAndUpdate(
        { _id: id, organizationId: organization },
        { $set: { capacityUnits: capacity, updatedAt: new Date() } },
        { returnDocument: 'after' },
      );
    },

    // Adding a hub to a storage area is idempotent: joining twice is not an error.
    async addHub({ organizationId, storageAreaId, hubId }) {
      const organization = toObjectId(organizationId);
      const area = toObjectId(storageAreaId);
      const hub = toObjectId(hubId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      if (!area) throw new ValidationError('storageAreaId is invalid.');
      if (!hub) throw new ValidationError('hubId is invalid.');

      const [areaExists, hubExists] = await Promise.all([
        areas.findOne({ _id: area, organizationId: organization }),
        hubs.findOne({ _id: hub, organizationId: organization }),
      ]);
      if (!areaExists) throw new HttpError(404, 'STORAGE_AREA_NOT_FOUND', 'Storage area was not found.');
      if (!hubExists) throw new HttpError(404, 'HUB_NOT_FOUND', 'Hub was not found.');

      const now = new Date();
      await hubStorageAreas.updateOne(
        { organizationId: organization, hubId: hub, storageAreaId: area },
        { $setOnInsert: { createdAt: now } },
        { upsert: true },
      );

      return { hubId: hub, storageAreaId: area };
    },

    // Removing a hub from a storage area is refused when the hub still holds stock in
    // that storage area: detaching would orphan the stock and quietly over-report free
    // capacity elsewhere (ADR 0019 §Consequences).
    async removeHub({ organizationId, storageAreaId, hubId, inventory }) {
      const organization = toObjectId(organizationId);
      const area = toObjectId(storageAreaId);
      const hub = toObjectId(hubId);
      if (!organization || !area || !hub) return null;

      const occupancy = inventory
        ? await inventory.storageAreaOccupancy({ organizationId: organization, hubId: hub, storageAreaId: area })
        : 0;
      if (occupancy > 0) {
        throw new HttpError(
          409,
          'STORAGE_AREA_NOT_EMPTY',
          'This hub still holds stock in the storage area. Move or write it off first.',
        );
      }

      const result = await hubStorageAreas.deleteOne({
        organizationId: organization,
        hubId: hub,
        storageAreaId: area,
      });
      return { removed: result.deletedCount > 0 };
    },

    // N6 guard: a database that has not run the migration still holds `zones`.
    // Reading it as an empty storage-area list would look like lost data, so the
    // API reports the state instead. The check is database-wide because the
    // rename is: every organization on that database is affected.
    async legacyState() {
      const names = new Set(
        (await db.listCollections({}, { nameOnly: true }).toArray()).map((row) => row.name),
      );
      const legacyZones = names.has('zones');
      const legacyHubZones = names.has('hubZones');
      if (!legacyZones) return { required: false, legacyZones, legacyHubZones };

      // Cheap probes: only the presence of a document matters, so no counts.
      const probe = { projection: { _id: 1 } };
      if (names.has('storageAreas')) {
        const current = await db.collection('storageAreas').findOne({}, probe);
        if (current) return { required: false, legacyZones, legacyHubZones };
      }

      const legacy = await db.collection('zones').findOne({}, probe);
      return { required: legacy !== null, legacyZones, legacyHubZones };
    },

    async listStorageAreasForHub({ organizationId, hubId }) {
      const organization = toObjectId(organizationId);
      const hub = toObjectId(hubId);
      if (!organization || !hub) return [];

      const links = await hubStorageAreas.find({ organizationId: organization, hubId: hub }).toArray();
      if (links.length === 0) return [];

      return areas
        .find({ organizationId: organization, _id: { $in: links.map((link) => link.storageAreaId) } })
        .sort({ name: 1 })
        .toArray();
    },
  };
}
