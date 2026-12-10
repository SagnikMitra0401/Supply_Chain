import { MOVEMENT_DIRECTION, ON_HAND_TYPES } from './inventory.js';

const ON_HAND_TYPE_SET = new Set(ON_HAND_TYPES);

// The single source of truth for every stock number (ADR 0011).
//
//   onHand    = physical movements only; a hold never changes it
//   openHolds = reservation − reservation_release − allocation
//               (an allocation converts a hold into a commitment, so it stops
//               being an "open" hold)
//   committed = allocation − dispatch, floored at 0
//               (a dispatch consumes the commitment as the goods leave)
//   available = onHand − openHolds − committed
//
// Worked example: receipt 100 → (100, 0, 0, 100). Reserve 30 → (100, 70).
// Allocate 30 → (100, 30, 70) and available stays 70, because the units are
// promised to that order and must not be promised again. Dispatch 30 →
// (70, 0, 70): the goods have left and the commitment is settled.
//
// `available` must never be allowed below zero by a write; the fold reports the
// arithmetic truth and the store rejects the movement that would break it.
export function foldMovements(rows) {
  let onHand = 0;
  let reservations = 0;
  let releases = 0;
  let allocated = 0;
  let dispatched = 0;
  let transferredOut = 0;
  let quarantined = 0;

  for (const row of rows ?? []) {
    const quantity = Number(row?.quantity);
    if (!Number.isFinite(quantity) || quantity === 0) continue;

    if (ON_HAND_TYPE_SET.has(row.type)) {
      onHand += quantity * MOVEMENT_DIRECTION[row.type];
    }
    if (row.type === 'reservation') reservations += quantity;
    if (row.type === 'reservation_release') releases += quantity;
    if (row.type === 'allocation') allocated += quantity;
    if (row.type === 'dispatch') dispatched += quantity;
    if (row.type === 'transfer_out') transferredOut += quantity;
    if (row.type === 'return_quarantine') quarantined += quantity;
  }

  const openHolds = Math.max(0, reservations - releases - allocated);
  // A reservation_release may release an allocated hold too (cancelling an
  // order). It therefore settles both the open hold and the commitment. A
  // transfer_out settles it as well: the goods leave the hub on another leg, and
  // the receiving hub books them in with transfer_in (ADR 0022, slice N5).
  const committed = Math.max(0, allocated - dispatched - transferredOut - releases);
  // A returned unit in quarantine is physically present but cannot be promised
  // until it passes inspection (ADR 0014), so it is held out of available.
  const available = onHand - openHolds - committed - quarantined;

  return { onHand, reserved: openHolds + quarantined, allocated: committed, available };
}

export function foldByKey(rows) {
  const groups = new Map();

  for (const row of rows ?? []) {
    // ADR 0019: movements reference storageAreaId. Keep storageAreaName only as a display
    // fallback for pre-ADR rows; the organization must be part of the key so a
    // projection can never merge two tenants.
    const key = [
      String(row.organizationId ?? ''),
      row.mode ?? '',
      String(row.hubId),
      String(row.storageAreaId ?? row.storageAreaName ?? ''),
      String(row.productId),
      String(row.batchId),
    ].join('\u0000');

    let group = groups.get(key);
    if (!group) {
      group = {
        mode: row.mode ?? null,
        hubId: row.hubId,
        storageAreaId: row.storageAreaId ?? null,
        storageAreaName: row.storageAreaName ?? null,
        productId: row.productId,
        batchId: row.batchId,
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row);
  }

  return [...groups.values()]
    .map((group) => ({
      mode: group.mode,
      hubId: group.hubId,
      storageAreaId: group.storageAreaId,
      storageAreaName: group.storageAreaName,
      productId: group.productId,
      batchId: group.batchId,
      ...foldMovements(group.rows),
    }))
    .sort((left, right) => {
      const areaOrder = compareText(left.storageAreaId ?? left.storageAreaName, right.storageAreaId ?? right.storageAreaName);
      if (areaOrder !== 0) return areaOrder;
      const product = compareText(left.productId, right.productId);
      if (product !== 0) return product;
      return compareText(left.batchId, right.batchId);
    });
}

export function assertNonNegative(available, requested = 0) {
  return available - requested >= 0;
}

function compareText(left, right) {
  return String(left).localeCompare(String(right));
}
