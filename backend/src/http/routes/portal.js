import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { HttpError } from '../../auth/httpError.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { availabilityBand } from '../../domain/sourcing.js';
import { validateCancellation } from '../../domain/cancellation.js';
import { createCartStore } from '../../store/carts.js';
import { createAuditStore } from '../../store/audit.js';
import { createCustomerAccountStore } from '../../store/customerAccounts.js';
import { createCustomerAddressStore } from '../../store/customerAddresses.js';
import { createOrderStore } from '../../store/orders.js';
import { createProductStore } from '../../store/products.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toCustomerAccountResource } from '../resources/customerAccounts.js';
import {
  toPortalAddress,
  toPortalCart,
  toPortalOrderDetail,
  toPortalOrderSummary,
} from '../resources/portalOrders.js';

const CART_MODE = 'live';

// ADR 0023: the portal is a second, smaller surface over the same order queue.
// Every read is scoped by the membership's customer account, never by a query
// parameter, and every response is built field by field so no internal name can
// leak by accident.
export function createPortalRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const accounts = createCustomerAccountStore(db);
  const customerAddresses = createCustomerAddressStore(db);
  const products = createProductStore(db);
  const orders = createOrderStore(db);
  const carts = createCartStore(db);
  const audit = createAuditStore(db);
  const carriers = db.collection('carriers');
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  function scope(req) {
    const customerAccountId = req.auth?.membership?.customerAccountId;
    if (!customerAccountId) {
      throw new HttpError(
        403,
        'PORTAL_SCOPE_REQUIRED',
        'This membership is not linked to a customer account.',
      );
    }
    return {
      organizationId: activeOrganizationId(req),
      customerAccountId: String(customerAccountId),
    };
  }

  async function loadAccount(req) {
    const { organizationId, customerAccountId } = scope(req);
    const account = await accounts.findById({ organizationId, customerAccountId });
    if (!account || account.status !== 'active') {
      throw new HttpError(403, 'CUSTOMER_INACTIVE', 'This customer account is not active.');
    }
    return { organizationId, customerAccountId, account };
  }

  // C9: the saved sites of one account. The default is the site checkout uses
  // when the customer does not pick one; the account destination stays as the
  // fallback for an account that has no saved site yet.
  async function resolveDestination({ organizationId, customerAccountId, account, addressId = null, required = false }) {
    if (addressId) {
      const address = await customerAddresses.requireAddress({
        organizationId,
        customerAccountId,
        addressId,
      });
      return {
        addressId: String(address._id),
        destination: { point: address.point, label: address.label },
      };
    }

    const stored = await customerAddresses.findDefault({ organizationId, customerAccountId });
    if (stored) {
      return {
        addressId: String(stored._id),
        destination: { point: stored.point, label: stored.label },
      };
    }

    if (account.defaultDestination) {
      return { addressId: null, destination: account.defaultDestination };
    }

    if (required) {
      throw new HttpError(400, 'DESTINATION_REQUIRED', 'Add a delivery address before placing an order.');
    }
    return { addressId: null, destination: null };
  }

  router.get('/account', requirePermission(PERMISSIONS.PORTAL_READ), async (req, res) => {
    const { account } = await loadAccount(req);
    res.json({ customer: toCustomerAccountResource(account) });
  });

  router.get('/addresses', requirePermission(PERMISSIONS.PORTAL_READ), async (req, res) => {
    const { organizationId, customerAccountId } = await loadAccount(req);
    const rows = await customerAddresses.list({ organizationId, customerAccountId });
    const defaultAddress = rows.find((address) => address.isDefault === true) ?? null;
    res.json({
      addresses: rows.map(toPortalAddress),
      defaultAddressId: defaultAddress ? String(defaultAddress._id) : null,
    });
  });

  router.post('/addresses', requirePermission(PERMISSIONS.ORDER_PLACE), requireCsrf(config), async (req, res) => {
    const { organizationId, customerAccountId } = await loadAccount(req);
    const address = await customerAddresses.create({
      organizationId,
      customerAccountId,
      input: req.body,
    });

    // The first site is the default, so the account destination must follow it.
    // Otherwise the tower would still read the old point while checkout uses the
    // new one.
    if (address.isDefault) {
      await accounts.update({
        organizationId,
        customerAccountId,
        input: {
          defaultDestination: { point: address.point, label: address.label },
        },
      });
    }

    await audit.append({
      organizationId,
      actorId: req.auth.user._id,
      action: 'customer.address_added',
      resourceType: 'customer_account_address',
      resourceId: String(address._id),
      correlationId: req.requestId,
      metadata: { label: address.label },
    });

    res.status(201).json({ address: toPortalAddress(address) });
  });

  router.put(
    '/addresses/:addressId/default',
    requirePermission(PERMISSIONS.ORDER_PLACE),
    requireCsrf(config),
    async (req, res) => {
      const { organizationId, customerAccountId } = await loadAccount(req);
      const rows = await customerAddresses.setDefault({
        organizationId,
        customerAccountId,
        addressId: req.params.addressId,
      });
      const chosen = rows.find((address) => address.isDefault === true) ?? null;

      // One truth for the default site: the account destination follows the
      // customer's choice, so the tower reads the same address.
      if (chosen) {
        await accounts.update({
          organizationId,
          customerAccountId,
          input: {
            defaultDestination: { point: chosen.point, label: chosen.label },
          },
        });
      }

      await audit.append({
        organizationId,
        actorId: req.auth.user._id,
        action: 'customer.address_default_changed',
        resourceType: 'customer_account_address',
        resourceId: String(chosen?._id ?? req.params.addressId),
        correlationId: req.requestId,
        metadata: { label: chosen?.label ?? null },
      });

      res.json({
        addresses: rows.map(toPortalAddress),
        defaultAddressId: chosen ? String(chosen._id) : null,
      });
    },
  );

  // The band is derived from the same coverage rule as allocation, so the portal
  // can never show "in stock" for an address the network will refuse.
  router.get('/catalogue', requirePermission(PERMISSIONS.PORTAL_READ), async (req, res) => {
    const { organizationId, customerAccountId, account } = await loadAccount(req);
    const rows = (await products.list({ organizationId })).filter(
      (product) => product.status === 'active',
    );
    // The bands follow the site the customer picked, not one fixed point.
    const { destination } = await resolveDestination({
      organizationId,
      customerAccountId,
      account,
      addressId: req.query?.addressId ?? null,
    });

    let bands = new Map();
    if (destination && rows.length > 0) {
      const sourcing = await orders.sourcingPreview({
        organizationId,
        input: {
          destination,
          lines: rows.map((product) => ({ productId: String(product._id), quantity: 1 })),
        },
      });
      bands = new Map(
        sourcing.lines.map((line) => [
          line.productId,
          availabilityBand({ line, requested: 1 }),
        ]),
      );
    }

    res.json({
      customer: toCustomerAccountResource(account),
      destination,
      products: rows.map((product) => ({
        id: String(product._id),
        sku: product.sku,
        name: product.name,
        unit: product.unit,
        availabilityBand: bands.get(String(product._id)) ?? 'unknown',
      })),
    });
  });

  // What the order form shows before submit: covered or not, and the estimate.
  router.post('/sourcing-preview', requirePermission(PERMISSIONS.PORTAL_READ), requireCsrf(config), async (req, res) => {
    const { organizationId, customerAccountId, account } = await loadAccount(req);
    if (req.body?.destination !== undefined) {
      throw new HttpError(
        400,
        'ADDRESS_SELECTION_REQUIRED',
        'Choose a saved delivery address. The portal does not accept a point from the browser.',
      );
    }
    const { destination } = await resolveDestination({
      organizationId,
      customerAccountId,
      account,
      addressId: req.body?.addressId ?? null,
      required: true,
    });

    const sourcing = await orders.sourcingPreview({
      organizationId,
      input: {
        destination,
        lines: req.body?.lines,
        transportServiceId: req.body?.transportServiceId ?? null,
      },
    });

    const nearest = sourcing.lines
      .flatMap((line) => line.hubs)
      .sort((left, right) => left.distanceKm - right.distanceKm)[0];

    res.json({
      sourcing: {
        fullyCovered: sourcing.fullyCovered,
        basis: sourcing.basis,
        promise: sourcing.promise,
        nearestDistanceKm: nearest ? nearest.distanceKm : null,
        lines: sourcing.lines.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          covered: line.covered,
          missing: line.missing,
        })),
      },
    });
  });

  // The cart is the single editable draft. One write replaces every line, so an
  // edit is never split across several requests.
  async function readCart({ organizationId, customerAccountId }) {
    const cart = await carts.find({ organizationId, customerAccountId, mode: CART_MODE });
    const productRows = cart?.lines?.length
      ? await products.listByIds({
          organizationId,
          productIds: cart.lines.map((line) => line.productId),
        })
      : [];
    const productById = new Map(productRows.map((product) => [String(product._id), product]));
    return toPortalCart({ cart, productById });
  }

  router.get('/cart', requirePermission(PERMISSIONS.PORTAL_READ), async (req, res) => {
    const { organizationId, customerAccountId } = await loadAccount(req);
    res.json({ cart: await readCart({ organizationId, customerAccountId }) });
  });

  router.put('/cart', requirePermission(PERMISSIONS.ORDER_PLACE), requireCsrf(config), async (req, res) => {
    const { organizationId, customerAccountId } = await loadAccount(req);
    const before = await carts.find({ organizationId, customerAccountId, mode: CART_MODE });
    const result = await carts.replace({
      organizationId,
      customerAccountId,
      mode: CART_MODE,
      version: req.body?.version,
      lines: req.body?.lines,
    });

    if (result.conflict) {
      return res.status(409).json({
        error: {
          code: 'CART_VERSION_CONFLICT',
          message: 'This cart changed in another tab. The latest cart is shown.',
        },
        cart: await readCart({ organizationId, customerAccountId }),
      });
    }

    // C7: every cart write is logged with what changed, so a lost update can be
    // reconstructed later even though the cart itself is a draft.
    await audit.append({
      organizationId,
      actorId: req.auth.user._id,
      action: 'customer.cart_updated',
      resourceType: 'cart',
      resourceId: customerAccountId,
      correlationId: req.requestId,
      metadata: {
        previousVersion: before?.version ?? 0,
        version: result.cart.version,
        lines: result.cart.lines.map((line) => ({
          productId: String(line.productId),
          quantity: line.quantity,
        })),
      },
    });

    return res.json({ cart: await readCart({ organizationId, customerAccountId }) });
  });

  router.get('/orders', requirePermission(PERMISSIONS.PORTAL_READ), async (req, res) => {
    const { organizationId, customerAccountId } = await loadAccount(req);
    const rows = await orders.list({ organizationId, customerAccountId });
    res.json({ orders: rows.map((order) => toPortalOrderSummary({ order })) });
  });

  router.get('/orders/:orderId', requirePermission(PERMISSIONS.PORTAL_READ), async (req, res) => {
    const { organizationId, customerAccountId } = await loadAccount(req);
    const order = await orders.findById({
      organizationId,
      orderId: req.params.orderId,
      customerAccountId,
    });
    // A foreign order is not found, not forbidden: an id probe learns nothing.
    if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');

    // C12: the journey is the source of the milestone times and the Track view.
    // Hydrated orders carry `_id`; `order.id` can be undefined, which would
    // silently return no journey and leave every stage without a time.
    const journey = await orders.journey({
      organizationId,
      orderId: String(order._id ?? order.id),
    });
    const carrierRows = await carriers
      .find({ organizationId: req.auth.session.activeOrganizationId })
      .toArray();
    const carrierById = new Map(carrierRows.map((carrier) => [String(carrier._id), carrier.name]));

    res.json({ order: toPortalOrderDetail({ order, journey, carrierById }) });
  });

  // Checkout reads the server cart, never the browser's copy: the order is made
  // from the exact draft the customer last saved, and only that version.
  router.post('/orders', requirePermission(PERMISSIONS.ORDER_PLACE), requireCsrf(config), async (req, res) => {
    const { organizationId, customerAccountId, account } = await loadAccount(req);
    const { addressId, destination } = await resolveDestination({
      organizationId,
      customerAccountId,
      account,
      addressId: req.body?.addressId ?? null,
      required: true,
    });

    const cart = await carts.find({ organizationId, customerAccountId, mode: CART_MODE });
    if (!cart || cart.lines.length === 0) {
      throw new HttpError(409, 'CART_EMPTY', 'The cart is empty. Add at least one item.');
    }
    if (req.body?.version !== cart.version) {
      return res.status(409).json({
        error: {
          code: 'CART_VERSION_CONFLICT',
          message: 'This cart changed in another tab. Review it and place the order again.',
        },
        cart: await readCart({ organizationId, customerAccountId }),
      });
    }

    // The customer does not invent the organization-unique reference; the portal
    // stamps one from the account's own code.
    const reference = `${account.code}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const order = await orders.create({
      organizationId,
      input: {
        reference,
        destination,
        lines: cart.lines.map((line) => ({
          productId: String(line.productId),
          quantity: line.quantity,
        })),
        customerReference: req.body?.customerReference,
        mode: CART_MODE,
      },
      actorId: req.auth.user._id,
      correlationId: req.requestId,
      customerAccountId,
      customerAddressId: addressId,
      deliveryAddress: destination,
      placedVia: 'portal',
    });

    const cleared = await carts.clear({ organizationId, customerAccountId, mode: CART_MODE });
    await audit.append({
      organizationId,
      actorId: req.auth.user._id,
      action: 'customer.order_placed',
      resourceType: 'order',
      resourceId: String(order._id ?? order.id),
      correlationId: req.requestId,
      metadata: { cartVersion: cart.version, lines: cart.lines.length },
    });

    res.status(201).json({
      order: toPortalOrderDetail({ order }),
      cart: toPortalCart({ cart: cleared }),
    });
  });

  // C8: a customer may cancel an order that has not left a hub. The release goes
  // through the operator's cancel store method, so units are freed once and a
  // dispatched order is refused with a plain sentence, not an internal code.
  router.post(
    '/orders/:orderId/cancel',
    requirePermission(PERMISSIONS.ORDER_PLACE),
    requireCsrf(config),
    async (req, res) => {
      const { organizationId, customerAccountId } = await loadAccount(req);
      // C14: a fixed reason code is required; a note is optional.
      const check = validateCancellation({
        reasonCode: req.body?.reasonCode,
        note: req.body?.note,
      });
      if (!check.ok) throw new HttpError(400, 'REASON_REQUIRED', check.error);

      // A foreign order is not found, exactly like the detail read.
      const existing = await orders.findById({
        organizationId,
        orderId: req.params.orderId,
        customerAccountId,
      });
      if (!existing) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found.');

      // A dispatched order can be `fulfilled` already, which the store reports as
      // ORDER_CLOSED. The customer needs one clear sentence, not two codes.
      const shipped =
        existing.status === 'fulfilled' ||
        (existing.shipments ?? []).some((leg) => leg.status !== 'cancelled');
      if (shipped) {
        throw new HttpError(
          409,
          'ORDER_ALREADY_SHIPPED',
          'This order has already left the hub. Contact us to arrange a return.',
        );
      }

      let order;
      try {
        order = await orders.cancel({
          organizationId,
          orderId: String(existing._id ?? existing.id),
          actorId: req.auth.user._id,
          correlationId: req.requestId,
          cancellation: check.input,
        });
      } catch (error) {
        if (error?.code === 'ALLOCATION_DISPATCHED') {
          throw new HttpError(
            409,
            'ORDER_ALREADY_SHIPPED',
            'This order has already left the hub. Contact us to arrange a return.',
          );
        }
        throw error;
      }

      await audit.append({
        organizationId,
        actorId: req.auth.user._id,
        action: 'customer.order_cancelled',
        resourceType: 'order',
        resourceId: String(order._id ?? order.id),
        correlationId: req.requestId,
        metadata: { reasonCode: check.input.reasonCode, note: check.input.note },
      });

      const journey = await orders.journey({
        organizationId,
        orderId: String(order._id ?? order.id),
      });
      res.json({ order: toPortalOrderDetail({ order, journey }) });
    },
  );

  return router;
}
