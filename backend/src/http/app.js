import express from 'express';
import cors from 'cors';
import { requestId } from './middleware/requestId.js';
import { securityHeaders } from './middleware/securityHeaders.js';
import { requireRateLimit } from './middleware/rateLimit.js';
import { notFound, errorHandler } from './middleware/errors.js';
import { createHealthRouter } from './routes/health.js';
import { createShipmentsRouter } from './routes/shipments.js';
import { createProductsRouter, createProductCategoriesRouter } from './routes/products.js';
import { createStockRouter } from './routes/stock.js';
import { createOrdersRouter } from './routes/orders.js';
import { createCustomerAccountsRouter } from './routes/customerAccounts.js';
import { createPortalRouter } from './routes/portal.js';
import { createCarriersRouter } from './routes/carriers.js';
import { createHubsRouter } from './routes/hubs.js';
import { createStorageAreasRouter } from './routes/storageAreas.js';
import { createNetworkRouter, createNetworkZonesRouter } from './routes/network.js';
import { createTransportRouter } from './routes/transport.js';
import { createMapRouter } from './routes/map.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createAuthRouter } from '../auth/routes.js';

const MAX_JSON_BODY = '32kb';

export function createApp({ config, logger, checkDatabase, db }) {
  const app = express();
  const rateLimit = requireRateLimit(config.rateLimit);

  app.disable('x-powered-by');
  app.use(securityHeaders(config));
  app.use(
    cors({
      origin: allowConfiguredOrigin(config.clientOrigin),
      credentials: true,
    }),
  );
  app.use(requestId);
  app.use(express.json({ limit: MAX_JSON_BODY }));
  app.use(createHealthRouter({ logger, checkDatabase }));
  app.use('/api/v1/auth', createAuthRouter({ config, db, rateLimit }));
  app.use('/api/v1/shipments', createShipmentsRouter({ config, db, rateLimit }));
  app.use('/api/v1/products', createProductsRouter({ config, db, rateLimit }));
  app.use(
    '/api/v1/product-categories',
    createProductCategoriesRouter({ config, db, rateLimit }),
  );
  app.use('/api/v1/inventory', createStockRouter({ config, db, rateLimit }));
  app.use('/api/v1/orders', createOrdersRouter({ config, db, rateLimit }));
  app.use('/api/v1/customer-accounts', createCustomerAccountsRouter({ config, db, rateLimit }));
  // ADR 0023: the customer portal is its own scoped surface, not a role filter on
  // the control-tower endpoints.
  app.use('/api/v1/portal', createPortalRouter({ config, db, rateLimit }));
  app.use('/api/v1/carriers', createCarriersRouter({ config, db, rateLimit }));
  app.use('/api/v1/hubs', createHubsRouter({ config, db, rateLimit }));
  app.use('/api/v1/storage-areas', createStorageAreasRouter({ config, db, rateLimit }));
  // N6: the old path stays as a deprecated alias for one release.
  app.use('/api/v1/zones', createStorageAreasRouter({ config, db, rateLimit }));
  app.use('/api/v1/network', createNetworkRouter({ config, db, rateLimit }));
  app.use('/api/v1/network-zones', createNetworkZonesRouter({ config, db, rateLimit }));
  app.use('/api/v1/transport-services', createTransportRouter({ config, db, rateLimit }));
  app.use('/api/v1/map', createMapRouter({ config, db, rateLimit }));
  app.use('/api/v1/analytics', createAnalyticsRouter({ config, db, rateLimit }));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

function allowConfiguredOrigin(clientOrigin) {
  return (origin, callback) => {
    callback(null, origin === undefined || origin === clientOrigin);
  };
}
