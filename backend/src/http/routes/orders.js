import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { HttpError } from '../../auth/httpError.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { parseMode } from '../../domain/inventory.js';
import { assertModeAllowed } from '../../domain/simulationPolicy.js';
import { createOrderStore } from '../../store/orders.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toOrderResource } from '../resources/orders.js';

const LIST_LIMIT = 50;

export function createOrdersRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const orders = createOrderStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await orders.list({ organizationId, limit: LIST_LIMIT });
    res.json({ orders: rows.map(toOrderResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const mode = parseMode(req.body?.mode);
      assertModeAllowed({ mode, config });

      const order = await orders.create({
        organizationId,
        input: { ...req.body, mode },
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });
      const resource = toOrderResource(order);
      res.status(201).location(`/api/v1/orders/${resource.id}`).json(resource);
    },
  );

  router.post(
    '/reservations/release-expired',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const result = await orders.releaseExpiredReservations({ organizationId });
      res.json(result);
    },
  );

  router.get('/:orderId', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const order = await orders.findById({ organizationId, orderId: req.params.orderId });
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');
    res.json(toOrderResource(order));
  });

  // ADR 0022: the journey is derived (allocation + legs), never a counter.
  router.get(
    '/:orderId/journey',
    requirePermission(PERMISSIONS.SHIPMENT_READ),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const journey = await orders.journey({
        organizationId,
        orderId: req.params.orderId,
      });
      if (!journey) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');
      res.json(journey);
    },
  );

  router.post(
    '/:orderId/allocate',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const order = await orders.allocate({
        organizationId,
        orderId: req.params.orderId,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });
      res.json(toOrderResource(order));
    },
  );

  router.post(
    '/:orderId/dispatch',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const order = await orders.dispatch({
        organizationId,
        orderId: req.params.orderId,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });
      res.json(toOrderResource(order));
    },
  );

  router.post(
    '/:orderId/cancel',
    requirePermission(PERMISSIONS.ORDER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const order = await orders.cancel({
        organizationId,
        orderId: req.params.orderId,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });
      res.json(toOrderResource(order));
    },
  );

  return router;
}
