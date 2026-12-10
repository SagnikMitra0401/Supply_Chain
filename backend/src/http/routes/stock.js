import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { parseMode } from '../../domain/inventory.js';
import { assertModeAllowed } from '../../domain/simulationPolicy.js';
import { createStockStore } from '../../store/stock.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toBatchResource } from '../resources/stock.js';

export function createStockRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const stock = createStockStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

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
