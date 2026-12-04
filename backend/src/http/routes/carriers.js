import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createCarrierStore } from '../../store/carriers.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toCarrierResource } from '../resources/carriers.js';

export function createCarriersRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const carriers = createCarrierStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({
    store: authStore,
    config,
  });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await carriers.list({ organizationId });
    res.json({ carriers: rows.map(toCarrierResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.CARRIER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const carrier = await carriers.create({ organizationId, input: req.body });
      const resource = toCarrierResource(carrier);

      res.status(201).location(`/api/v1/carriers/${resource.id}`).json(resource);
    },
  );

  return router;
}
