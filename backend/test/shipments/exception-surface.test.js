import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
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

test('shipment exception acknowledge and resolve surface', { skip: SKIP }, async (t) => {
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
  const opsManager = await store.createUser({ email: 'ops@example.test', passwordHash });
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
    userId: opsManager._id,
    role: 'ops_manager',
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

  const createShipment = async (session, reference) => {
    const response = await call(session, 'POST', '/api/v1/shipments', {
      reference,
      mode: 'live',
      origin: { point: KOLKATA, label: 'Kolkata distribution centre' },
      destination: { point: MUMBAI, label: 'Mumbai hub' },
    });
    assert.equal(response.status, 201, `expected shipment ${reference} to be created`);
    return (await response.json()).id;
  };

  const moveTo = (session, shipmentId, status) =>
    call(session, 'POST', `/api/v1/shipments/${shipmentId}/status`, { status });

  const acknowledge = (session, shipmentId, body = {}) =>
    call(session, 'POST', `/api/v1/shipments/${shipmentId}/exception/acknowledge`, body);

  const resolve = (session, shipmentId, body = {}) =>
    call(session, 'POST', `/api/v1/shipments/${shipmentId}/exception/resolve`, body);

  const openExceptionShipment = async (session, reference) => {
    const shipmentId = await createShipment(session, reference);
    assert.equal((await moveTo(session, shipmentId, 'in_transit')).status, 200);
    const response = await moveTo(session, shipmentId, 'exception');
    assert.equal(response.status, 200);
    return shipmentId;
  };

  const eventsFor = async (session, shipmentId) => {
    const response = await call(session, 'GET', `/api/v1/shipments/${shipmentId}/events`);
    assert.equal(response.status, 200);
    return (await response.json()).events;
  };

  const auditFor = (shipmentId) =>
    db
      .collection('auditLogs')
      .find({ resourceId: new ObjectId(shipmentId) })
      .sort({ occurredAt: 1 })
      .toArray();

  const exceptionDocument = (shipmentId) =>
    db.collection('shipments').findOne({ _id: new ObjectId(shipmentId) });

  try {
    const dispatcherSession = await login('dispatcher@example.test');
    const opsSession = await login('ops@example.test');
    const viewerSession = await login('viewer@example.test');
    const foreignSession = await login('admin@contoso.test');

    await t.test('a new shipment carries no exception record', async () => {
      const shipmentId = await createShipment(dispatcherSession, 'EX-NULL');

      const response = await call(dispatcherSession, 'GET', `/api/v1/shipments/${shipmentId}`);
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.exception, null);
    });

    await t.test('a transition into exception opens a fresh record', async () => {
      const shipmentId = await createShipment(dispatcherSession, 'EX-OPEN');
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'in_transit')).status, 200);

      const response = await moveTo(dispatcherSession, shipmentId, 'exception');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.status, 'exception');
      assert.equal(body.exception.state, 'open');
      assert.equal(body.exception.openedBy, String(dispatcher._id));
      assert.ok(!Number.isNaN(new Date(body.exception.openedAt).getTime()));
      assert.equal(body.exception.acknowledgedAt, null);
      assert.equal(body.exception.acknowledgedBy, null);
      assert.equal(body.exception.resolvedAt, null);
      assert.equal(body.exception.resolvedBy, null);
      assert.equal(body.exception.resolutionNote, null);
    });

    await t.test('acknowledge moves an open exception to acknowledged', async () => {
      const shipmentId = await createShipment(dispatcherSession, 'EX-ACK');
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'in_transit')).status, 200);
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'exception')).status, 200);

      const response = await acknowledge(dispatcherSession, shipmentId, { note: ' seen at hub ' });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.status, 'exception');
      assert.equal(body.exception.state, 'acknowledged');
      assert.equal(body.exception.acknowledgedBy, String(dispatcher._id));
      assert.ok(!Number.isNaN(new Date(body.exception.acknowledgedAt).getTime()));
      assert.equal(body.exception.resolutionNote, null);

      const stored = await exceptionDocument(shipmentId);
      assert.equal(stored.exception.state, 'acknowledged');
      assert.equal(String(stored.exception.acknowledgedBy), String(dispatcher._id));

      const audits = (await auditFor(shipmentId)).filter(
        (entry) => entry.action === 'shipment.exception_acknowledged',
      );
      assert.equal(audits.length, 1);
      assert.equal(audits[0].reason, 'seen at hub');
      assert.equal(audits[0].metadata.previousState, 'open');
      assert.equal(audits[0].metadata.state, 'acknowledged');

      const events = (await eventsFor(dispatcherSession, shipmentId)).filter(
        (event) => event.eventType === 'shipment.exception_acknowledged',
      );
      assert.equal(events.length, 1);
      assert.equal(events[0].note, 'seen at hub');
    });

    await t.test('a second acknowledge is refused as not open', async () => {
      const shipmentId = await createShipment(dispatcherSession, 'EX-ACK-TWICE');
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'in_transit')).status, 200);
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'exception')).status, 200);
      assert.equal((await acknowledge(dispatcherSession, shipmentId)).status, 200);

      const response = await acknowledge(dispatcherSession, shipmentId);
      const body = await response.json();

      assert.equal(response.status, 409);
      assert.equal(body.error.code, 'EXCEPTION_NOT_OPEN');

      const events = (await eventsFor(dispatcherSession, shipmentId)).filter(
        (event) => event.eventType === 'shipment.exception_acknowledged',
      );
      assert.equal(events.length, 1, 'a refused acknowledge must not append an event');
    });

    await t.test('applies exactly one of two concurrent acknowledges', async () => {
      const shipmentId = await createShipment(dispatcherSession, 'EX-ACK-RACE');
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'in_transit')).status, 200);
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'exception')).status, 200);

      const [first, second] = await Promise.all([
        acknowledge(dispatcherSession, shipmentId),
        acknowledge(dispatcherSession, shipmentId),
      ]);

      assert.deepEqual(
        [first.status, second.status].sort((left, right) => left - right),
        [200, 409],
      );

      const events = (await eventsFor(dispatcherSession, shipmentId)).filter(
        (event) => event.eventType === 'shipment.exception_acknowledged',
      );
      assert.equal(events.length, 1);

      const stored = await exceptionDocument(shipmentId);
      assert.equal(stored.exception.state, 'acknowledged');
    });

    await t.test('resolve closes an open exception with a required note', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-RESOLVE-OPEN');

      const response = await resolve(opsSession, shipmentId, { note: 'Rerouted via Mumbai hub' });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.status, 'exception', 'resolve must not change the lifecycle status');
      assert.equal(body.exception.state, 'resolved');
      assert.equal(body.exception.resolutionNote, 'Rerouted via Mumbai hub');
      assert.equal(body.exception.resolvedBy, String(opsManager._id));
      assert.ok(!Number.isNaN(new Date(body.exception.resolvedAt).getTime()));

      const audits = (await auditFor(shipmentId)).filter(
        (entry) => entry.action === 'shipment.exception_resolved',
      );
      assert.equal(audits.length, 1);
      assert.equal(audits[0].reason, 'Rerouted via Mumbai hub');
      assert.equal(audits[0].metadata.previousState, 'open');
      assert.equal(audits[0].metadata.state, 'resolved');

      const events = (await eventsFor(dispatcherSession, shipmentId)).filter(
        (event) => event.eventType === 'shipment.exception_resolved',
      );
      assert.equal(events.length, 1);
      assert.equal(events[0].note, 'Rerouted via Mumbai hub');
    });

    await t.test('resolve works from an acknowledged exception', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-RESOLVE-ACK');
      assert.equal((await acknowledge(dispatcherSession, shipmentId)).status, 200);

      const response = await resolve(opsSession, shipmentId, { note: 'Delivery window agreed' });
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.exception.state, 'resolved');
      assert.equal(body.exception.acknowledgedBy, String(dispatcher._id));
      assert.equal(body.exception.resolutionNote, 'Delivery window agreed');

      const audits = (await auditFor(shipmentId)).filter(
        (entry) => entry.action === 'shipment.exception_resolved',
      );
      assert.equal(audits.length, 1);
      assert.equal(audits[0].metadata.previousState, 'acknowledged');
    });

    await t.test('resolve without a note is rejected before writing', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-RESOLVE-NONOTE');

      const response = await resolve(opsSession, shipmentId, {});
      const body = await response.json();

      assert.equal(response.status, 400);
      assert.equal(body.error.code, 'INVALID_INPUT');
      assert.match(body.error.message, /note is required/);

      const stored = await exceptionDocument(shipmentId);
      assert.equal(stored.exception.state, 'open');
    });

    await t.test('a resolved exception cannot be resolved again', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-RESOLVE-TWICE');
      assert.equal((await resolve(opsSession, shipmentId, { note: 'First fix' })).status, 200);

      const response = await resolve(opsSession, shipmentId, { note: 'Second fix' });
      const body = await response.json();

      assert.equal(response.status, 409);
      assert.equal(body.error.code, 'EXCEPTION_NOT_OPEN');

      const events = (await eventsFor(dispatcherSession, shipmentId)).filter(
        (event) => event.eventType === 'shipment.exception_resolved',
      );
      assert.equal(events.length, 1);
    });

    await t.test('a transition out of exception leaves the record untouched', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-LEAVE');
      const acknowledged = await (await acknowledge(dispatcherSession, shipmentId)).json();

      const response = await moveTo(dispatcherSession, shipmentId, 'in_transit');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.status, 'in_transit');
      assert.deepEqual(body.exception, acknowledged.exception);
    });

    await t.test('a later transition back into exception replaces the record', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-REOPEN');
      assert.equal((await acknowledge(dispatcherSession, shipmentId)).status, 200);
      assert.equal((await moveTo(dispatcherSession, shipmentId, 'in_transit')).status, 200);

      const response = await moveTo(dispatcherSession, shipmentId, 'exception');
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.equal(body.exception.state, 'open');
      assert.equal(body.exception.acknowledgedAt, null);
      assert.equal(body.exception.openedBy, String(dispatcher._id));
    });

    await t.test('a viewer is denied both exception commands', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-VIEWER');

      const acknowledgeResponse = await acknowledge(viewerSession, shipmentId);
      assert.equal(acknowledgeResponse.status, 403);
      assert.equal((await acknowledgeResponse.json()).error.code, 'PERMISSION_DENIED');

      const resolveResponse = await resolve(viewerSession, shipmentId, { note: 'Not allowed' });
      assert.equal(resolveResponse.status, 403);
      assert.equal((await resolveResponse.json()).error.code, 'PERMISSION_DENIED');
    });

    await t.test('a dispatcher may acknowledge but not resolve', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-DISPATCH');

      const acknowledgeResponse = await acknowledge(dispatcherSession, shipmentId, {
        note: 'Seen',
      });
      assert.equal(acknowledgeResponse.status, 200);

      const resolveResponse = await resolve(dispatcherSession, shipmentId, { note: 'Not allowed' });
      assert.equal(resolveResponse.status, 403);
      assert.equal((await resolveResponse.json()).error.code, 'PERMISSION_DENIED');
    });

    await t.test('a foreign organization cannot acknowledge or resolve', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-FOREIGN');

      const acknowledgeResponse = await acknowledge(foreignSession, shipmentId);
      assert.equal(acknowledgeResponse.status, 404);
      assert.equal((await acknowledgeResponse.json()).error.code, 'SHIPMENT_NOT_FOUND');

      const resolveResponse = await resolve(foreignSession, shipmentId, { note: 'Not mine' });
      assert.equal(resolveResponse.status, 404);
      assert.equal((await resolveResponse.json()).error.code, 'SHIPMENT_NOT_FOUND');

      const stored = await exceptionDocument(shipmentId);
      assert.equal(stored.exception.state, 'open', 'a refused foreign write must not change state');
    });

    await t.test('the exception resource exposes ISO dates and string ids only', async () => {
      const shipmentId = await openExceptionShipment(dispatcherSession, 'EX-SHAPE');
      assert.equal(
        (await acknowledge(dispatcherSession, shipmentId, { note: 'Checked' })).status,
        200,
      );

      const response = await call(dispatcherSession, 'GET', `/api/v1/shipments/${shipmentId}`);
      const body = await response.json();

      assert.equal(response.status, 200);
      assert.deepEqual(Object.keys(body.exception).sort(), [
        'acknowledgedAt',
        'acknowledgedBy',
        'openedAt',
        'openedBy',
        'resolutionNote',
        'resolvedAt',
        'resolvedBy',
        'state',
      ]);
      assert.equal(typeof body.exception.openedBy, 'string');
      assert.equal(typeof body.exception.acknowledgedBy, 'string');
      assert.match(body.exception.openedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.match(body.exception.acknowledgedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      assert.equal(body.exception.openedBy, body.exception.acknowledgedBy);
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
