import { Router } from 'express';
import { createAuthStore } from '../../auth/store.js';
import { createSessionMiddleware } from '../../auth/middleware.js';
import { PERMISSIONS } from '../../auth/permissions.js';
import {
  DEFAULT_OVERVIEW_DAYS,
  DEFAULT_THROUGHPUT_DAYS,
  parseAnalyticsQuery,
} from '../../domain/analyticsQuery.js';
import { createAnalyticsStore } from '../../store/analytics.js';
import { activeOrganizationId } from '../activeOrganization.js';
import { toOverviewResource, toThroughputResource } from '../resources/analytics.js';

// Both charts include their mode, carrier, time zone, date range and pipeline
// name. Simulation is excluded by default: `mode` only becomes `simulation` when
// the caller asks for it explicitly.
export function createAnalyticsRouter({ config, db, rateLimit }) {
  const authStore = createAuthStore(db);
  const analytics = createAnalyticsStore(db);
  const { loadSession, requirePermission } = createSessionMiddleware({
    store: authStore,
    config,
  });
  const router = Router();

  router.use(loadSession, rateLimit);

  router.get('/overview', requirePermission(PERMISSIONS.ANALYTICS_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const filters = parseAnalyticsQuery(req.query, {
      defaultDays: DEFAULT_OVERVIEW_DAYS,
    });
    const result = await analytics.overview({ organizationId, filters });

    res.json({ overview: { ...toOverviewResource({ ...result, filters }) } });
  });

  router.get('/throughput', requirePermission(PERMISSIONS.ANALYTICS_READ), async (req, res) => {
    const organizationId = activeOrganizationId(req);
    const filters = parseAnalyticsQuery(req.query, {
      defaultDays: DEFAULT_THROUGHPUT_DAYS,
    });
    const result = await analytics.throughput({ organizationId, filters });

    res.json({ throughput: toThroughputResource({ ...result, filters }) });
  });

  return router;
}
