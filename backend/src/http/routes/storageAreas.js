import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { requireCsrf } from '../../auth/csrf.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import { createStorageAreaStore } from '../../store/storageAreas.js';
import { createInventoryStore } from '../../store/inventory.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toStorageAreaResource } from '../resources/storageAreas.js';

// ADR 0019: storage areas are organization-owned and hubs join them explicitly.
export function createStorageAreasRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const store = createStorageAreaStore(db);
  const inventory = createInventoryStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({ store: authStore, config });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/', requirePermission(PERMISSIONS.STORAGE_AREA_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const rows = await store.list({ organizationId });
    // The guard can only matter when the list is empty: an organization with
    // storage areas proves the migration ran, so a normal request does not pay
    // for the collection probes.
    const legacy = rows.length === 0 ? await store.legacyState() : { required: false };
    res.json({
      storageAreas: rows.map(toStorageAreaResource),
      migrationRequired: legacy.required,
      migrationHint: legacy.required
        ? 'This database still holds the old zone collections. Run backend/scripts/migrate-storage-areas.js --apply before using storage areas.'
        : null,
    });
  });

  router.post(
    '/',
    requirePermission(PERMISSIONS.STORAGE_AREA_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const storageArea = await store.create({ organizationId, input: req.body });
      res.status(201).json(toStorageAreaResource(storageArea));
    },
  );

  router.patch(
    '/:storageAreaId',
    requirePermission(PERMISSIONS.STORAGE_AREA_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const body = req.body ?? {};

      // Rename and capacity are separate operations so a rename can never
      // accidentally clear a capacity limit.
      if (body.name !== undefined) {
        await store.rename({ organizationId, storageAreaId: req.params.storageAreaId, name: body.name });
      }

      let storageArea = await store.findById({ organizationId, storageAreaId: req.params.storageAreaId });
      if (!storageArea) {
        res.status(404).json({
          error: {
            code: 'STORAGE_AREA_NOT_FOUND',
            message: 'Storage area was not found.',
            requestId: req.requestId,
          },
        });
        return;
      }

      if (body.capacityUnits !== undefined) {
        storageArea = await store.setCapacity({
          organizationId,
          storageAreaId: req.params.storageAreaId,
          capacityUnits: body.capacityUnits,
        });
      }

      res.json(toStorageAreaResource(storageArea));
    },
  );

  // Membership: a hub joins or leaves a storage area. Removing refuses while stock is
  // still held, so stock is never orphaned (ADR 0019).
  router.post(
    '/:storageAreaId/hubs',
    requirePermission(PERMISSIONS.STORAGE_AREA_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      await store.addHub({
        organizationId,
        storageAreaId: req.params.storageAreaId,
        hubId: req.body?.hubId,
      });
      const storageArea = await store.findById({ organizationId, storageAreaId: req.params.storageAreaId });
      res.json(toStorageAreaResource(storageArea));
    },
  );

  router.delete(
    '/:storageAreaId/hubs/:hubId',
    requirePermission(PERMISSIONS.STORAGE_AREA_WRITE),
    requireCsrf(config),
    async (req, res) => {
      const organizationId = activeOrganizationId(req);
      const result = await store.removeHub({
        organizationId,
        storageAreaId: req.params.storageAreaId,
        hubId: req.params.hubId,
        inventory,
      });
      if (!result) {
        res.status(404).json({
          error: {
            code: 'STORAGE_AREA_NOT_FOUND',
            message: 'Storage area was not found.',
            requestId: req.requestId,
          },
        });
        return;
      }
      res.status(204).end();
    },
  );

  return router;
}
