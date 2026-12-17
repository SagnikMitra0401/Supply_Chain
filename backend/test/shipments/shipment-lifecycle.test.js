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

test('shipment lifecycle, carrier assignment and audit records', { skip: SKIP }, async (t) => {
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

  const northwind = await carrierStore.create({
    organizationId: orgA._id,
    input: { name: 'Northwind Freight' },
  });
  const blueDart = await carrierStore.create({
    organizationId: orgA._id,
    input: { name: 'Blue Dart Freight' },
  });
  const contoso = await carrierStore.create({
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

  const createShipmentAs = (session, reference, mode = 'live') =>
    call(session, 'POST', '/api/v1/shipments', {
      reference,
      mode,
      origin: { point: KOLKATA, label: 'Kolkata distribution centre' },
      destination: { point: MUMBAI, label: 'Mumbai hub' },
    });

  const readEventsAs = (session, shipmentId) =>
    call(session, 'GET', `/api/v1/shipments/${shipmentId}/events`);

  const auditFor = (shipmentId) =>
    db
      .collection('auditLogs')
      .find({ resourceId: new ObjectId(shipmentId) })
      .sort({ occurredAt: 1 })
      .toArray();

  try {
    let dispatcherSession;
    let viewerSession;
    let shipment;

    await t.test('requires a session to list carriers', async () => {
      const response = await fetch(`${base}/api/v1/carriers`);
      const body = await response.json();

      assert.equal(response.status, 401);
      assert.equal(body.error.code, 'AUTH_REQUIRED');
    });

    await t.test('lists only the active organization carriers', async () => {
      dispatcherSession = await login('dispatcher@example.test');

      const response = await call(dispatcherSession, 'GET', '/api/v1/carriers');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.deepEqual(
        body.carriers.map((carrier) => carrier.name),
        ['Blue Dart Freight', 'Northwind Freight'],
      );
      assert.equal(body.carriers[0].integrationType, 'manual');
      assert.equal(body.carriers[0].integrationStatus, 'not_configured');

      const foreignSession = await login('admin@contoso.test');
      const foreign = await call(foreignSession, 'GET', '/api/v1/carriers');

      assert.deepEqual(
        (await foreign.json()).carriers.map((carrier) => carrier.name),
        ['Contoso Freight'],
      );
    });

    await t.test('creates a shipment with a creation event and audit record', async () => {
      const response = await createShipmentAs(dispatcherSession, 'AB-12', 'live');
      const body = await response.json();

      assert.equal(response.status, 201);
      assert.equal(body.status, 'created');
      assert.deepEqual(body.allowedNextStatuses, ['in_transit', 'cancelled']);
      assert.equal(body.deliveredAt, null);
      shipment = body;

      const timeline = await (await readEventsAs(dispatcherSession, body.id)).json();

      assert.equal(timeline.events.length, 1);
      const [creation] = timeline.events;

      assert.equal(creation.eventType, 'shipment.created');
      assert.equal(creation.sequence, 1);
      assert.equal(creation.fromStatus, null);
      assert.equal(creation.toStatus, 'created');
      assert.equal(creation.actorType, 'user');
      assert.equal(creation.note, null);
      assert.ok(!Number.isNaN(new Date(creation.occurredAt).getTime()));

      // FR-SH-06: the timeline exposes source, occurrence and ingestion time.
      assert.equal(creation.sourceType, 'operator');
      assert.equal(creation.location, null);
      assert.ok(!Number.isNaN(new Date(creation.receivedAt).getTime()));
      assert.ok(
        new Date(creation.receivedAt).getTime() >= new Date(creation.occurredAt).getTime(),
        'receivedAt must be recorded independently of occurredAt',
      );

      const audits = await auditFor(body.id);
      assert.equal(audits.length, 1);
      assert.equal(audits[0].action, 'shipment.created');
      assert.equal(audits[0].actorType, 'user');
      assert.equal(String(audits[0].actorId), String(dispatcher._id));

      const raw = await db
        .collection('trackingEvents')
        .findOne({ shipmentId: new ObjectId(body.id) });
      assert.equal(String(raw.actorId), String(dispatcher._id));
      assert.equal(raw.mode, 'live');
      assert.equal(raw.sourceType, 'operator');
      assert.notEqual(
        raw.receivedAt.getTime(),
        raw.occurredAt.getTime(),
        'ingestion time must not be collapsed into occurrence time',
      );
    });

    await t.test('returns timeline events only for the owning organization', async () => {
      const foreignSession = await login('admin@contoso.test');

      const response = await readEventsAs(foreignSession, shipment.id);
      const body = await response.json();

      assert.equal(response.status, 404);
      assert.equal(body.error.code, 'SHIPMENT_NOT_FOUND');
    });

    await t.test('moves the shipment to in transit and appends the timeline', async () => {
      const response = await call(
        dispatcherSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/status`,
        { status: 'in_transit', note: 'Loaded at Kolkata distribution centre' },
      );
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.status, 'in_transit');
      assert.equal(body.deliveredAt, null);
      assert.deepEqual([...body.allowedNextStatuses].sort(), [
        'cancelled',
        'delayed',
        'delivered',
        'exception',
      ]);

      const timeline = await (await readEventsAs(dispatcherSession, shipment.id)).json();
      assert.equal(timeline.events.length, 2);

      const [creation, transition] = timeline.events;
      assert.equal(creation.eventType, 'shipment.created');
      assert.equal(transition.eventType, 'shipment.status_changed');
      assert.equal(transition.sequence, 2);
      assert.equal(transition.fromStatus, 'created');
      assert.equal(transition.toStatus, 'in_transit');
      assert.equal(transition.note, 'Loaded at Kolkata distribution centre');

      const audits = await auditFor(shipment.id);
      assert.equal(audits.length, 2);
      assert.equal(audits[1].action, 'shipment.status_changed');
      assert.equal(audits[1].reason, 'Loaded at Kolkata distribution centre');
    });

    await t.test('refuses a status change without the CSRF header', async () => {
      const response = await fetch(`${base}/api/v1/shipments/${shipment.id}/status`, {
        method: 'POST',
        headers: {
          cookie: dispatcherSession.cookie,
          origin: CLIENT_ORIGIN,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ status: 'delayed' }),
      });

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'CSRF_REJECTED');
    });

    await t.test('refuses an invalid transition without changing the shipment', async () => {
      const response = await call(
        dispatcherSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/status`,
        { status: 'created' },
      );
      const body = await response.json();

      assert.equal(response.status, 409);
      assert.equal(body.error.code, 'INVALID_TRANSITION');

      const current = await (
        await call(dispatcherSession, 'GET', `/api/v1/shipments/${shipment.id}`)
      ).json();
      assert.equal(current.status, 'in_transit');

      const timeline = await (await readEventsAs(dispatcherSession, shipment.id)).json();
      assert.equal(timeline.events.length, 2);
    });

    await t.test('refuses a viewer status change', async () => {
      viewerSession = await login('viewer@example.test');

      const response = await call(
        viewerSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/status`,
        { status: 'delayed' },
      );

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'PERMISSION_DENIED');
    });

    await t.test('applies exactly one of two concurrent transitions', async () => {
      const created = await (await createShipmentAs(dispatcherSession, 'AB-13')).json();

      const [first, second] = await Promise.all([
        call(dispatcherSession, 'POST', `/api/v1/shipments/${created.id}/status`, {
          status: 'in_transit',
        }),
        call(dispatcherSession, 'POST', `/api/v1/shipments/${created.id}/status`, {
          status: 'in_transit',
        }),
      ]);

      assert.deepEqual(
        [first.status, second.status].sort((left, right) => left - right),
        [200, 409],
      );

      const timeline = await (await readEventsAs(dispatcherSession, created.id)).json();
      assert.equal(timeline.events.length, 2);
      assert.equal(
        timeline.events.filter((event) => event.eventType === 'shipment.status_changed').length,
        1,
      );

      const stored = await db.collection('shipments').findOne({ _id: new ObjectId(created.id) });
      assert.equal(stored.status, 'in_transit');
      assert.equal(stored.lastEventSequence, 2);

      shipment.concurrentId = created.id;
    });

    await t.test('assigns an organization carrier and records the change', async () => {
      const response = await call(
        dispatcherSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/assign-carrier`,
        { carrierId: String(blueDart._id), note: 'Reassigned after a hub delay' },
      );
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.carrierId, String(blueDart._id));

      const timeline = await (await readEventsAs(dispatcherSession, shipment.id)).json();
      assert.equal(timeline.events.length, 3);

      const assignment = timeline.events[2];
      assert.equal(assignment.eventType, 'shipment.carrier_assigned');
      assert.equal(assignment.sequence, 3);
      assert.equal(assignment.note, 'Reassigned after a hub delay');

      const audits = await auditFor(shipment.id);
      const assignmentAudit = audits.filter(
        (audit) => audit.action === 'shipment.carrier_assigned',
      );
      assert.equal(assignmentAudit.length, 1);
      assert.equal(assignmentAudit[0].metadata.carrierId, String(blueDart._id));
      assert.equal(assignmentAudit[0].metadata.previousCarrierId, null);
    });

    await t.test('refuses a carrier from another organization', async () => {
      const response = await call(
        dispatcherSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/assign-carrier`,
        { carrierId: String(contoso._id) },
      );
      const body = await response.json();

      assert.equal(response.status, 404);
      assert.equal(body.error.code, 'CARRIER_NOT_FOUND');

      const current = await (
        await call(dispatcherSession, 'GET', `/api/v1/shipments/${shipment.id}`)
      ).json();
      assert.equal(current.carrierId, String(blueDart._id));
    });

    await t.test('refuses a viewer carrier assignment', async () => {
      const response = await call(
        viewerSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/assign-carrier`,
        { carrierId: String(northwind._id) },
      );

      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, 'PERMISSION_DENIED');
    });

    await t.test('hides lifecycle changes from another organization', async () => {
      const foreignSession = await login('admin@contoso.test');

      const status = await call(foreignSession, 'POST', `/api/v1/shipments/${shipment.id}/status`, {
        status: 'cancelled',
      });
      assert.equal(status.status, 404);
      assert.equal((await status.json()).error.code, 'SHIPMENT_NOT_FOUND');

      const assignment = await call(
        foreignSession,
        'POST',
        `/api/v1/shipments/${shipment.id}/assign-carrier`,
        { carrierId: String(contoso._id) },
      );
      assert.equal(assignment.status, 404);
    });

    await t.test('delivers the concurrent shipment and refuses further transitions', async () => {
      const delivered = await call(
        dispatcherSession,
        'POST',
        `/api/v1/shipments/${shipment.concurrentId}/status`,
        { status: 'delivered' },
      );
      const body = await delivered.json();

      assert.equal(delivered.status, 200);
      assert.equal(body.status, 'delivered');
      assert.ok(body.deliveredAt, 'expected a delivery timestamp');
      assert.ok(!Number.isNaN(new Date(body.deliveredAt).getTime()));
      assert.deepEqual(body.allowedNextStatuses, []);

      const after = await call(
        dispatcherSession,
        'POST',
        `/api/v1/shipments/${shipment.concurrentId}/status`,
        { status: 'cancelled' },
      );
      const afterBody = await after.json();

      assert.equal(after.status, 409);
      assert.equal(afterBody.error.code, 'INVALID_TRANSITION');

      const timeline = await (await readEventsAs(dispatcherSession, shipment.concurrentId)).json();
      assert.equal(timeline.events.length, 3);
      assert.equal(timeline.events[2].toStatus, 'delivered');
    });

    await t.test('treats a malformed shipment ID as not found', async () => {
      const response = await call(
        dispatcherSession,
        'GET',
        '/api/v1/shipments/not-an-object-id/events',
      );

      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, 'SHIPMENT_NOT_FOUND');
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
