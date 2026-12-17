import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { FRESHNESS_STATES, parseShipmentFilters } from '../../src/domain/shipmentFilters.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };
const KOLKATA_BOX = '88.2,22.4,88.6,22.8';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

test('parses freshness as a documented enum', () => {
  for (const value of FRESHNESS_STATES) {
    assert.equal(parseShipmentFilters({ freshness: value }).freshness, value);
  }

  assert.equal(parseShipmentFilters({}).freshness, null);
  assert.equal(parseShipmentFilters({ freshness: '' }).freshness, null);
  assert.throws(() => parseShipmentFilters({ freshness: 'recent' }), /freshness must be one of/);
  assert.throws(
    () => parseShipmentFilters({ freshness: new Date().toISOString() }),
    /freshness must be one of/,
  );
});

test('location freshness filter classifies by server time', { skip: SKIP }, async (t) => {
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
  const owner = await store.createUser({ email: 'owner@freshness.test', passwordHash });
  const foreign = await store.createUser({ email: 'owner@contoso.test', passwordHash });

  await store.createMembership({ organizationId: orgA._id, userId: owner._id, role: 'org_admin' });
  await store.createMembership({
    organizationId: orgB._id,
    userId: foreign._id,
    role: 'org_admin',
  });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60000, max: 100000 },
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
        ...(method === 'GET' ? {} : { 'x-csrf-token': session.csrfToken }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const insertShipment = (organizationId, reference, location, observedAt) =>
    db.collection('shipments').insertOne({
      organizationId,
      reference,
      referenceNormalized: reference,
      mode: 'live',
      status: 'in_transit',
      carrierId: null,
      origin: { point: KOLKATA, label: 'Kolkata origin' },
      destination: { point: MUMBAI, label: 'Mumbai destination' },
      currentLocation: location,
      locationType: location ? 'gps' : 'unknown',
      locationObservedAt: observedAt,
      lastEventSequence: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

  const listAs = async (session, params) => {
    const response = await call(session, 'GET', `/api/v1/shipments?${params}`);
    return { response, body: await response.json() };
  };

  const mapAs = async (session, params) => {
    const response = await call(session, 'GET', `/api/v1/map/shipments?${params}`);
    return { response, body: await response.json() };
  };

  const references = (body) => body.shipments.map((shipment) => shipment.reference).sort();

  try {
    const ownerSession = await login('owner@freshness.test');
    const foreignSession = await login('owner@contoso.test');

    const now = Date.now();
    await insertShipment(orgA._id, 'FRESH-1', KOLKATA, new Date(now - 5 * MINUTE));
    await insertShipment(orgA._id, 'AGING-1', KOLKATA, new Date(now - 30 * MINUTE));
    await insertShipment(orgA._id, 'STALE-1', KOLKATA, new Date(now - 3 * HOUR));
    await insertShipment(orgA._id, 'UNKNOWN-NULL', null, null);
    await insertShipment(orgA._id, 'UNKNOWN-TIME', KOLKATA, null);
    await insertShipment(orgB._id, 'FOREIGN-1', KOLKATA, new Date(now - 3 * HOUR));

    await t.test('returns only shipments within the fresh window', async () => {
      const { response, body } = await listAs(ownerSession, 'freshness=fresh');

      assert.equal(response.status, 200);
      assert.deepEqual(references(body), ['FRESH-1']);
    });

    await t.test('returns only shipments in the aging window', async () => {
      const { body } = await listAs(ownerSession, 'freshness=aging');
      assert.deepEqual(references(body), ['AGING-1']);
    });

    await t.test('returns only shipments past the stale threshold', async () => {
      const { body } = await listAs(ownerSession, 'freshness=stale');
      assert.deepEqual(references(body), ['STALE-1']);
    });

    await t.test('treats a missing location or observation time as unknown', async () => {
      const { body } = await listAs(ownerSession, 'freshness=unknown');
      assert.deepEqual(references(body), ['UNKNOWN-NULL', 'UNKNOWN-TIME']);
    });

    await t.test('combines freshness with another filter', async () => {
      const { body } = await listAs(ownerSession, 'freshness=stale&mode=live');
      assert.deepEqual(references(body), ['STALE-1']);

      const simulated = await listAs(ownerSession, 'freshness=stale&mode=simulation');
      assert.deepEqual(references(simulated.body), []);
    });

    await t.test('applies freshness to the viewport query', async () => {
      const { response, body } = await mapAs(ownerSession, `bbox=${KOLKATA_BOX}&freshness=stale`);

      assert.equal(response.status, 200);
      assert.deepEqual(references(body), ['STALE-1']);
      assert.equal(body.truncated, false);

      const unknown = await mapAs(ownerSession, `bbox=${KOLKATA_BOX}&freshness=unknown`);
      assert.deepEqual(
        references(unknown.body),
        ['UNKNOWN-TIME'],
        'only a plottable shipment with no observation time can match inside the viewport',
      );
    });

    await t.test('never returns a foreign organization shipment', async () => {
      const { response, body } = await listAs(foreignSession, 'freshness=stale');

      assert.equal(response.status, 200);
      assert.deepEqual(references(body), ['FOREIGN-1']);

      const map = await mapAs(foreignSession, `bbox=${KOLKATA_BOX}&freshness=stale`);
      assert.deepEqual(references(map.body), ['FOREIGN-1']);
    });

    await t.test('rejects an unknown freshness value', async () => {
      const { response, body } = await listAs(ownerSession, 'freshness=recent');

      assert.equal(response.status, 400);
      assert.equal(body.error.code, 'INVALID_INPUT');
    });

    await t.test('does not accept a client-supplied cutoff timestamp', async () => {
      const response = await call(
        ownerSession,
        'GET',
        `/api/v1/shipments?freshness=${encodeURIComponent(new Date().toISOString())}`,
      );

      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, 'INVALID_INPUT');
    });

    await t.test(
      'stores the inserted foreign shipment scoped to its own organization',
      async () => {
        const stored = await db.collection('shipments').findOne({ reference: 'FOREIGN-1' });
        assert.equal(String(stored.organizationId), String(orgB._id));
        assert.ok(stored._id instanceof ObjectId);
      },
    );
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});
