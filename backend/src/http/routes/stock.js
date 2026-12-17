import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { parseMode } from '../../domain/inventory.js';
import { assertModeAllowed } from '../../domain/simulationPolicy.js';
import { createReplenishmentStore } from '../../store/replenishment.js';
import { createStockOverviewStore } from '../../store/stockOverview.js';
import { createStockStore } from '../../store/stock.js';
import { createStockTransferStore } from '../../store/stockTransfers.js';
import { activeOrganizationId } from '../activeOrganization.js';
import {
  toBatchResource,
  toNetworkStockOverviewResource,
} from '../resources/stock.js';
import { toStockTransferResource } from '../resources/stockTransfers.js';

export function createStockRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const stock = createStockStore(db);
  const replenishment = createReplenishmentStore(db);
  const overview = createStockOverviewStore(db);
  const stockTransfers = createStockTransferStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  // I1: whole-network stock from one ledger fold. Read-only; the per-hub
  // detail still comes from GET /hubs/:hubId/stock.
  router.get('/overview', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const mode = parseMode(req.query?.mode);
    assertModeAllowed({ mode, config });
    const result = await overview.overview({ organizationId, mode });
    res.json(toNetworkStockOverviewResource(result, mode));
  });

  // N7b: a read model over the ledger and the hub hierarchy. It never creates a
  // transfer; the operator decides what to do with a suggestion.
  router.get(
    '/replenishment-suggestions',
    requirePermission(PERMISSIONS.SHIPMENT_READ),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const mode = parseMode(req.query?.mode);
      assertModeAllowed({ mode, config });
      const result = await replenishment.suggestions({
        organizationId,
        hubId: req.query?.hubId,
        transportServiceId: req.query?.transportServiceId || null,
        mode,
      });
      res.json(result);
    },
  );

  // I2: stock transfers move one product between hubs along the hierarchy.
  // The first hop leaves at creation; receiving is the shipment receive gate.
  router.get('/transfers', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const mode = parseMode(req.query?.mode);
    assertModeAllowed({ mode, config });
    const transfers = await stockTransfers.list({
      organizationId,
      hubId: req.query?.hubId || null,
      mode,
      limit: req.query?.limit,
    });
    res.json({ mode, transfers: transfers.map(toStockTransferResource) });
  });

  router.post(
    '/transfers',
    requirePermission(PERMISSIONS.INVENTORY_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const mode = parseMode(req.body?.mode);
      assertModeAllowed({ mode, config });
      const transfer = await stockTransfers.create({
        organizationId,
        input: { ...req.body, mode },
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });
      const resource = toStockTransferResource(transfer);
      res
        .status(201)
        .location(`/api/v1/inventory/transfers/${resource.id}`)
        .json(resource);
    },
  );

  router.post(
    '/receipts',
    requirePermission(PERMISSIONS.INVENTORY_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const mode = parseMode(req.body?.mode);
      assertModeAllowed({ mode, config });

      const result = await stock.receive({
        organizationId,
        input: { ...req.body, mode },
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      res.status(201).json({
        batch: toBatchResource({ ...result.batch, quantity: result.fold.onHand }),
        movementId: String(result.movement._id),
        available: result.fold.available,
        asOf: result.asOf,
      });
    },
  );

  router.post(
    '/write-offs',
    requirePermission(PERMISSIONS.INVENTORY_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const mode = parseMode(req.body?.mode);
      assertModeAllowed({ mode, config });

      const result = await stock.writeOff({
        organizationId,
        input: { ...req.body, mode },
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      res.status(201).json({
        batchId: String(result.batch._id),
        movementId: String(result.movement._id),
        onHand: Math.max(0, result.fold.onHand - result.movement.quantity),
        asOf: result.asOf,
      });
    },
  );

  router.post(
    '/rebuild-projections',
    requirePermission(PERMISSIONS.INVENTORY_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const mode = parseMode(req.body?.mode);
      const result = await stock.rebuildStockLevels({ organizationId, mode });
      res.json(result);
    },
  );

  return router;
}
