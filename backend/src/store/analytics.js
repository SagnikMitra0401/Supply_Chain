import { analyticsWindow, countsByStatus, fillThroughputDays } from '../domain/analyticsWindow.js';
import { SHIPMENT_STATUSES } from '../domain/shipments.js';
import {
  hubToHubVolumeByPair,
  satelliteExceptionsByHub,
  shipmentCountsByStatus,
  shipmentThroughputByDay,
} from '../analytics/pipelines.js';
import { toObjectId } from '../lib/ids.js';

export function createAnalyticsStore(db, { now = () => new Date() } = {}) {
  const shipments = db.collection('shipments');
  const hubs = db.collection('hubs');
  const networkZones = db.collection('networkZones');

  return {
    // FR-AN-06: both charts read their numbers from a named pipeline; the
    // window, mode and pipeline name travel with the result so the UI can show
    // where a chart came from.
    async overview({ organizationId, filters }) {
      const organization = toObjectId(organizationId);
      const at = now();
      const window = analyticsWindow({
        days: filters.days,
        timeZone: filters.timeZone,
        now: at,
      });

      if (!organization) return { rows: [], window, now: at };

      const rows = await shipments
        .aggregate(
          shipmentCountsByStatus({
            organizationId: organization,
            mode: filters.mode,
            carrierId: filters.carrierId,
            from: window.matchFrom,
            to: window.matchTo,
          }),
          { allowDiskUse: false },
        )
        .toArray();

      return {
        rows: countsByStatus(rows, SHIPMENT_STATUSES),
        window,
        now: at,
      };
    },

    async throughput({ organizationId, filters }) {
      const organization = toObjectId(organizationId);
      const at = now();
      const window = analyticsWindow({
        days: filters.days,
        timeZone: filters.timeZone,
        now: at,
      });

      if (!organization) return { days: emptyDays(window.dayKeys), window, now: at };

      const rows = await shipments
        .aggregate(
          shipmentThroughputByDay({
            organizationId: organization,
            mode: filters.mode,
            carrierId: filters.carrierId,
            from: window.matchFrom,
            to: window.matchTo,
            timeZone: filters.timeZone,
          }),
          { allowDiskUse: false },
        )
        .toArray();

      return {
        days: fillThroughputDays(rows, window.dayKeys),
        window,
        now: at,
      };
    },

    // N7: hub-to-hub volume plus the two coverage gaps an operator can act on.
    // A gap is a fact about the network, not a shipment, so it is counted over
    // every hub and zone of the organization, not over the window.
    async network({ organizationId, filters }) {
      const organization = toObjectId(organizationId);
      const at = now();
      const window = analyticsWindow({
        days: filters.days,
        timeZone: filters.timeZone,
        now: at,
      });

      if (!organization) {
        return { pairs: [], satellites: [], coverage: emptyCoverage(), window, now: at };
      }

      const [pairs, hubsWithoutZone, zoneRows, majorRows, hubRows] = await Promise.all([
        shipments
          .aggregate(
            hubToHubVolumeByPair({
              organizationId: organization,
              mode: filters.mode,
              carrierId: filters.carrierId,
              from: window.matchFrom,
              to: window.matchTo,
            }),
            { allowDiskUse: false },
          )
          .toArray(),
        // A satellite inherits its zone from its parent major, so it is not a
        // hub without a zone; it has its own gap (hubsWithoutParent) instead.
        hubs.countDocuments({
          organizationId: organization,
          networkRole: { $ne: 'satellite' },
          $or: [{ networkZoneId: null }, { networkZoneId: { $exists: false } }],
        }),
        networkZones.find({ organizationId: organization }, { projection: { _id: 1 } }).toArray(),
        hubs
          .find(
            {
              organizationId: organization,
              networkRole: 'major',
              networkZoneId: { $ne: null },
            },
            { projection: { networkZoneId: 1 } },
          )
          .toArray(),
        hubs
          .find(
            { organizationId: organization },
            {
              projection: {
                name: 1,
                networkRole: 1,
                networkZoneId: 1,
                parentHubId: 1,
              },
            },
          )
          .toArray(),
      ]);

      const zonesWithMajor = new Set(majorRows.map((row) => String(row.networkZoneId)));
      const zonesWithoutMajor = zoneRows.filter(
        (zone) => !zonesWithMajor.has(String(zone._id)),
      ).length;

      // N7c: one group per satellite with its parent major. A satellite whose
      // parent is missing or no longer a major is a coverage gap, not a crash.
      const hubById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
      const satelliteRows = hubRows.filter((hub) => hub.networkRole === 'satellite');
      const groups = new Map(
        satelliteRows.map((hub) => [
          String(hub._id),
          {
            satelliteHubId: String(hub._id),
            satelliteHubName: hub.name ?? null,
            parentHubId: null,
            parentHubName: null,
            exceptionCount: 0,
            delayedCount: 0,
          },
        ]),
      );

      let hubsWithoutParent = 0;
      for (const hub of satelliteRows) {
        const group = groups.get(String(hub._id));
        const parent = hub.parentHubId ? hubById.get(String(hub.parentHubId)) : null;
        if (!parent || parent.networkRole !== 'major') {
          hubsWithoutParent += 1;
          continue;
        }
        group.parentHubId = String(parent._id);
        group.parentHubName = parent.name ?? null;
      }

      if (satelliteRows.length > 0) {
        const rows = await shipments
          .aggregate(
            satelliteExceptionsByHub({
              organizationId: organization,
              mode: filters.mode,
              carrierId: filters.carrierId,
              from: window.matchFrom,
              to: window.matchTo,
              satelliteIds: satelliteRows.map((hub) => hub._id),
            }),
            { allowDiskUse: false },
          )
          .toArray();

        for (const row of rows) {
          // A leg between two satellites would count on both; the hierarchy
          // forbids that edge, so this stays a pairing with the parent major.
          for (const end of [row.fromHubId, row.toHubId]) {
            const group = end ? groups.get(String(end)) : null;
            if (!group) continue;
            if (row.status === 'exception') group.exceptionCount += 1;
            else group.delayedCount += 1;
          }
        }
      }

      const satellites = [...groups.values()].sort(
        (left, right) =>
          right.exceptionCount - left.exceptionCount ||
          right.delayedCount - left.delayedCount ||
          (left.satelliteHubName ?? '').localeCompare(right.satelliteHubName ?? ''),
      );

      return {
        pairs,
        satellites,
        coverage: { hubsWithoutZone, zonesWithoutMajor, hubsWithoutParent },
        window,
        now: at,
      };
    },
  };
}

function emptyCoverage() {
  return { hubsWithoutZone: 0, zonesWithoutMajor: 0, hubsWithoutParent: 0 };
}

function emptyDays(dayKeys) {
  return dayKeys.map((date) => ({ date, count: 0 }));
}
