import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createTransportStore } from '../../store/transport.js';
import { activeOrganizationId } from '../activeOrganization.js';

function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function toTransportServiceResource(service) {
  return {
    id: String(service._id ?? service.id),
    code: service.code,
    name: service.name,
    mode: service.mode,
    serviceLevel: service.serviceLevel,
    transitHours: service.transitHours,
    capacityUnits: service.capacityUnits ?? null,
    active: service.active !== false,
    notes: service.notes ?? null,
    createdAt: isoOrNull(service.createdAt),
    updatedAt: isoOrNull(service.updatedAt),
  };
}

export function createTransportRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const transport = createTransportStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await transport.list({
      organizationId,
      includeInactive: req.query.includeInactive === 'true',
    });
    res.json({ services: rows.map(toTransportServiceResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const service = await transport.create({ organizationId, input: req.body });
      const resource = toTransportServiceResource(service);
      res.status(201).location(`/api/v1/transport-services/${resource.id}`).json(resource);
    },
  );

  router.patch(
    '/:serviceId',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const service = await transport.update({
        organizationId,
        serviceId: req.params.serviceId,
        input: req.body,
      });
      res.json(toTransportServiceResource(service));
    },
  );

  return router;
}
