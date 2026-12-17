import { HttpError } from '../auth/httpError.js';
import { toObjectId } from '../lib/ids.js';
import { polygonsIntersect } from '../domain/geo.js';
import { ValidationError } from '../domain/validation.js';
import {
  hasNetworkAssignment,
  hubRole,
  validateHubNetworkInput,
  validateNetworkZoneInput,
} from '../domain/network.js';

// ADR 0020: zone hierarchy rules live in one place so HTTP handlers and tests
// cannot drift. Every refusal names the rule that blocked it.
export function createNetworkStore(db) {
  const zones = db.collection('networkZones');
  const hubs = db.collection('hubs');

  return {
    async createZone({ organizationId, input }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');
      const fields = validateNetworkZoneInput(input);
      if (fields.boundary) {
        await assertBoundaryIsFree({ zones, organizationId: organization, boundary: fields.boundary });
      }
      const now = new Date();
      const document = {
        organizationId: organization,
        ...fields,
        createdAt: now,
        updatedAt: now,
      };

      try {
        const { insertedId } = await zones.insertOne(document);
        return { ...document, _id: insertedId };
      } catch (error) {
        if (error?.code === 11000) {
          throw new HttpError(409, 'NETWORK_ZONE_NAME_TAKEN', 'This organization already has a zone with that name.');
        }
        throw error;
      }
    },

    async updateZone({ organizationId, zoneId, input }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(zoneId);
      if (!organization || !id) throw new ValidationError('zoneId is invalid.');

      const fields = validateNetworkZoneInput(input, { partial: true });
      // A partial patch leaves untouched fields undefined. Spreading them into
      // $set would write null over the existing name and extent.
      const update = Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
      );
      if (fields.boundary) {
        await assertBoundaryIsFree({
          zones,
          organizationId: organization,
          boundary: fields.boundary,
          excludeId: id,
        });
      }
      const { matchedCount } = await zones.updateOne(
        { _id: id, organizationId: organization },
        { $set: { ...update, updatedAt: new Date() } },
      );
      if (matchedCount === 0) {
        throw new HttpError(404, 'NETWORK_ZONE_NOT_FOUND', 'Network zone was not found.');
      }
      return zones.findOne({ _id: id, organizationId: organization });
    },

    async listZones({ organizationId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return [];
      return zones.find({ organizationId: organization }).sort({ name: 1 }).toArray();
    },

    // The overview is the single read the UI needs: zones with their major,
    // minor and satellite hubs, plus every hub that is not yet configured.
    async overview({ organizationId }) {
      const organization = toObjectId(organizationId);
      if (!organization) return { zones: [], unassigned: [] };

      const [zoneRows, hubRows] = await Promise.all([
        zones.find({ organizationId: organization }).sort({ name: 1 }).toArray(),
        hubs.find({ organizationId: organization }).sort({ name: 1 }).toArray(),
      ]);

      const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
      const groups = new Map(
        zoneRows.map((zone) => [
          String(zone._id),
          { zone, major: null, minors: [], satellites: [] },
        ]),
      );
      const unassigned = [];

      for (const hub of hubRows) {
        if (!hasNetworkAssignment(hub)) {
          // Predates the hierarchy; the UI shows it so an operator can place it.
          unassigned.push(hub);
          continue;
        }
        const role = hubRole(hub);

        if (role === 'satellite') {
          const parent = hubById.get(String(hub.parentHubId));
          const group = parent?.networkZoneId
            ? groups.get(String(parent.networkZoneId))
            : null;
          if (group) group.satellites.push(hub);
          else unassigned.push(hub);
          continue;
        }

        const group = hub.networkZoneId ? groups.get(String(hub.networkZoneId)) : null;
        if (!group) {
          unassigned.push(hub);
          continue;
        }
        if (role === 'major') group.major = hub;
        else group.minors.push(hub);
      }

      return {
        zones: [...groups.values()].sort((left, right) =>
          left.zone.name.localeCompare(right.zone.name),
        ),
        unassigned,
      };
    },

    async assignHub({ organizationId, hubId, input }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(hubId);
      if (!organization || !id) throw new ValidationError('hubId is invalid.');

      const fields = validateHubNetworkInput(input);
      const hub = await hubs.findOne({ _id: id, organizationId: organization });
      if (!hub) throw new HttpError(404, 'HUB_NOT_FOUND', 'Hub was not found.');

      let networkZoneId = null;
      let parentHubId = null;

      if (fields.role === 'satellite') {
        const parent = await hubs.findOne({
          _id: fields.parentHubId,
          organizationId: organization,
        });
        if (!parent) {
          throw new HttpError(404, 'PARENT_HUB_NOT_FOUND', 'The parent major hub was not found.');
        }
        if (hubRole(parent) !== 'major') {
          throw new HttpError(409, 'PARENT_NOT_MAJOR', 'A satellite hub can only report to a major hub.');
        }
        if (String(parent._id) === String(id)) {
          throw new HttpError(409, 'SATELLITE_PARENT_SELF', 'A hub cannot be its own parent.');
        }
        parentHubId = parent._id;
      } else {
        const zone = await zones.findOne({
          _id: fields.networkZoneId,
          organizationId: organization,
        });
        if (!zone) {
          throw new HttpError(404, 'NETWORK_ZONE_NOT_FOUND', 'Network zone was not found.');
        }
        networkZoneId = zone._id;

        if (fields.role === 'major') {
          const otherMajor = await hubs.findOne({
            organizationId: organization,
            networkZoneId: zone._id,
            networkRole: 'major',
            _id: { $ne: id },
          });
          if (otherMajor) {
            throw new HttpError(
              409,
              'ZONE_MAJOR_TAKEN',
              `${otherMajor.name} is already the major hub for this zone. Demote it to minor before promoting another hub.`,
            );
          }
        } else {
          const major = await hubs.findOne({
            organizationId: organization,
            networkZoneId: zone._id,
            networkRole: 'major',
          });
          if (!major) {
            throw new HttpError(
              409,
              'ZONE_MAJOR_REQUIRED',
              'A zone needs a major hub before minor hubs can be assigned to it.',
            );
          }
        }
      }

      // Leaving the major role must not orphan hubs that depend on the zone's
      // major; promote a replacement first (a temporarily major-less zone is
      // only allowed while it is empty).
      const wasMajor = hubRole(hub) === 'major' && Boolean(hub.networkZoneId);
      const keepsZone =
        fields.role === 'major' &&
        networkZoneId &&
        String(networkZoneId) === String(hub.networkZoneId);
      if (wasMajor && !keepsZone) {
        const dependants = await hubs.countDocuments({
          organizationId: organization,
          networkZoneId: hub.networkZoneId,
          _id: { $ne: id },
          networkRole: { $in: ['minor', 'satellite'] },
        });
        if (dependants > 0) {
          throw new HttpError(
            409,
            'ZONE_MAJOR_REQUIRED',
            'This zone still has minor hubs. Promote a replacement major before moving this hub.',
          );
        }
      }

      const now = new Date();
      const update = {
        networkRole: fields.role,
        networkZoneId,
        parentHubId,
        coverageRadiusKm: fields.coverageRadiusKm,
        // Legacy readers (replenishment, resources) still understand tier.
        tier: fields.role === 'major' ? 'major' : 'local',
        updatedAt: now,
      };

      await hubs.updateOne({ _id: id, organizationId: organization }, { $set: update });
      return hubs.findOne({ _id: id, organizationId: organization });
    },
  };
}

// ADR 0020 §6: two zones that both contain a destination make the plan
// ambiguous, so an overlap is refused when it is written, never discovered at
// dispatch time. A shared edge or point counts as an overlap too.
async function assertBoundaryIsFree({ zones, organizationId, boundary, excludeId = null }) {
  const filter = { organizationId, boundary: { $type: 'object' } };
  if (excludeId) filter._id = { $ne: excludeId };
  const others = await zones.find(filter).toArray();
  const clash = others.find((zone) => polygonsIntersect(boundary, zone.boundary));
  if (clash) {
    throw new HttpError(
      409,
      'ZONE_BOUNDARY_OVERLAP',
      `${clash.name} already covers part of this boundary. Two zones cannot cover the same destination.`,
    );
  }
}
