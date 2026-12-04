import { analyticsWindow, countsByStatus, fillThroughputDays } from '../domain/analyticsWindow.js';
import { SHIPMENT_STATUSES } from '../domain/shipments.js';
import { shipmentCountsByStatus, shipmentThroughputByDay } from '../analytics/pipelines.js';
import { toObjectId } from '../lib/ids.js';

export function createAnalyticsStore(db, { now = () => new Date() } = {}) {
  const shipments = db.collection('shipments');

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
  };
}

function emptyDays(dayKeys) {
  return dayKeys.map((date) => ({ date, count: 0 }));
}
