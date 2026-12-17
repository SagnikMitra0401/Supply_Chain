import { HttpError } from '../auth/httpError.js';
import { buildNetworkStockOverview } from '../domain/networkStock.js';
import { foldByKey } from '../domain/stockFold.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';
import { createInventoryStore } from './inventory.js';

const OPEN_TRANSFER_STATUSES = ['created', 'in_transit', 'delayed', 'exception'];
const RECENT_MOVEMENT_DEFAULT = 25;
const RECENT_MOVEMENT_MAX = 200;

// I1: read-only inventory control. Every figure comes from folding the
// ledger, and in-transit units come from open hub-to-hub transfer legs. No
// collection is written and no projection is trusted over the movements.
export function createStockOverviewStore(db) {
  const hubs = db.collection('hubs');
  const zones = db.collection('networkZones');
  const products = db.collection('products');
  const batches = db.collection('stockBatches');
  const storageAreas = db.collection('storageAreas');
  const shipments = db.collection('shipments');
  const legPlans = db.collection('orderLegPlans');
  const stockTransfers = db.collection('stockTransfers');
  const inventory = createInventoryStore(db);

  return {
    async overview({ organizationId, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      if (!organization) throw new ValidationError('organizationId is invalid.');

      const [hubRows, zoneRows, productRows, movements] = await Promise.all([
        hubs.find({ organizationId: organization }).sort({ name: 1 }).toArray(),
        zones.find({ organizationId: organization }).sort({ name: 1 }).toArray(),
        products.find({ organizationId: organization }).sort({ sku: 1 }).limit(500).toArray(),
        inventory.listMovements({ organizationId, mode }),
      ]);

      const levels = foldByKey(movements);
      const transfers = await inTransitTransfers({
        organizationId,
        mode,
        shipments,
        legPlans,
        stockTransfers,
      });

      return buildNetworkStockOverview({
        hubs: hubRows,
        zones: zoneRows,
        products: productRows,
        levels,
        transfers,
        asOf: new Date(),
      });
    },

    async recentMovements({ organizationId, hubId, mode = 'live', limit = RECENT_MOVEMENT_DEFAULT }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(hubId);
      if (!organization || !id) throw new ValidationError('hubId is invalid.');

      const hub = await hubs.findOne({ _id: id, organizationId: organization });
      if (!hub) throw new HttpError(404, 'HUB_NOT_FOUND', 'Hub was not found.');

      const rows = await inventory.listMovements({ organizationId, mode, hubId: id });
      const capped = Math.min(
        Math.max(Number.parseInt(limit, 10) || RECENT_MOVEMENT_DEFAULT, 1),
        RECENT_MOVEMENT_MAX,
      );
      const recent = rows.slice(-capped).reverse();

      const productIds = [...new Set(recent.map((row) => String(row.productId)))];
      const batchIds = [...new Set(recent.map((row) => String(row.batchId)))];
      const areaIds = [...new Set(recent.map((row) => String(row.storageAreaId)))];
      const [productRows, batchRows, areaRows] = await Promise.all([
        productIds.length
          ? products.find({ organizationId: organization, _id: { $in: objectIds(productIds) } }).toArray()
          : [],
        batchIds.length
          ? batches.find({ organizationId: organization, _id: { $in: objectIds(batchIds) } }).toArray()
          : [],
        areaIds.length
          ? storageAreas.find({ organizationId: organization, _id: { $in: objectIds(areaIds) } }).toArray()
          : [],
      ]);
      const productById = new Map(productRows.map((product) => [String(product._id), product]));
      const batchById = new Map(batchRows.map((batch) => [String(batch._id), batch]));
      const areaById = new Map(areaRows.map((area) => [String(area._id), area]));

      return {
        hubId: String(hub._id),
        hubName: hub.name,
        total: rows.length,
        movements: recent.map((row) => {
          const product = productById.get(String(row.productId));
          const batch = batchById.get(String(row.batchId));
          return {
            ...row,
            sku: product?.sku ?? null,
            productName: product?.name ?? null,
            lotCode: batch?.lotCode ?? null,
            serialCode: batch?.serialCode ?? null,
            storageAreaName: areaById.get(String(row.storageAreaId))?.name ?? null,
          };
        }),
      };
    },
  };
}

// Open transfer legs already left their source hub and are not received yet.
// An order transfer leg points at its hop plan, which names the product and
// the receiving hub; a stock transfer leg (I2) names its transfer and hop.
// A split hop has one leg per part, so summing leg quantities is exact.
async function inTransitTransfers({ organizationId, mode, shipments, legPlans, stockTransfers }) {
  const openLegs = await shipments
    .find(
      {
        organizationId,
        mode,
        kind: 'transfer',
        status: { $in: OPEN_TRANSFER_STATUSES },
        $or: [{ legPlanId: { $ne: null } }, { stockTransferId: { $ne: null } }],
      },
      {
        projection: {
          legPlanId: 1,
          stockTransferId: 1,
          hopIndex: 1,
          toHubId: 1,
          quantity: 1,
        },
      },
    )
    .toArray();
  if (openLegs.length === 0) return [];

  const transfers = [];
  const orderLegs = openLegs.filter((leg) => leg.legPlanId);
  if (orderLegs.length > 0) {
    const planIds = objectIds([...new Set(orderLegs.map((leg) => String(leg.legPlanId)))]);
    const planRows = await legPlans
      .find(
        { organizationId, _id: { $in: planIds } },
        { projection: { productId: 1, toHubId: 1, quantity: 1 } },
      )
      .toArray();
    const planById = new Map(planRows.map((plan) => [String(plan._id), plan]));

    for (const leg of orderLegs) {
      const plan = planById.get(String(leg.legPlanId));
      if (!plan?.productId || !plan?.toHubId) continue;
      const quantity = Number(leg.quantity ?? plan.quantity ?? 0);
      if (quantity <= 0) continue;
      transfers.push({
        toHubId: String(plan.toHubId),
        productId: String(plan.productId),
        quantity,
      });
    }
  }

  const stockLegs = openLegs.filter((leg) => leg.stockTransferId);
  if (stockLegs.length > 0) {
    const transferIds = objectIds([
      ...new Set(stockLegs.map((leg) => String(leg.stockTransferId))),
    ]);
    const transferRows = await stockTransfers
      .find(
        { organizationId, _id: { $in: transferIds } },
        { projection: { productId: 1, hops: 1 } },
      )
      .toArray();
    const transferById = new Map(
      transferRows.map((row) => [String(row._id), row]),
    );

    for (const leg of stockLegs) {
      const transfer = transferById.get(String(leg.stockTransferId));
      if (!transfer?.productId) continue;
      const hop = transfer.hops?.[Number(leg.hopIndex ?? 0)];
      const toHubId = leg.toHubId ?? hop?.toHubId;
      if (!toHubId) continue;
      const quantity = Number(leg.quantity ?? 0);
      if (quantity <= 0) continue;
      transfers.push({
        toHubId: String(toHubId),
        productId: String(transfer.productId),
        quantity,
      });
    }
  }

  return transfers;
}

function objectIds(values) {
  return values.map(toObjectId).filter(Boolean);
}
