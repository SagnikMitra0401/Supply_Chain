import { loadEnv, describeEnvErrors } from './config/env.js';
import { createLogger } from './lib/logger.js';
import { createMongoClient, checkMongoHealth } from './db/mongo.js';
import { requireIndexes } from './db/startup.js';
import { createApp } from './http/app.js';
import { createRealtimeGateway } from './realtime/gateway.js';
import { createRealtimePublisher } from './realtime/publisher.js';
import { setRealtimeGateway } from './realtime/registry.js';
import { createOutboxRelay } from './outbox/relay.js';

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

  // ADR 0016: the realtime gateway shares the HTTP server and the cookie
  // session, so it is mounted on the same port rather than a second listener.
  const gateway = createRealtimeGateway({
    httpServer: server,
    config,
    db: mongoClient.db(),
    logger,
  });
  // Session revocation (logout) must cut a live socket too; routes reach the
  // gateway through this registry rather than importing it directly.
  setRealtimeGateway(gateway);

  // ADR 0017: the outbox relay runs in-process and publishes through the
  // gateway. Both are driven by config so a test or a future dedicated relay
  // entry point can start them without the API.
  const publisher = createRealtimePublisher(gateway);
  const relay = config.outbox.enabled
    ? createOutboxRelay({
        db: mongoClient.db(),
        publish: (event) => publisher.publish(event),
        logger,
        config: {
          pollIntervalMs: config.outbox.intervalMs,
          leaseMs: config.outbox.leaseMs,
          maxAttempts: config.outbox.maxAttempts,
        },
      })
    : null;

  relay?.start();
  if (relay) {
    logger.info('outbox relay started', {
      intervalMs: config.outbox.intervalMs,
      maxAttempts: config.outbox.maxAttempts,
    });
  }

  let shuttingDown = false;

  function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('api shutting down', { signal });

    relay?.stop();

    server.close(async () => {
      gateway.close();
      await mongoClient.close();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

await start();
