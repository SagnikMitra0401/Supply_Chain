// Named, tested aggregation pipelines. Each one applies organization scope
// first, an explicit mode, the time bounds and an optional carrier filter, then a
// bounded result set (DATA_MODEL.md §5).
export const PIPELINES = Object.freeze({
  OVERVIEW: 'shipmentCountsByStatus',
  THROUGHPUT: 'shipmentThroughputByDay',
  NETWORK: 'hubToHubVolumeByPair',
});

export const RESULT_LIMITS = Object.freeze({
  overview: 20,
  throughput: 400,
  network: 50,
});

export function shipmentCountsByStatus({ organizationId, mode, carrierId = null, from, to }) {
  return [
    { $match: matchFor({ organizationId, mode, carrierId, from, to }) },
    { $group: { _id: '$status', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: RESULT_LIMITS.overview },
  ];
}

export function shipmentThroughputByDay({
  organizationId,
  mode,
  carrierId = null,
  from,
  to,
  timeZone,
}) {
  return [
    { $match: matchFor({ organizationId, mode, carrierId, from, to }) },
    {
      $group: {
        _id: {
          year: { $year: { date: '$createdAt', timezone: timeZone } },
          month: { $month: { date: '$createdAt', timezone: timeZone } },
          day: { $dayOfMonth: { date: '$createdAt', timezone: timeZone } },
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1 } },
    { $limit: RESULT_LIMITS.throughput },
  ];
}

// N7: hub-to-hub volume. Only transfer legs count, because a delivery leg is
// the customer move and would double-count the same stock. The hub names are
// joined here so the chart never has to resolve ids on the client.
export function hubToHubVolumeByPair({ organizationId, mode, carrierId = null, from, to }) {
  return [
    {
      $match: {
        ...matchFor({ organizationId, mode, carrierId, from, to }),
        kind: 'transfer',
        fromHubId: { $ne: null },
        toHubId: { $ne: null },
      },
    },
    {
      $group: {
        _id: { fromHubId: '$fromHubId', toHubId: '$toHubId' },
        count: { $sum: 1 },
        units: { $sum: { $ifNull: ['$quantity', 0] } },
      },
    },
    { $sort: { count: -1, '_id.fromHubId': 1, '_id.toHubId': 1 } },
    { $limit: RESULT_LIMITS.network },
    {
      $lookup: {
        from: 'hubs',
        localField: '_id.fromHubId',
        foreignField: '_id',
        as: 'fromHub',
      },
    },
    {
      $lookup: {
        from: 'hubs',
        localField: '_id.toHubId',
        foreignField: '_id',
        as: 'toHub',
      },
    },
    {
      $project: {
        _id: 0,
        fromHubId: '$_id.fromHubId',
        toHubId: '$_id.toHubId',
        count: 1,
        units: 1,
        fromHubName: { $arrayElemAt: ['$fromHub.name', 0] },
        toHubName: { $arrayElemAt: ['$toHub.name', 0] },
      },
    },
  ];
}

function matchFor({ organizationId, mode, carrierId, from, to }) {
  const match = {
    organizationId,
    mode,
    createdAt: { $gte: from, $lte: to },
  };

  if (carrierId) match.carrierId = carrierId;
  return match;
}
