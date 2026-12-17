import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { createCarrierStore } from '../../src/store/carriers.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };
const DELHI = { type: 'Point', coordinates: [77.209, 28.6139] };
const KOLKATA_BOX = '88.2,22.4,88.6,22.8';
const MUMBAI_BOX = '72.7,18.9,73.1,19.3';

test(
  'shipment filters, viewport queries, carrier creation and audit reads',
  { skip: SKIP },
  async (t) => {
    const { uri, name } = testDatabase(MONGODB_URI);
    assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
    await client.connect();
    const db = client.db();
    await resetTestDatabase(db);
    await ensureIndexes(db);

    const store = createAuthStore(db);
    const carrierStore = createCarrierStore(db);
    const passwordHash = await hashPassword(PASSWORD);

    const orgA = await store.createOrganization('Northwind Logistics');
    const orgB = await store.createOrganization('Contoso Freight');
    const dispatcher = await store.createUser({ email: 'dispatcher@filters.test', passwordHash });
    const manager = await store.createUser({ email: 'manager@filters.test', passwordHash });
    const viewer = await store.createUser({ email: 'viewer@filters.test', passwordHash });
    const foreignAdmin = await store.createUser({ email: 'admin@contoso.test', passwordHash });

    for (const [userId, role] of [
      [dispatcher._id, 'dispatcher'],
      [manager._id, 'ops_manager'],
      [viewer._id, 'viewer'],
    ]) {
      await store.createMembership({ organizationId: orgA._id, userId, role });
    }
    await store.createMembership({
      organizationId: orgB._id,
      userId: foreignAdmin._id,
      role: 'org_admin',
    });

    const northwind = await carrierStore.create({
      organizationId: orgA._id,
      input: { name: 'Northwind Freight' },
    });
    const blueDart = await carrierStore.create({
      organizationId: orgA._id,
      input: { name: 'Blue Dart Freight' },
    });
    await carrierStore.create({
      organizationId: orgB._id,
      input: { name: 'Contoso Freight' },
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

    const call = (session, method, path, body) =>
      fetch(`${base}${path}`, {
        method,
        headers: {
          cookie: session.cookie,
          ...(body === undefined
            ? {}
            : { origin: CLIENT_ORIGIN, 'content-type': 'application/json' }),
          ...(method !== 'GET' ? { 'x-csrf-token': session.csrfToken } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    const listAs = async (session, params = '') => {
      const response = await call(session, 'GET', `/api/v1/shipments${params ? `?${params}` : ''}`);
      return { response, body: await response.json() };
    };

    const mapAs = async (session, params = '') => {
      const response = await call(
        session,
        'GET',
        `/api/v1/map/shipments${params ? `?${params}` : ''}`,
      );
      return { response, body: await response.json() };
    };

    const references = (body) => body.shipments.map((shipment) => shipment.reference);

    const createShipmentAs = (session, fields) =>
      call(session, 'POST', '/api/v1/shipments', {
        mode: 'live',
        origin: { point: KOLKATA, label: 'Kolkata distribution centre' },
        destination: { point: MUMBAI, label: 'Mumbai hub' },
        ...fields,
      });

    const setLocation = (shipmentId, point) =>
      db.collection('shipments').updateOne(
        { _id: new ObjectId(shipmentId) },
        {
          $set: {
            currentLocation: point,
            locationType: 'operator_reported',
            locationObservedAt: new Date(),
          },
        },
      );

    try {
      const dispatcherSession = await login('dispatcher@filters.test');
      const managerSession = await login('manager@filters.test');
      const viewerSession = await login('viewer@filters.test');
      const foreignSession = await login('admin@contoso.test');

      const flt1 = await (
        await createShipmentAs(dispatcherSession, {
          reference: 'FLT-1',
          carrierId: String(northwind._id),
        })
      ).json();
      const flt2 = await (
        await createShipmentAs(dispatcherSession, {
          reference: 'FLT-2',
          carrierId: String(blueDart._id),
          origin: { point: DELHI, label: 'Delhi origin' },
          destination: { point: KOLKATA, label: 'Kolkata destination' },
        })
      ).json();
      const flt3 = await (
        await createShipmentAs(dispatcherSession, {
          reference: 'FLT-3',
          mode: 'simulation',
          carrierId: String(northwind._id),
        })
      ).json();
      const foreign = await (
        await createShipmentAs(foreignSession, {
          reference: 'FLT-9',
          origin: { point: KOLKATA, label: 'Kolkata origin' },
          destination: { point: MUMBAI, label: 'Mumbai destination' },
        })
      ).json();

      await setLocation(flt1.id, KOLKATA);
      await setLocation(flt2.id, MUMBAI);
      await setLocation(flt3.id, KOLKATA);
      await setLocation(foreign.id, KOLKATA);

      await call(dispatcherSession, 'POST', `/api/v1/shipments/${flt1.id}/status`, {
        status: 'in_transit',
      });

      const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
      await db
        .collection('shipments')
        .updateOne({ _id: new ObjectId(flt2.id) }, { $set: { updatedAt: tenDaysAgo } });

      await t.test('lists shipments by status', async () => {
        const { response, body } = await listAs(dispatcherSession, 'status=in_transit');

        assert.equal(response.status, 200);
        assert.deepEqual(references(body), ['FLT-1']);

        const created = await listAs(dispatcherSession, 'status=created');
        assert.deepEqual(references(created.body).sort(), ['FLT-2', 'FLT-3']);
      });

      await t.test('lists shipments by mode', async () => {
        const { body } = await listAs(dispatcherSession, 'mode=simulation');
        assert.deepEqual(references(body), ['FLT-3']);
      });

      await t.test('lists shipments by carrier', async () => {
        const { body } = await listAs(dispatcherSession, `carrierId=${northwind._id}`);
        assert.deepEqual(references(body).sort(), ['FLT-1', 'FLT-3']);
      });

      await t.test('searches references in any case', async () => {
        const { body } = await listAs(dispatcherSession, 'search=flt-2');
        assert.deepEqual(references(body), ['FLT-2']);

        const missing = await listAs(dispatcherSession, 'search=no-such-reference');
        assert.deepEqual(references(missing.body), []);
      });

      await t.test('bounds the list by the last update time', async () => {
        const after = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const recent = await listAs(dispatcherSession, `updatedAfter=${encodeURIComponent(after)}`);
        assert.deepEqual(references(recent.body).sort(), ['FLT-1', 'FLT-3']);

        const before = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const old = await listAs(dispatcherSession, `updatedBefore=${encodeURIComponent(before)}`);
        assert.deepEqual(references(old.body), ['FLT-2']);
      });

      await t.test('combines filters', async () => {
        const { body } = await listAs(dispatcherSession, 'status=created&mode=live');
        assert.deepEqual(references(body), ['FLT-2']);
      });

      await t.test('rejects invalid filters before querying', async () => {
        const invalidStatus = await listAs(dispatcherSession, 'status=paused');
        assert.equal(invalidStatus.response.status, 400);
        assert.equal(invalidStatus.body.error.code, 'INVALID_INPUT');

        const invalidDate = await listAs(dispatcherSession, 'updatedAfter=not-a-date');
        assert.equal(invalidDate.response.status, 400);

        const invalidCarrier = await listAs(dispatcherSession, 'carrierId=bogus');
        assert.equal(invalidCarrier.response.status, 400);
      });

      await t.test('counts only viewport shipments for the active organization', async () => {
        const { response, body } = await mapAs(dispatcherSession, `bbox=${KOLKATA_BOX}`);

        assert.equal(response.status, 200);
        assert.deepEqual(references(body).sort(), ['FLT-1', 'FLT-3']);
        assert.equal(body.truncated, false);

        const mumbai = await mapAs(dispatcherSession, `bbox=${MUMBAI_BOX}`);
        assert.deepEqual(references(mumbai.body), ['FLT-2']);

        const foreignView = await mapAs(foreignSession, `bbox=${KOLKATA_BOX}`);
        assert.deepEqual(references(foreignView.body), ['FLT-9']);
      });

      await t.test('applies filters to the viewport query', async () => {
        const { body } = await mapAs(
          dispatcherSession,
          `bbox=${KOLKATA_BOX}&mode=live&status=in_transit`,
        );

        assert.deepEqual(references(body), ['FLT-1']);
      });

      await t.test('rejects an invalid viewport', async () => {
        const missing = await mapAs(dispatcherSession);
        assert.equal(missing.response.status, 400);
        assert.equal(missing.body.error.code, 'INVALID_INPUT');

        const inverted = await mapAs(dispatcherSession, 'bbox=88.6,22.4,88.2,22.8');
        assert.equal(inverted.response.status, 400);

        const outOfRange = await mapAs(dispatcherSession, 'bbox=-200,22.4,88.2,22.8');
        assert.equal(outOfRange.response.status, 400);
      });

      await t.test('requires a session for the viewport query', async () => {
        const response = await fetch(`${base}/api/v1/map/shipments?bbox=${KOLKATA_BOX}`);

        assert.equal(response.status, 401);
        assert.equal((await response.json()).error.code, 'AUTH_REQUIRED');
      });

      await t.test('creates carriers for the active organization', async () => {
        const response = await call(managerSession, 'POST', '/api/v1/carriers', {
          name: 'Gati Freight',
        });
        const body = await response.json();

        assert.equal(response.status, 201);
        assert.equal(body.name, 'Gati Freight');
        assert.equal(response.headers.get('location'), `/api/v1/carriers/${body.id}`);

        const list = await call(managerSession, 'GET', '/api/v1/carriers');
        assert.deepEqual(
          (await list.json()).carriers.map((carrier) => carrier.name),
          ['Blue Dart Freight', 'Gati Freight', 'Northwind Freight'],
        );

        const viewerAttempt = await call(viewerSession, 'POST', '/api/v1/carriers', {
          name: 'Viewer Freight',
        });
        assert.equal(viewerAttempt.status, 403);
        assert.equal((await viewerAttempt.json()).error.code, 'PERMISSION_DENIED');

        const dispatcherAttempt = await call(dispatcherSession, 'POST', '/api/v1/carriers', {
          name: 'Dispatcher Freight',
        });
        assert.equal(dispatcherAttempt.status, 403);

        const blank = await call(managerSession, 'POST', '/api/v1/carriers', { name: '  ' });
        assert.equal(blank.status, 400);
        assert.equal((await blank.json()).error.code, 'INVALID_INPUT');
      });

      await t.test('returns audit records to privileged roles only', async () => {
        const response = await call(managerSession, 'GET', `/api/v1/shipments/${flt1.id}/audit`);
        const body = await response.json();

        assert.equal(response.status, 200);
        assert.equal(body.entries.length, 2);
        assert.deepEqual(
          body.entries.map((entry) => entry.action),
          ['shipment.created', 'shipment.status_changed'],
        );
        assert.equal(body.entries[0].actorType, 'user');
        assert.ok(
          body.entries.every((entry) => !Number.isNaN(new Date(entry.occurredAt).getTime())),
        );

        const dispatcherAttempt = await call(
          dispatcherSession,
          'GET',
          `/api/v1/shipments/${flt1.id}/audit`,
        );
        assert.equal(dispatcherAttempt.status, 403);
        assert.equal((await dispatcherAttempt.json()).error.code, 'PERMISSION_DENIED');

        const viewerAttempt = await call(
          viewerSession,
          'GET',
          `/api/v1/shipments/${flt1.id}/audit`,
        );
        assert.equal(viewerAttempt.status, 403);

        const foreignAttempt = await call(
          foreignSession,
          'GET',
          `/api/v1/shipments/${flt1.id}/audit`,
        );
        assert.equal(foreignAttempt.status, 404);
      });

      await t.test('refuses carrier creation without the CSRF header', async () => {
        const response = await fetch(`${base}/api/v1/carriers`, {
          method: 'POST',
          headers: {
            cookie: managerSession.cookie,
            origin: CLIENT_ORIGIN,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ name: 'CSRF Freight' }),
        });

        assert.equal(response.status, 403);
        assert.equal((await response.json()).error.code, 'CSRF_REJECTED');
      });
    } finally {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
      await resetTestDatabase(db);
      await client.close();
    }
  },
);
