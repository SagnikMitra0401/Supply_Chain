import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { HttpError } from '../../auth/httpError.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { canTransition, parseStatusChange } from '../../domain/shipmentLifecycle.js';
import { shipmentKind } from '../../domain/shipments.js';
import { parseAcknowledgeInput, parseResolveInput } from '../../domain/exceptions.js';
import { parseShipmentFilters } from '../../domain/shipmentFilters.js';
import { assertModeAllowed } from '../../domain/simulationPolicy.js';
import { parseOptionalText, parseRequiredId, parseText } from '../../domain/validation.js';
import { createOrderStore } from '../../store/orders.js';
import { createShipmentStore } from '../../store/shipments.js';
import { createStockTransferStore } from '../../store/stockTransfers.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toAuditLogResource } from '../resources/auditLogs.js';
import { toShipmentResource } from '../resources/shipments.js';
import { toTrackingEventResource } from '../resources/trackingEvents.js';

const LIST_LIMIT = 50;

export function createShipmentsRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const shipments = createShipmentStore(db);
  const orders = createOrderStore(db);
  const stockTransfers = createStockTransferStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({
    store: authStore,
    config,
  });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const filters = parseShipmentFilters(req.query);
    const rows = await shipments.list({ organizationId, filters, limit: LIST_LIMIT });
    res.json({ shipments: rows.map(toShipmentResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.SHIPMENT_CREATE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const input = req.body;
      assertModeAllowed({ mode: input?.mode, config });
      const shipment = await shipments.create({
        organizationId,
        input,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });
      const resource = toShipmentResource(shipment);

      res.status(201).location(`/api/v1/shipments/${resource.id}`).json(resource);
    },
  );

  router.get(
    '/:shipmentId/events',
    requirePermission(PERMISSIONS.SHIPMENT_READ),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
      const events = await shipments.listEvents({ organizationId, shipmentId: shipment._id });

      res.json({ events: events.map(toTrackingEventResource) });
    },
  );

  router.get('/:shipmentId/audit', requirePermission(PERMISSIONS.AUDIT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
    const entries = await shipments.listAuditLogs({
      organizationId,
      shipmentId: shipment._id,
    });

    res.json({ entries: entries.map(toAuditLogResource) });
  });

  router.post(
    '/:shipmentId/status',
    requirePermission(PERMISSIONS.SHIPMENT_UPDATE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
      const change = parseStatusChange(req.body);

      if (!canTransition(shipment.status, change.status)) {
        throw new HttpError(
          409,
          'INVALID_TRANSITION',
          `A shipment cannot move from ${shipment.status} to ${change.status}.`,
        );
      }

      // A hub-to-hub transfer only becomes delivered when the receiving hub books
      // the stock in. Completing it here would move the order to at_hub with no
      // stock in the destination hub, which is the one thing the gate exists to
      // prevent (ADR 0022, workstream N5).
      if (change.status === 'delivered' && shipmentKind(shipment) === 'transfer') {
        throw new HttpError(
          409,
          'TRANSFER_REQUIRES_RECEIPT',
          'Receive a hub-to-hub transfer at the hub instead: that books the stock in and releases the next leg.',
        );
      }

      // The units left the source hub when the leg was created. Cancelling the
      // leg now would strand them: neither hub holds them and the hop's plan row
      // would never be received.
      if (change.status === 'cancelled' && shipmentKind(shipment) === 'transfer') {
        throw new HttpError(
          409,
          'TRANSFER_CANNOT_BE_CANCELLED',
          'This transfer has already left its hub. Receive it at the destination, or write the units off there.',
        );
      }

      const updated = await shipments.transition({
        organizationId,
        shipmentId: shipment._id,
        fromStatus: shipment.status,
        toStatus: change.status,
        note: change.note,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      if (!updated) throw changedMeanwhile();

      res.json(toShipmentResource(updated));
    },
  );

  router.post(
    '/:shipmentId/notes',
    requirePermission(PERMISSIONS.SHIPMENT_UPDATE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
      const note = parseText(req.body?.note, 'note', { maxLength: 500 });

      const updated = await shipments.addNote({
        organizationId,
        shipmentId: shipment._id,
        note,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      if (!updated) throw changedMeanwhile();

      res.json(toShipmentResource(updated));
    },
  );

  router.post(
    '/:shipmentId/assign-carrier',
    requirePermission(PERMISSIONS.SHIPMENT_ASSIGN_CARRIER),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
      const carrierId = parseRequiredId(req.body?.carrierId, 'carrierId');
      const note = parseOptionalText(req.body?.note, 'note', { maxLength: 500 });

      const updated = await shipments.assignCarrier({
        organizationId,
        shipmentId: shipment._id,
        carrierId,
        note,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      if (!updated) throw changedMeanwhile();

      res.json(toShipmentResource(updated));
    },
  );

  router.post(
    '/:shipmentId/exception/acknowledge',
    requirePermission(PERMISSIONS.EXCEPTION_ACKNOWLEDGE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
      const input = parseAcknowledgeInput(req.body);

      if (shipment.exception?.state !== 'open') {
        throw exceptionNotOpen();
      }

      const updated = await shipments.acknowledgeException({
        organizationId,
        shipmentId: shipment._id,
        note: input.note,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      if (!updated) throw changedMeanwhile();

      res.json(toShipmentResource(updated));
    },
  );

  router.post(
    '/:shipmentId/exception/resolve',
    requirePermission(PERMISSIONS.EXCEPTION_RESOLVE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });
      const input = parseResolveInput(req.body);

      if (shipment.exception?.state !== 'open' && shipment.exception?.state !== 'acknowledged') {
        throw exceptionNotOpen();
      }

      const updated = await shipments.resolveException({
        organizationId,
        shipmentId: shipment._id,
        note: input.note,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      if (!updated) throw changedMeanwhile();

      res.json(toShipmentResource(updated));
    },
  );

  // ADR 0022 / workstream N5 / I2: the receive gate. A hub-to-hub transfer is
  // booked in here, which releases the next planned leg (another transfer or
  // the customer delivery). Receiving twice is refused, never repeated.
  // The shipment's source decides which chain it belongs to: an order leg
  // releases the next order hop, a stock transfer leg releases the next stock
  // transfer hop.
  router.post(
    '/:shipmentId/receive',
    requirePermission(PERMISSIONS.SHIPMENT_UPDATE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const shipment = await shipments.findById({
        organizationId,
        shipmentId: req.params.shipmentId,
      });
      if (!shipment) {
        throw new HttpError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found.');
      }

      if (shipment.stockTransferId) {
        const received = await stockTransfers.receive({
          organizationId,
          shipmentId: shipment._id,
          actorId: req.auth.user._id,
          correlationId: req.requestId,
        });
        res.json({
          shipment: toShipmentResource(received.shipment),
          orderId: null,
          stockTransferId: received.stockTransferId,
          hopComplete: received.hopComplete,
          remainingParts: received.remainingParts,
        });
        return;
      }

      const received = await orders.receiveTransfer({
        organizationId,
        shipmentId: req.params.shipmentId,
        actorId: req.auth.user._id,
        correlationId: req.requestId,
      });

      if (!received) {
        throw new HttpError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found.');
      }

      res.json({
        shipment: toShipmentResource(received.shipment),
        orderId: received.orderId,
        // Workstream N4: a split hop is received part by part.
        hopComplete: received.hopComplete,
        remainingParts: received.remainingParts,
      });
    },
  );

  router.get('/:shipmentId', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const shipment = await findOrFail({ organizationId, shipmentId: req.params.shipmentId });

    res.json(toShipmentResource(shipment));
  });

  async function findOrFail({ organizationId, shipmentId }) {
    const shipment = await shipments.findById({ organizationId, shipmentId });
    if (!shipment) {
      throw new HttpError(404, 'SHIPMENT_NOT_FOUND', 'Shipment was not found.');
    }
    return shipment;
  }

  return router;
}

function changedMeanwhile() {
  return new HttpError(
    409,
    'SHIPMENT_CHANGED',
    'The shipment changed before this update was applied. Reload it and try again.',
  );
}

function exceptionNotOpen() {
  return new HttpError(
    409,
    'EXCEPTION_NOT_OPEN',
    'This exception was already acknowledged or resolved. Reload the shipment.',
  );
}
