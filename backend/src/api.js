import { loadEnv, describeEnvErrors } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createMongoClient, checkMongoHealth } from './db/mongo.js';
import { requireIndexes } from './db/startup.js';
import { createApp } from './http/app.js';

const result = loadEnv();

if (!result.ok) {
  console.error(describeEnvErrors(result.errors));
  process.exit(1);
}

const { config } = result;
const logger = createLogger(config.logLevel);
const mongoClient = createMongoClient(config.mongodbUri);
const app = createApp({
  config,
  logger,
  checkDatabase: () => checkMongoHealth(mongoClient),
  db: mongoClient.db(),
});

async function start() {
  // ADR 0010: the unique reference index must exist before the API accepts
  // writes, so an index failure is a startup failure, not a warning.
  try {
    await requireIndexes(mongoClient.db());
  } catch (error) {
    logger.error('index setup failed', { code: error.code ?? 'unknown' });
    await mongoClient.close().catch(() => {});
    process.exit(1);
  }

  const server = app.listen(config.port, () => {
    logger.info('api listening', {
      port: config.port,
      environment: config.nodeEnv,
    });
  });

  server.on('error', (error) => {
    logger.error('api failed to start', { code: error.code });
    process.exit(1);
  });

  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('api shutting down', { signal });

    server.close(async () => {
      await mongoClient.close();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

await start();
