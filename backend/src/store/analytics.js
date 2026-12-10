import { analyticsWindow, countsByStatus, fillThroughputDays } from '../domain/analyticsWindow.js';
import { SHIPMENT_STATUSES } from '../domain/shipments.js';
import {
  hubToHubVolumeByPair,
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
        return { pairs: [], coverage: emptyCoverage(), window, now: at };
      }

      const [pairs, hubsWithoutZone, zoneRows, majorRows] = await Promise.all([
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
        hubs.countDocuments({
          organizationId: organization,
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
      ]);

      const zonesWithMajor = new Set(majorRows.map((row) => String(row.networkZoneId)));
      const zonesWithoutMajor = zoneRows.filter(
        (zone) => !zonesWithMajor.has(String(zone._id)),
      ).length;

      return {
        pairs,
        coverage: { hubsWithoutZone, zonesWithoutMajor },
        window,
        now: at,
      };
    },
  };
}

function emptyCoverage() {
  return { hubsWithoutZone: 0, zonesWithoutMajor: 0 };
}

function emptyDays(dayKeys) {
  return dayKeys.map((date) => ({ date, count: 0 }));
}
