import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient } from 'mongodb';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { testDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';
const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };

// ADR 0019: storage areas are organization-owned with a company-chosen name and optional
// capacity; hubs join a storage area rather than owning it.
test('organization-owned storage areas and hub membership', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI, 'storageareas');
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await db.dropDatabase();
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const orgA = await store.createOrganization('Northwind Logistics');
  const orgB = await store.createOrganization('Contoso Freight');
  const admin = await store.createUser({ email: 'admin@nw.test', passwordHash });
  const foreign = await store.createUser({ email: 'admin@co.test', passwordHash });
  const viewer = await store.createUser({ email: 'viewer@nw.test', passwordHash });
  await store.createMembership({ organizationId: orgA._id, userId: admin._id, role: 'org_admin' });
  await store.createMembership({ organizationId: orgA._id, userId: viewer._id, role: 'viewer' });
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
    rateLimit: { windowMs: 60_000, max: 20_000 },
  };
  const app = createApp({
    config,
    logger: createLogger('error', { log() {}, error() {} }),
    checkDatabase: async () => ({ latencyMs: 1 }),
    db,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const signIn = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    return {
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
      csrfToken: body.csrfToken,
    };
  };

  const call = (method, path, session, body) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        cookie: session.cookie,
        origin: CLIENT_ORIGIN,
        ...(body ? { 'content-type': 'application/json' } : {}),
        'x-csrf-token': session.csrfToken,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });

  const auth = await signIn('admin@nw.test');
  const foreignAuth = await signIn('admin@co.test');
  const viewerAuth = await signIn('viewer@nw.test');

  try {
    let storageAreaId;
    let hubId;

    await t.test('a company can create a storage area with a custom name', async () => {
      const response = await call('POST', '/api/v1/storage-areas', auth, {
        name: 'Bonded Store',
        capacityUnits: 400,
      });
      assert.equal(response.status, 201);
      const area = await response.json();
      storageAreaId = area.id;

      assert.equal(area.name, 'Bonded Store', 'the name is preserved, not forced to a vocabulary');
      assert.equal(area.capacityUnits, 400);
      assert.equal(area.uncapped, false);
    });

    await t.test('a storage area may be uncapped', async () => {
      const response = await call('POST', '/api/v1/storage-areas', auth, { name: 'Yard' });
      assert.equal(response.status, 201);
      const area = await response.json();

      assert.equal(area.capacityUnits, null);
      assert.equal(area.uncapped, true, 'the UI must be able to say uncapped, not show a limit');
    });

    await t.test('a duplicate storage area name in the same organization is rejected', async () => {
      const response = await call('POST', '/api/v1/storage-areas', auth, {
        name: 'Bonded Store',
        capacityUnits: 10,
      });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error.code, 'STORAGE_AREA_NAME_TAKEN');
    });

    await t.test('another organization may reuse the same storage area name', async () => {
      const response = await call('POST', '/api/v1/storage-areas', foreignAuth, { name: 'Bonded Store' });
      assert.equal(response.status, 201);
    });

    await t.test('a viewer cannot create a storage area', async () => {
      const response = await call('POST', '/api/v1/storage-areas', viewerAuth, { name: 'Nope' });
      assert.equal(response.status, 403);
    });

    await t.test('a hub joins a storage area', async () => {
      const hubResponse = await call('POST', '/api/v1/hubs', auth, {
        name: 'Kolkata Major',
        location: KOLKATA,
        tier: 'major',
      });
      hubId = (await hubResponse.json()).id;

      const response = await call('POST', `/api/v1/storage-areas/${storageAreaId}/hubs`, auth, { hubId });
      assert.equal(response.status, 200);
      const area = await response.json();
      assert.equal(area.hubs.length, 1);
      assert.equal(area.hubs[0].id, hubId);
      assert.equal(area.hubs[0].name, 'Kolkata Major');
    });

    await t.test('joining the same storage area twice is idempotent', async () => {
      await call('POST', `/api/v1/storage-areas/${storageAreaId}/hubs`, auth, { hubId });
      const response = await call('GET', '/api/v1/storage-areas', auth);
      const areas = (await response.json()).storageAreas;
      const area = areas.find((entry) => entry.id === storageAreaId);

      assert.equal(area.hubs.length, 1, 'a repeat join must not duplicate the membership');
    });

    await t.test('the hub lists the storage areas it joined', async () => {
      const response = await fetch(`${base}/api/v1/hubs/${hubId}/storage-areas`, {
        headers: { cookie: auth.cookie, origin: CLIENT_ORIGIN },
      });
      assert.equal(response.status, 200);
      const areas = (await response.json()).storageAreas;

      assert.equal(areas.length, 1);
      assert.equal(areas[0].name, 'Bonded Store');
    });

    await t.test('a second hub can join the same shared storage area', async () => {
      const second = await call('POST', '/api/v1/hubs', auth, {
        name: 'Kolkata Local',
        location: KOLKATA,
        tier: 'local',
      });
      const secondHubId = (await second.json()).id;

      await call('POST', `/api/v1/storage-areas/${storageAreaId}/hubs`, auth, { hubId: secondHubId });

      const response = await call('GET', '/api/v1/storage-areas', auth);
      const area = (await response.json()).storageAreas.find((entry) => entry.id === storageAreaId);

      assert.equal(area.hubs.length, 2, 'a storage area can serve several hubs');
    });

    await t.test('renaming a storage area keeps its capacity and membership', async () => {
      const response = await call('PATCH', `/api/v1/storage-areas/${storageAreaId}`, auth, {
        name: 'Customs Bond',
      });
      assert.equal(response.status, 200);
      const area = await response.json();

      assert.equal(area.name, 'Customs Bond');
      assert.equal(area.capacityUnits, 400, 'a rename must not clear the capacity');
    });

    await t.test('capacity can be changed, including to uncapped', async () => {
      const capped = await call('PATCH', `/api/v1/storage-areas/${storageAreaId}`, auth, { capacityUnits: 900 });
      assert.equal((await capped.json()).capacityUnits, 900);

      const uncapped = await call('PATCH', `/api/v1/storage-areas/${storageAreaId}`, auth, {
        capacityUnits: null,
      });
      const area = await uncapped.json();
      assert.equal(area.capacityUnits, null);
      assert.equal(area.uncapped, true);
    });

    await t.test('another organization cannot attach its hub to this storage area', async () => {
      const foreignHub = await call('POST', '/api/v1/hubs', foreignAuth, {
        name: 'Contoso Hub',
        location: KOLKATA,
      });
      const foreignHubId = (await foreignHub.json()).id;

      const response = await call('POST', `/api/v1/storage-areas/${storageAreaId}/hubs`, foreignAuth, {
        hubId: foreignHubId,
      });
      assert.equal(response.status, 404, 'the storage area is not visible to another tenant');
    });

    await t.test('a hub can leave a storage area when it holds no stock there', async () => {
      const response = await call('DELETE', `/api/v1/storage-areas/${storageAreaId}/hubs/${hubId}`, auth);
      assert.equal(response.status, 204);

      const areas = (await (await call('GET', '/api/v1/storage-areas', auth)).json()).storageAreas;
      const area = areas.find((entry) => entry.id === storageAreaId);
      assert.equal(area.hubs.length, 1, 'only the departing hub is removed');
    });

    await t.test('a hub holding stock cannot be removed from the storage area', async () => {
      await call('POST', `/api/v1/storage-areas/${storageAreaId}/hubs`, auth, { hubId });

      // Seed stock directly in the ledger for that hub and storage area.
      const { ObjectId } = await import('mongodb');
      const productId = new ObjectId();
      const batchId = new ObjectId();
      await db.collection('inventoryMovements').insertOne({
        organizationId: orgA._id,
        mode: 'live',
        hubId: new ObjectId(hubId),
        storageAreaId: new ObjectId(storageAreaId),
        productId,
        batchId,
        type: 'receipt',
        quantity: 5,
        direction: 1,
        createdAt: new Date(),
        effectiveAt: new Date(),
        occurredAt: new Date(),
      });

      const response = await call('DELETE', `/api/v1/storage-areas/${storageAreaId}/hubs/${hubId}`, auth);
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error.code, 'STORAGE_AREA_NOT_EMPTY');
    });
    // The old `/zones` paths stay as deprecated aliases for one release, so they
    // must behave exactly like `/storage-areas` until they are removed.
    await t.test('the legacy /zones list alias returns the same storage areas', async () => {
      const direct = await (await call('GET', '/api/v1/storage-areas', auth)).json();
      const aliasResponse = await call('GET', '/api/v1/zones', auth);
      assert.equal(aliasResponse.status, 200);
      const alias = await aliasResponse.json();

      assert.deepEqual(
        alias.storageAreas.map((entry) => entry.id).sort(),
        direct.storageAreas.map((entry) => entry.id).sort(),
      );
      assert.equal(alias.migrationRequired, false);
    });

    await t.test('the legacy /zones create alias creates a storage area', async () => {
      const response = await call('POST', '/api/v1/zones', auth, { name: 'Alias Yard' });
      assert.equal(response.status, 201);
      const area = await response.json();
      assert.equal(area.name, 'Alias Yard');
      assert.equal(area.uncapped, true);

      const listed = await (await call('GET', '/api/v1/storage-areas', auth)).json();
      assert.ok(listed.storageAreas.some((entry) => entry.id === area.id));
    });

    await t.test('the legacy hub aliases add and list a member hub', async () => {
      const created = await (
        await call('POST', '/api/v1/zones', auth, { name: 'Alias Bonded', capacityUnits: 12 })
      ).json();

      const joined = await call('POST', `/api/v1/zones/${created.id}/hubs`, auth, { hubId });
      assert.equal(joined.status, 200);

      const listed = await call('GET', `/api/v1/hubs/${hubId}/zones`, auth);
      assert.equal(listed.status, 200);
      const body = await listed.json();
      assert.ok(
        body.storageAreas.some((entry) => entry.id === created.id),
        'the deprecated hub alias lists the joined storage area',
      );
    });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});

// N6 guard: a database that has not run the migration still holds `zones`. The API
// must name that state instead of returning an empty list that looks like lost data.
test('a database with legacy zone collections reports the migration', { skip: SKIP }, async () => {
  const { uri, name } = testDatabase(MONGODB_URI, 'storageareaslegacy');
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await db.dropDatabase();
  await ensureIndexes(db);

  const store = createAuthStore(db);
  const passwordHash = await hashPassword(PASSWORD);
  const org = await store.createOrganization('Legacy Logistics');
  const admin = await store.createUser({ email: 'admin@legacy.test', passwordHash });
  await store.createMembership({ organizationId: org._id, userId: admin._id, role: 'org_admin' });

  // The pre-rename shape: a zone document and no storageAreas collection.
  await db.collection('zones').insertOne({ organizationId: org._id, name: 'Cold' });
  await db.collection('hubZones').insertOne({ organizationId: org._id, name: 'Cold' });

  const config = {
    nodeEnv: 'test',
    port: 0,
    mongodbUri: uri,
    clientOrigin: CLIENT_ORIGIN,
    logLevel: 'error',
    allowSimulation: true,
    rateLimit: { windowMs: 60_000, max: 20_000 },
  };
  const app = createApp({
    config,
    logger: createLogger('error', { log() {}, error() {} }),
    checkDatabase: async () => ({ latencyMs: 1 }),
    db,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;

  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
    body: JSON.stringify({ email: 'admin@legacy.test', password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const session = {
    cookie: login.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .join('; '),
    csrfToken: (await login.json()).csrfToken,
  };

  try {
    const response = await fetch(`${base}/api/v1/storage-areas`, {
      headers: { cookie: session.cookie, origin: CLIENT_ORIGIN },
    });
    assert.equal(response.status, 200);
    const body = await response.json();

    assert.deepEqual(body.storageAreas, []);
    assert.equal(body.migrationRequired, true, 'the empty list is named as a migration gap');
    assert.match(body.migrationHint, /migrate-storage-areas\.js --apply/);

    const alias = await fetch(`${base}/api/v1/zones`, {
      headers: { cookie: session.cookie, origin: CLIENT_ORIGIN },
    });
    assert.equal((await alias.json()).migrationRequired, true, 'the alias carries the same guard');
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await client.close();
  }
});
