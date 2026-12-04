import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';

const silentLogger = createLogger('error', { log() {}, error() {} });

function buildApp(configOverrides = {}) {
  const config = {
    nodeEnv: 'development',
    port: 0,
    mongodbUri: 'mongodb://127.0.0.1:27017/unused_test',
    clientOrigin: 'http://localhost:5173',
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60000, max: 600 },
    ...configOverrides,
  };
  const unusedDb = { collection: () => ({}) };
  return createApp({
    config,
    logger: silentLogger,
    checkDatabase: async () => ({ latencyMs: 1 }),
    db: unusedDb,
  });
}

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  }
}

test('API responses carry the restrictive security header set', async () => {
  await withServer(buildApp(), async (base) => {
    const response = await fetch(`${base}/health`);

    assert.equal(response.status, 200);
    assert.equal(
      response.headers.get('content-security-policy'),
      "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('x-powered-by'), null);
  });
});

test('HSTS is sent only in production', async () => {
  await withServer(buildApp({ nodeEnv: 'development' }), async (base) => {
    const response = await fetch(`${base}/health`);
    assert.equal(response.headers.get('strict-transport-security'), null);
  });

  await withServer(buildApp({ nodeEnv: 'production' }), async (base) => {
    const response = await fetch(`${base}/health`);
    assert.equal(
      response.headers.get('strict-transport-security'),
      'max-age=31536000; includeSubDomains',
    );
  });
});

test('the security headers do not break the JSON error envelope', async () => {
  await withServer(buildApp(), async (base) => {
    const response = await fetch(`${base}/api/v1/unknown-route`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error.code, 'ROUTE_NOT_FOUND');
    assert.equal(response.headers.get('content-security-policy') !== null, true);
  });
});
