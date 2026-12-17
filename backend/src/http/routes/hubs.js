import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createHubStore } from '../../store/hubs.js';
import { createStorageAreaStore } from '../../store/storageAreas.js';
import { createNetworkStore } from '../../store/network.js';
import { createStockStore } from '../../store/stock.js';
import { createStockOverviewStore } from '../../store/stockOverview.js';
import { parseMode } from '../../domain/inventory.js';
import { assertModeAllowed } from '../../domain/simulationPolicy.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toHubResource } from '../resources/hubs.js';
import {
  toBatchResource,
  toStockLevelResource,
  toStockMovementResource,
} from '../resources/stock.js';
import { toStorageAreaListResponse } from '../resources/storageAreas.js';

export function createHubsRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const hubs = createHubStore(db);
  const store = createStorageAreaStore(db);
  const network = createNetworkStore(db);
  const stock = createStockStore(db);
  const stockOverview = createStockOverviewStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({
    store: authStore,
    config,
  });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await hubs.list({ organizationId });
    res.json({ hubs: rows.map(toHubResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.HUB_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const hub = await hubs.create({ organizationId, input: req.body });
      const resource = toHubResource(hub);

      res.status(201).location(`/api/v1/hubs/${resource.id}`).json(resource);
    },
  );

  // ADR 0020: place a hub in the network hierarchy. Exactly one major per
  // zone, minors need that major, satellites report to a major only.
  router.patch(
    '/:hubId/network',
    requirePermission(PERMISSIONS.HUB_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const hub = await network.assignHub({
        organizationId,
        hubId: req.params.hubId,
        input: req.body,
      });
      res.json(toHubResource(hub));
    },
  );

  // ADR 0019: the storage areas this hub has JOINED, not ones it owns.
  // Membership is managed through /storage-areas/:storageAreaId/hubs so one
  // storage area can serve several hubs.
  const listJoinedStorageAreas = async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await store.listStorageAreasForHub({ organizationId, hubId: req.params.hubId });
    // Only an empty list can hide an unmigrated database (see the list route).
    const legacy = rows.length === 0 ? await store.legacyState() : null;
    res.json(toStorageAreaListResponse(rows, legacy));
  };

  router.get(
    '/:hubId/storage-areas',
    requirePermission(PERMISSIONS.SHIPMENT_READ),
    listJoinedStorageAreas,
  );
  // N6: `/zones` is a deprecated alias for one release.
  router.get('/:hubId/zones', requirePermission(PERMISSIONS.SHIPMENT_READ), listJoinedStorageAreas);

  // Phase 3 reads. Both are derived from the movement ledger, never a stored
  // counter (ADR 0011). `mode` defaults to live; simulation must be asked for.
  router.get('/:hubId/stock', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const mode = parseMode(req.query.mode);
    const rows = await stock.stockByHub({ organizationId, hubId: req.params.hubId, mode });
    res.json({ stock: rows.map(toStockLevelResource) });
  });

  router.get('/:hubId/batches', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const mode = parseMode(req.query.mode);
    const rows = await stock.listBatchesByHub({
      organizationId,
      hubId: req.params.hubId,
      mode,
    });
    res.json({ batches: rows.map(toBatchResource) });
  });

  // I1: the ledger behind a hub's stock, newest first. A read only.
  router.get('/:hubId/movements', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const mode = parseMode(req.query.mode);
    assertModeAllowed({ mode, config });
    const result = await stockOverview.recentMovements({
      organizationId,
      hubId: req.params.hubId,
      mode,
      limit: req.query.limit,
    });
    res.json({
      hubId: result.hubId,
      hubName: result.hubName,
      mode,
      total: result.total,
      movements: result.movements.map(toStockMovementResource),
    });
  });

  return router;
}
