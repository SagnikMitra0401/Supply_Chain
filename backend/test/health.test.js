import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/http/app.js';
import { createLogger } from '../src/lib/logger.js';

const config = {
  nodeEnv: 'development',
  port: 4000,
  clientOrigin: 'http://localhost:5173',
  logLevel: 'error',
};
const silentLogger = createLogger('error', { log() {}, error() {} });

async function withServer(app, run) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();

  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  }
}

function buildApp(checkDatabase) {
  const unusedDb = { collection: () => ({}) };
  return createApp({ config, logger: silentLogger, checkDatabase, db: unusedDb });
}

test('GET /health reports liveness without touching the database', async () => {
  const app = buildApp(async () => {
    throw new Error('readiness must not run for /health');
  });

  await withServer(app, async (base) => {
    const response = await fetch(`${base}/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.service, 'control-tower-api');
    assert.equal(typeof body.uptimeSeconds, 'number');
    assert.match(response.headers.get('x-request-id'), /^[A-Za-z0-9-]{8,}$/);
  });
});

test('GET /ready reports ok with measured latency when the database answers', async () => {
  const app = buildApp(async () => ({ latencyMs: 3 }));

  await withServer(app, async (base) => {
    const response = await fetch(`${base}/ready`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.status, 'ok');
    assert.deepEqual(body.checks.mongodb, { status: 'ok', latencyMs: 3 });
  });
});

test('GET /ready reports degraded without leaking failure details', async () => {
  const app = buildApp(async () => {
    throw new Error('connection to mongodb://user:super-secret@cluster.example failed');
  });

  await withServer(app, async (base) => {
    const response = await fetch(`${base}/ready`);
    const text = await response.text();

    assert.equal(response.status, 503);
    assert.equal(JSON.parse(text).status, 'degraded');
    assert.equal(JSON.parse(text).checks.mongodb.status, 'unavailable');
    assert.ok(!text.includes('super-secret'));
    assert.ok(!text.includes('cluster.example'));
    assert.ok(!text.includes('stack'));
  });
});

test('echoes a valid client request id and replaces an invalid one', async () => {
  const app = buildApp(async () => ({ latencyMs: 1 }));

  await withServer(app, async (base) => {
    const accepted = await fetch(`${base}/health`, {
      headers: { 'x-request-id': 'client-request-1234' },
    });
    assert.equal(accepted.headers.get('x-request-id'), 'client-request-1234');

    const rejected = await fetch(`${base}/health`, {
      headers: { 'x-request-id': 'bad id!' },
    });
    const echoed = rejected.headers.get('x-request-id');
    assert.notEqual(echoed, 'bad id!');
    assert.match(echoed, /^[A-Za-z0-9-]{8,}$/);
  });
});

test('allows the configured browser origin and withholds it from others', async () => {
  const app = buildApp(async () => ({ latencyMs: 1 }));

  await withServer(app, async (base) => {
    const allowed = await fetch(`${base}/health`, {
      headers: { origin: 'http://localhost:5173' },
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const foreign = await fetch(`${base}/health`, {
      headers: { origin: 'https://not-configured.example' },
    });
    assert.equal(foreign.headers.get('access-control-allow-origin'), null);
  });
});

test('unknown routes return the documented error envelope', async () => {
  const app = buildApp(async () => ({ latencyMs: 1 }));

  await withServer(app, async (base) => {
    const response = await fetch(`${base}/api/v1/unknown-route`);
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.error.code, 'ROUTE_NOT_FOUND');
    assert.equal(typeof body.error.requestId, 'string');
    assert.ok(!('stack' in body.error));
  });
});

test('malformed JSON is rejected with a client-facing error, not a stack trace', async () => {
  const app = buildApp(async () => ({ latencyMs: 1 }));

  await withServer(app, async (base) => {
    const response = await fetch(`${base}/health`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"broken":',
    });
    const text = await response.text();
    const body = JSON.parse(text);

    assert.equal(response.status, 400);
    assert.equal(body.error.code, 'INVALID_REQUEST');
    assert.ok(!text.includes('SyntaxError'));
    assert.ok(!text.includes(' at '));
  });
});
