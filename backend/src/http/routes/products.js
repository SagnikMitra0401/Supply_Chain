import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { HttpError } from '../../auth/httpError.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createProductStore } from '../../store/products.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toCategoryResource, toProductResource } from '../resources/products.js';

export function createProductsRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const products = createProductStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await products.list({ organizationId });
    res.json({ products: rows.map(toProductResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.INVENTORY_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const product = await products.create({ organizationId, input: req.body });
      const resource = toProductResource(product);
      res.status(201).location(`/api/v1/products/${resource.id}`).json(resource);
    },
  );

  router.get(
    '/:productId',
    requirePermission(PERMISSIONS.SHIPMENT_READ),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const product = await products.findById({
        organizationId,
        productId: req.params.productId,
      });
      if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found.');
      res.json(toProductResource(product));
    },
  );

  return router;
}

export function createProductCategoriesRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const products = createProductStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.SHIPMENT_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await products.listCategories({ organizationId });
    res.json({ categories: rows.map(toCategoryResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.INVENTORY_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const category = await products.createCategory({ organizationId, input: req.body });
      res.status(201).json(toCategoryResource(category));
    },
  );

  return router;
}
