// The list offers two meaningful orders: how recently a shipment changed, and
// its lifecycle status (DESIGN_GAPS 12). Both are pure so the comparator can be
// tested without rendering.

const STATUS_ORDER = Object.freeze({
  exception: 0,
  delayed: 1,
  in_transit: 2,
  created: 3,
  delivered: 4,
  cancelled: 5,
});

export const SORT_OPTIONS = Object.freeze([
  { value: 'updated', label: 'Updated' },
  { value: 'status', label: 'Status' },
]);

const DIRECTIONS = Object.freeze(['asc', 'desc']);

export function nextSort(current, column) {
  const base = DIRECTIONS.includes(current?.direction) ? current.direction : 'desc';

  if (current?.column !== column) {
    return { column, direction: column === 'status' ? 'asc' : 'desc' };
  }

  return { column, direction: base === 'asc' ? 'desc' : 'asc' };
}

export function sortShipments(shipments = [], sort = { column: 'updated', direction: 'desc' }) {
  const rows = [...shipments];
  const direction = sort?.direction === 'asc' ? 1 : -1;

  rows.sort((left, right) => {
    if (sort?.column === 'status') {
      const leftRank = STATUS_ORDER[left.status] ?? 99;
      const rightRank = STATUS_ORDER[right.status] ?? 99;
      if (leftRank !== rightRank) return (leftRank - rightRank) * direction;
    } else {
      const leftTime = new Date(left.updatedAt ?? 0).getTime();
      const rightTime = new Date(right.updatedAt ?? 0).getTime();
      if (leftTime !== rightTime) return (leftTime - rightTime) * direction;
    }

    return String(left.id).localeCompare(String(right.id)) * direction;
  });

  return rows;
}

export function ariaSortFor(sort, column) {
  if (sort?.column !== column) return 'none';
  return sort.direction === 'asc' ? 'ascending' : 'descending';
}
