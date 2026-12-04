import express from 'express';
import cors from 'cors';
import { requestId } from './middleware/requestId.js';
import { notFound, errorHandler } from './middleware/errors.js';
import { createHealthRouter } from './routes/health.js';
import { createShipmentsRouter } from './routes/shipments.js';
import { createCarriersRouter } from './routes/carriers.js';
import { createMapRouter } from './routes/map.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createAuthRouter } from '../auth/routes.js';

const MAX_JSON_BODY = '32kb';

export function createApp({ config, logger, checkDatabase, db }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(
    cors({
      origin: allowConfiguredOrigin(config.clientOrigin),
      credentials: true,
    }),
  );
  app.use(requestId);
  app.use(express.json({ limit: MAX_JSON_BODY }));
  app.use(createHealthRouter({ logger, checkDatabase }));
  app.use('/api/v1/auth', createAuthRouter({ config, db }));
  app.use('/api/v1/shipments', createShipmentsRouter({ config, db }));
  app.use('/api/v1/carriers', createCarriersRouter({ config, db }));
  app.use('/api/v1/map', createMapRouter({ config, db }));
  app.use('/api/v1/analytics', createAnalyticsRouter({ config, db }));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

function allowConfiguredOrigin(clientOrigin) {
  return (origin, callback) => {
    callback(null, origin === undefined || origin === clientOrigin);
  };
}
