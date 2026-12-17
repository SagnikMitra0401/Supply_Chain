import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

test('shipment HTTP creation, listing and organization scope', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const orgA = await store.createOrganization('Northwind Logistics');
  const orgB = await store.createOrganization('Contoso Freight');
  const dispatcher = await store.createUser({
    email: 'dispatcher@example.test',
    passwordHash,
  });
  const viewer = await store.createUser({ email: 'viewer@example.test', passwordHash });
  const foreignAdmin = await store.createUser({
    email: 'admin@contoso.test',
    passwordHash,
  });
  await store.createMembership({
    organizationId: orgA._id,
    userId: dispatcher._id,
    role: 'dispatcher',
  });
  await store.createMembership({
    organizationId: orgA._id,
    userId: viewer._id,
    role: 'viewer',
  });
  await store.createMembership({
    organizationId: orgB._id,
    userId: foreignAdmin._id,
    role: 'org_admin',
  });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
  };
  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });

  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const cookiesOf = (response) =>
    response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; ');

  const login = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(response.status, 200, `expected ${email} to sign in`);
    const body = await response.json();
    return { cookie: cookiesOf(response), csrfToken: body.csrfToken };
  };

  const createAs = (session, body) =>
    fetch(`${base}/api/v1/shipments`, {
      method: 'POST',
      headers: {
        cookie: session.cookie,
        origin: CLIENT_ORIGIN,
        'content-type': 'application/json',
        'x-csrf-token': session.csrfToken,
      },
      body: JSON.stringify(body),
    });

  const readAs = (session, path) =>
    fetch(`${base}/api/v1/shipments${path}`, {
      headers: { cookie: session.cookie },
    });

  const baseShipment = {
    reference: 'AB-12',
    mode: 'live',
    origin: { point: KOLKATA, label: 'Kolkata distribution centre' },
    destination: { point: MUMBAI, label: 'Mumbai hub' },
  };

  try {
    let dispatcherSession;
    let created;

    await t.test('requires a session to list shipments', async () => {
      const response = await fetch(`${base}/api/v1/shipments`);
      const body = await response.json();

      assert.equal(response.status, 401);
      assert.equal(body.error.code, 'AUTH_REQUIRED');
    });

    await t.test('signs in the dispatcher and starts with an empty list', async () => {
      dispatcherSession = await login('dispatcher@example.test');

      const response = await readAs(dispatcherSession, '');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.deepEqual(body.shipments, []);
    });

    await t.test('rejects creation without the CSRF header', async () => {
      const response = await fetch(`${base}/api/v1/shipments`, {
        method: 'POST',
        headers: {
          cookie: dispatcherSession.cookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
        },
        body: JSON.stringify(baseShipment),
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'CSRF_REJECTED');
    });

    await t.test('rejects an invalid reference before writing', async () => {
      const response = await createAs(dispatcherSession, { ...baseShipment, reference: '   ' });
      const body = await response.json();

      assert.equal(response.status, 400);
      assert.equal(body.error.code, 'INVALID_INPUT');
      assert.match(body.error.message, /reference is required/);
    });

    await t.test('rejects coordinates outside the valid range', async () => {
      const response = await createAs(dispatcherSession, {
        ...baseShipment,
        origin: { point: { type: 'Point', coordinates: [200, 95] } },
      });
      const body = await response.json();

      assert.equal(response.status, 400);
      assert.equal(body.error.code, 'INVALID_INPUT');
    });

    await t.test('creates a shipment without fabricating a current location', async () => {
      const response = await createAs(dispatcherSession, baseShipment);
      const body = await response.json();

      assert.equal(response.status, 201);
      assert.equal(response.headers.get('location'), `/api/v1/shipments/${body.id}`);
      assert.equal(body.reference, 'AB-12');
      assert.equal(body.mode, 'live');
      assert.equal(body.status, 'created');
      assert.equal(body.currentLocation, null);
      assert.deepEqual(body.origin.point, KOLKATA);
      assert.equal(body.origin.label, 'Kolkata distribution centre');
      assert.deepEqual(body.destination.point, MUMBAI);
      assert.equal(body.carrierId, null);
      assert.equal(body.expectedDeliveryAt, null);
      assert.ok(!('referenceNormalized' in body), 'internal fields must not leak');
      assert.ok(!String(body.id).includes('ObjectId'));

      created = body;
    });

    await t.test('rejects a duplicate reference regardless of case and spacing', async () => {
      const response = await createAs(dispatcherSession, {
        ...baseShipment,
        reference: '  ab-12 ',
      });
      const body = await response.json();

      assert.equal(response.status, 409);
      assert.equal(body.error.code, 'SHIPMENT_REFERENCE_TAKEN');
    });

    await t.test('allows the same reference in simulation mode', async () => {
      const response = await createAs(dispatcherSession, {
        ...baseShipment,
        mode: 'simulation',
      });
      const body = await response.json();

      assert.equal(response.status, 201);
      assert.equal(body.mode, 'simulation');
      assert.equal(body.reference, 'AB-12');
    });

    await t.test('lists both shipments newest first for the owning organization', async () => {
      const response = await readAs(dispatcherSession, '');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.shipments.length, 2);
      assert.deepEqual(
        body.shipments.map((shipment) => shipment.mode),
        ['simulation', 'live'],
      );
      assert.equal(body.shipments[1].id, created.id);
    });

    await t.test('reads a shipment by ID for its organization', async () => {
      const response = await readAs(dispatcherSession, `/${created.id}`);
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.id, created.id);
      assert.equal(body.reference, 'AB-12');
    });

    await t.test('hides another organization shipment behind a 404', async () => {
      const foreignSession = await login('admin@contoso.test');

      const response = await readAs(foreignSession, `/${created.id}`);
      const body = await response.json();

      assert.equal(response.status, 404);
      assert.equal(body.error.code, 'SHIPMENT_NOT_FOUND');

      const list = await readAs(foreignSession, '');
      assert.deepEqual((await list.json()).shipments, []);
    });

    await t.test('rejects creation for a viewer role', async () => {
      const viewerSession = await login('viewer@example.test');
      const response = await createAs(viewerSession, {
        ...baseShipment,
        reference: 'VIEW-1',
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'PERMISSION_DENIED');
    });

    await t.test('rejects a malformed shipment ID as not found', async () => {
      const response = await readAs(dispatcherSession, '/not-an-object-id');
      const body = await response.json();

      assert.equal(response.status, 404);
      assert.equal(body.error.code, 'SHIPMENT_NOT_FOUND');
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});
