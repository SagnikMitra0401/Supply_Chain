// Named, tested aggregation pipelines. Each one applies organization scope
// first, an explicit mode, the time bounds and an optional carrier filter, then a
// bounded result set (DATA_MODEL.md §5).
export const PIPELINES = Object.freeze({
  OVERVIEW: 'shipmentCountsByStatus',
  THROUGHPUT: 'shipmentThroughputByDay',
});

export const RESULT_LIMITS = Object.freeze({
  overview: 20,
  throughput: 400,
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

function matchFor({ organizationId, mode, carrierId, from, to }) {
  const match = {
    organizationId,
    mode,
    createdAt: { $gte: from, $lte: to },
  };

  if (carrierId) match.carrierId = carrierId;
  return match;
}
