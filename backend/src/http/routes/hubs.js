import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createHubStore } from '../../store/hubs.js';
import { createHubZoneStore } from '../../store/hubZones.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toHubResource } from '../resources/hubs.js';
import { toHubZoneResource } from '../resources/hubZones.js';

export function createHubsRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const hubs = createHubStore(db);
  const zones = createHubZoneStore(db);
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

  // ADR 0014: capacity lives on zones. The route is nested under the hub so a
  // zone can never be created without an organization-scoped hub lookup.
  router.get('/:hubId/zones', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await zones.list({ organizationId, hubId: req.params.hubId });
    res.json({ zones: rows.map(toHubZoneResource) });
  });

  router.post(
    '/:hubId/zones',
    requirePermission(PERMISSIONS.HUB_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const zone = await zones.create({
        organizationId,
        hubId: req.params.hubId,
        input: req.body,
      });
      const resource = toHubZoneResource(zone);

      res.status(201).location(`/api/v1/hubs/${resource.hubId}/zones`).json(resource);
    },
  );

  return router;
}
