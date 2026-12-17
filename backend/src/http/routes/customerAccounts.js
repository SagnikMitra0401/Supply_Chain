import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { HttpError } from '../../auth/httpError.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createCustomerAccountStore } from '../../store/customerAccounts.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toCustomerAccountResource } from '../resources/customerAccounts.js';

export function createCustomerAccountsRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const accounts = createCustomerAccountStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.CUSTOMER_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await accounts.list({ organizationId });
    res.json({ customerAccounts: rows.map(toCustomerAccountResource) });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.CUSTOMER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const account = await accounts.create({ organizationId, input: req.body });
      const resource = toCustomerAccountResource(account);
      res.status(201).location(`/api/v1/customer-accounts/${resource.id}`).json(resource);
    },
  );

  router.get(
    '/:customerAccountId',
    requirePermission(PERMISSIONS.CUSTOMER_READ),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const account = await accounts.findById({
        organizationId,
        customerAccountId: req.params.customerAccountId,
      });
      if (!account) throw new HttpError(404, 'CUSTOMER_NOT_FOUND', 'Customer account was not found.');
      res.json(toCustomerAccountResource(account));
    },
  );

  router.patch(
    '/:customerAccountId',
    requirePermission(PERMISSIONS.CUSTOMER_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const account = await accounts.update({
        organizationId,
        customerAccountId: req.params.customerAccountId,
        input: req.body,
      });
      res.json(toCustomerAccountResource(account));
    },
  );

  return router;
}
