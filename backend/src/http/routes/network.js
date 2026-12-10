import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createNetworkStore } from '../../store/network.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toNetworkOverviewResource, toNetworkZoneResource } from '../resources/network.js';

export function createNetworkZonesRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const network = createNetworkStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await network.listZones({ organizationId });
    const overview = await network.overview({ organizationId });
    const groups = new Map(overview.zones.map((group) => [String(group.zone._id), group]));
    res.json({ zones: rows.map((zone) => toNetworkZoneResource(zone, groups.get(String(zone._id)))) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.STORAGE_AREA_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const zone = await network.createZone({ organizationId, input: req.body });
      const resource = toNetworkZoneResource(zone, { major: null, minors: [], satellites: [] });
      res.status(201).location(`/api/v1/network-zones/${resource.id}`).json(resource);
    },
  );

  router.patch(
    '/:zoneId',
    requirePermission(PERMISSIONS.STORAGE_AREA_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const zone = await network.updateZone({
        organizationId,
        zoneId: req.params.zoneId,
        input: req.body,
      });
      res.json(toNetworkZoneResource(zone));
    },
  );

  return router;
}

export function createNetworkRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const network = createNetworkStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  // The hierarchy overview: zones with their major/minor/satellite hubs plus
  // every hub that still needs configuring.
  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const overview = await network.overview({ organizationId });
    res.json(toNetworkOverviewResource(overview));
  });

  return router;
}
