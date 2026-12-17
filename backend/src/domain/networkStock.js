import { hubRole } from './network.js';
import { zoneOfHub } from './legPlan.js';

const ROLE_ORDER = Object.freeze({ major: 0, minor: 1, satellite: 2 });

// I1: a hub x product level is low when its available stock is below the
// product's reorder point and the hub has held stock of the product in this
// mode (a folded level exists). A hub that never stocked the product shows no
// level and is not counted as low; per-hub policies arrive with I3.
export function isLowStock({ available, reorderPointUnits, stocked }) {
  if (!stocked) return false;
  if (!Number.isInteger(reorderPointUnits) || reorderPointUnits <= 0) return false;
  return available < reorderPointUnits;
}

// I1: build the whole-network stock view from one ledger fold. Every number is
// derived: totals are sums of the folded levels, and in-transit units are open
// hub-to-hub transfer legs that have not been received yet. Nothing here is
// stored and nothing here writes.
export function buildNetworkStockOverview({
  hubs = [],
  zones = [],
  products = [],
  levels = [],
  transfers = [],
  asOf = new Date(),
}) {
  const hubById = new Map(hubs.map((hub) => [String(hub._id), hub]));
  const zoneNameById = new Map(zones.map((zone) => [String(zone._id), zone.name]));
  const productById = new Map(products.map((product) => [String(product._id), product]));

  const cells = new Map();
  for (const level of levels) {
    const hubId = String(level.hubId);
    const productId = String(level.productId);
    const key = `${hubId}|${productId}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = {
        hubId,
        productId,
        onHand: 0,
        reserved: 0,
        allocated: 0,
        available: 0,
        stocked: true,
        low: false,
      };
      cells.set(key, cell);
    }
    cell.onHand += Number(level.onHand ?? 0);
    cell.reserved += Number(level.reserved ?? 0);
    cell.allocated += Number(level.allocated ?? 0);
    cell.available += Number(level.available ?? 0);
  }

  const inTransitByHub = new Map();
  const inTransitByCell = new Map();
  for (const transfer of transfers) {
    const hubId = String(transfer.toHubId ?? '');
    const productId = String(transfer.productId ?? '');
    const quantity = Number(transfer.quantity ?? 0);
    if (!hubId || !productId || quantity <= 0) continue;
    inTransitByHub.set(hubId, (inTransitByHub.get(hubId) ?? 0) + quantity);
    const key = `${hubId}|${productId}`;
    inTransitByCell.set(key, (inTransitByCell.get(key) ?? 0) + quantity);
  }

  const summaries = new Map();
  let totalOnHand = 0;
  let totalAvailable = 0;
  let totalLowStock = 0;

  for (const hub of hubs) {
    const id = String(hub._id);
    const zoneId = zoneOfHub(hub, hubById);
    summaries.set(id, {
      id,
      name: hub.name,
      role: hubRole(hub),
      zoneId: zoneId && zoneNameById.has(zoneId) ? zoneId : null,
      zoneName: zoneId ? (zoneNameById.get(zoneId) ?? null) : null,
      onHand: 0,
      available: 0,
      lowStockCount: 0,
      stockLines: 0,
      inTransitUnits: inTransitByHub.get(id) ?? 0,
    });
  }

  for (const cell of cells.values()) {
    const summary = summaries.get(cell.hubId);
    if (!summary) continue;
    const product = productById.get(cell.productId);
    const reorderPointUnits = Number.isInteger(product?.reorderPointUnits)
      ? product.reorderPointUnits
      : null;
    cell.reorderPointUnits = reorderPointUnits;
    cell.low = isLowStock({ available: cell.available, reorderPointUnits, stocked: true });
    cell.inTransitUnits = inTransitByCell.get(`${cell.hubId}|${cell.productId}`) ?? 0;

    summary.onHand += cell.onHand;
    summary.available += cell.available;
    if (cell.low) summary.lowStockCount += 1;
    if (cell.onHand > 0) summary.stockLines += 1;
    totalOnHand += cell.onHand;
    totalAvailable += cell.available;
    if (cell.low) totalLowStock += 1;
  }

  let totalInTransit = 0;
  for (const summary of summaries.values()) totalInTransit += summary.inTransitUnits;

  const groups = new Map(
    zones.map((zone) => [
      String(zone._id),
      {
        id: String(zone._id),
        name: zone.name,
        hubs: [],
        totals: { onHand: 0, available: 0, lowStockCount: 0, inTransitUnits: 0 },
      },
    ]),
  );
  const unassigned = [];
  for (const hub of [...hubs].sort((left, right) => left.name.localeCompare(right.name))) {
    const summary = summaries.get(String(hub._id));
    const group = summary.zoneId ? groups.get(summary.zoneId) : null;
    if (group) group.hubs.push(summary);
    else unassigned.push(summary);
  }

  const sortedZones = [...groups.values()]
    .map((group) => {
      group.hubs.sort(compareHubs);
      for (const hub of group.hubs) {
        group.totals.onHand += hub.onHand;
        group.totals.available += hub.available;
        group.totals.lowStockCount += hub.lowStockCount;
        group.totals.inTransitUnits += hub.inTransitUnits;
      }
      return group;
    })
    .sort((left, right) => left.name.localeCompare(right.name));

  const productRows = products.map((product) => {
    const id = String(product._id);
    const hubCells = [];
    let productOnHand = 0;
    let productAvailable = 0;

    for (const hub of hubs) {
      const hubId = String(hub._id);
      const cell = cells.get(`${hubId}|${id}`);
      const inTransitUnits = inTransitByCell.get(`${hubId}|${id}`) ?? 0;
      if (!cell && inTransitUnits === 0) continue;
      const entry = cell ?? {
        hubId,
        productId: id,
        onHand: 0,
        reserved: 0,
        allocated: 0,
        available: 0,
        stocked: false,
        low: false,
        reorderPointUnits: Number.isInteger(product.reorderPointUnits)
          ? product.reorderPointUnits
          : null,
        inTransitUnits: 0,
      };
      entry.inTransitUnits = inTransitUnits;
      hubCells.push(entry);
      productOnHand += entry.onHand;
      productAvailable += entry.available;
    }

    return {
      id,
      sku: product.sku ?? null,
      name: product.name ?? null,
      unit: product.unit ?? null,
      reorderPointUnits: Number.isInteger(product.reorderPointUnits)
        ? product.reorderPointUnits
        : null,
      totalOnHand: productOnHand,
      totalAvailable: productAvailable,
      hubs: hubCells,
    };
  });

  return {
    asOf,
    totals: {
      hubs: hubs.length,
      zones: zones.length,
      products: products.length,
      onHand: totalOnHand,
      available: totalAvailable,
      lowStock: totalLowStock,
      inTransitUnits: totalInTransit,
    },
    zones: sortedZones,
    unassigned,
    products: productRows,
  };
}

function compareHubs(left, right) {
  const roleOrder = (ROLE_ORDER[left.role] ?? 9) - (ROLE_ORDER[right.role] ?? 9);
  if (roleOrder !== 0) return roleOrder;
  return left.name.localeCompare(right.name);
}
