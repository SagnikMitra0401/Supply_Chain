import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { parseBbox, parseShipmentFilters } from '../../domain/shipmentFilters.js';
import { createShipmentStore } from '../../store/shipments.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toShipmentResource } from '../resources/shipments.js';

export function createMapRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const shipments = createShipmentStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({
    store: authStore,
    config,
  });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/shipments', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const filters = parseShipmentFilters(req.query);
    const bbox = parseBbox(req.query.bbox);
    const result = await shipments.listForMap({ organizationId, filters, bbox });

    res.json({
      shipments: result.shipments.map(toShipmentResource),
      truncated: result.truncated,
    });
  });

  return router;
}
