import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once as onceEvent } from 'node:events';
import { MongoClient, ObjectId } from 'mongodb';
import { io as createClient } from 'socket.io-client';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { createAuthStore } from '../../src/auth/store.js';
import { ensureIndexes } from '../../src/db/indexes.js';
import { hashPassword } from '../../src/auth/password.js';
import { createRealtimeGateway } from '../../src/realtime/gateway.js';
import { createRealtimePublisher } from '../../src/realtime/publisher.js';
import { CURSOR_RETENTION_MS } from '../../src/realtime/cursor.js';
import { createShipmentStore } from '../../src/store/shipments.js';
import { testDatabase, resetTestDatabase } from '../../testkit/testDatabase.js';

const MONGODB_URI = process.env.MONGODB_URI;
const SKIP = MONGODB_URI ? false : 'MONGODB_URI is not set';
const PASSWORD = 'correct horse battery staple';
const CLIENT_ORIGIN = 'http://localhost:5173';
const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

// autoConnect is off so listeners are attached before the first packet can
// race past them; each helper calls connect() explicitly.
function openSocket(base, { cookie = null, origin = CLIENT_ORIGIN } = {}) {
  const extraHeaders = {};
  if (cookie) extraHeaders.cookie = cookie;
  if (origin) extraHeaders.origin = origin;

  return createClient(`${base}/events`, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    autoConnect: false,
    extraHeaders,
  });
}

function nextEvent(socket, name, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(name, handler);
      reject(new Error(`timed out waiting for "${name}"`));
    }, timeoutMs);
    const handler = (...args) => {
      clearTimeout(timer);
      resolve(args.length > 1 ? args : args[0]);
    };
    socket.once(name, handler);
  });
}

function waitConnected(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out connecting')), 3000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function emitAck(socket, name, payload) {
  return new Promise((resolve) => socket.emit(name, payload, resolve));
}

function trackingEvent({
  organizationId,
  shipmentId,
  sequence,
  eventType = 'shipment.note_added',
}) {
  const now = new Date();
  return {
    organizationId: new ObjectId(organizationId),
    shipmentId: shipmentId ? new ObjectId(shipmentId) : null,
    eventId: randomUUID(),
    idempotencyKey: `${String(organizationId)}:operator:${randomUUID()}`,
    eventType,
    sourceType: 'operator',
    mode: 'live',
    occurredAt: now,
    effectiveAt: now,
    receivedAt: now,
    sequence,
    fromStatus: null,
    toStatus: null,
    carrierId: null,
    location: null,
    locationType: 'unknown',
    actorType: 'system',
    actorId: null,
    note: 'test event',
    correlationId: null,
    payload: {},
    schemaVersion: 1,
  };
}

test('realtime Socket.IO gateway authorization and replay', { skip: SKIP }, async (t) => {
  const { uri, name } = testDatabase(MONGODB_URI);
  assert.ok(name.endsWith('_test'), 'refusing to run destructive tests on a non-test database');

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  await client.connect();
  const db = client.db();
  await resetTestDatabase(db);
  await ensureIndexes(db);

  const authStore = createAuthStore(db);
  const shipmentStore = createShipmentStore(db);
  const passwordHash = await hashPassword(PASSWORD);

  const orgA = await authStore.createOrganization('Northwind Logistics');
  const orgB = await authStore.createOrganization('Contoso Freight');
  const dispatcher = await authStore.createUser({
    email: 'dispatcher@example.test',
    passwordHash,
  });
  const foreignAdmin = await authStore.createUser({
    email: 'admin@contoso.test',
    passwordHash,
  });
  await authStore.createMembership({
    organizationId: orgA._id,
    userId: dispatcher._id,
    role: 'dispatcher',
  });
  await authStore.createMembership({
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
    allowSimulation: true,
  };
  const logger = createLogger('error', { log() {}, error() {} });
  const app = createApp({ config, logger, checkDatabase: async () => ({ latencyMs: 1 }), db });

  const server = app.listen(0, '127.0.0.1');
  await onceEvent(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const gateway = createRealtimeGateway({ httpServer: server, config, db, logger });
  const publisher = createRealtimePublisher(gateway);

  const sockets = new Set();
  const track = (socket) => {
    sockets.add(socket);
    return socket;
  };

  const login = async (email) => {
    const response = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: CLIENT_ORIGIN },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    assert.equal(response.status, 200, `expected ${email} to sign in`);
    const body = await response.json();
    return {
      cookie: response.headers
        .getSetCookie()
        .map((line) => line.split(';')[0])
        .join('; '),
      csrfToken: body.csrfToken,
    };
  };

  try {
    const owner = await login('dispatcher@example.test');
    const foreign = await login('admin@contoso.test');

    const created = await fetch(`${base}/api/v1/shipments`, {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: CLIENT_ORIGIN,
        'content-type': 'application/json',
        'x-csrf-token': owner.csrfToken,
      },
      body: JSON.stringify({
        reference: 'RT-1',
        mode: 'live',
        origin: { point: KOLKATA, label: 'Kolkata distribution centre' },
        destination: { point: MUMBAI, label: 'Mumbai hub' },
      }),
    });
    assert.equal(created.status, 201);
    const shipment = await created.json();

    // Seed real history through the store's own document shape, then move the
    // shipment's sequence forward so replay has a gap to close.
    const seeded = await db
      .collection('trackingEvents')
      .insertMany([
        trackingEvent({ organizationId: orgA._id, shipmentId: shipment.id, sequence: 2 }),
        trackingEvent({ organizationId: orgA._id, shipmentId: shipment.id, sequence: 3 }),
        trackingEvent({ organizationId: orgA._id, shipmentId: shipment.id, sequence: 4 }),
      ]);
    await db
      .collection('shipments')
      .updateOne({ reference: 'RT-1' }, { $set: { lastEventSequence: 4 } });

    await t.test('rejects a socket with no session cookie', async () => {
      const socket = track(openSocket(base, { cookie: null }));
      const rejected = nextEvent(socket, 'error');
      socket.connect();

      assert.equal((await rejected).code, 'AUTH_REQUIRED');
      await nextEvent(socket, 'disconnect');
      socket.disconnect();
    });

    await t.test('rejects a handshake from a disallowed Origin', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie, origin: 'https://evil.test' }));
      const failed = waitConnected(socket);
      socket.connect();

      await assert.rejects(failed);
      assert.equal(socket.connected, false);
      socket.disconnect();
    });

    await t.test('derives the room itself and ignores a client-supplied room', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      const ack = await emitAck(socket, 'subscribe', {
        scope: 'organization',
        room: `shipment:${shipment.id}`,
      });

      assert.equal(ack.ok, true);
      assert.equal(ack.room, `org:${orgA._id}`);
      assert.equal(typeof ack.cursor, 'number');
      socket.disconnect();
    });

    await t.test('denies a foreign-org shipment with PERMISSION_DENIED', async () => {
      const socket = track(openSocket(base, { cookie: foreign.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      const ack = await emitAck(socket, 'subscribe', {
        scope: 'shipment',
        shipmentId: shipment.id,
      });

      assert.deepEqual(ack, { ok: false, code: 'PERMISSION_DENIED' });
      socket.disconnect();
    });

    await t.test('delivers to the owning org only', async () => {
      const ownerSocket = track(openSocket(base, { cookie: owner.cookie }));
      const otherSocket = track(openSocket(base, { cookie: foreign.cookie }));
      const connected = Promise.all([waitConnected(ownerSocket), waitConnected(otherSocket)]);
      ownerSocket.connect();
      otherSocket.connect();
      await connected;

      const ownerAck = await emitAck(ownerSocket, 'subscribe', {
        scope: 'shipment',
        shipmentId: shipment.id,
      });
      assert.equal(ownerAck.ok, true);
      assert.equal(ownerAck.room, `shipment:${shipment.id}`);

      const otherAck = await emitAck(otherSocket, 'subscribe', { scope: 'organization' });
      assert.equal(otherAck.ok, true);

      const received = nextEvent(ownerSocket, 'tracking-event');
      let leaked = false;
      otherSocket.once('tracking-event', () => {
        leaked = true;
      });

      const row = await db.collection('trackingEvents').findOne({ _id: seeded.insertedIds[0] });
      publisher.publish(row);

      const payload = await received;
      assert.equal(payload.cursor, 2);
      assert.equal(payload.event.shipmentId, shipment.id);
      assert.equal(payload.event.eventType, 'shipment.note_added');
      assert.equal(payload.event.id, String(row._id));

      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(leaked, false, 'a foreign organization must not receive the event');

      ownerSocket.disconnect();
      otherSocket.disconnect();
    });

    await t.test('replays missed shipment events after a cursor', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      const ack = await emitAck(socket, 'subscribe', {
        scope: 'shipment',
        shipmentId: shipment.id,
      });
      assert.equal(ack.cursor, 4);

      const seen = [];
      socket.on('tracking-event', (payload) => seen.push(payload));

      assert.equal((await emitAck(socket, 'resume', { cursor: 1 })).ok, true);

      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.deepEqual(
        seen.map((entry) => entry.cursor),
        [2, 3, 4],
      );
      assert.ok(seen.every((entry) => entry.event.shipmentId === shipment.id));
      socket.disconnect();
    });

    await t.test('replays organization events received after the subscribe cursor', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      const ack = await emitAck(socket, 'subscribe', { scope: 'organization' });
      assert.equal(ack.ok, true);

      const fresh = trackingEvent({
        organizationId: orgA._id,
        shipmentId: shipment.id,
        sequence: 6,
      });
      fresh.receivedAt = new Date(ack.cursor + 1000);
      const inserted = await db.collection('trackingEvents').insertOne(fresh);

      const received = nextEvent(socket, 'tracking-event');
      assert.equal((await emitAck(socket, 'resume', { cursor: ack.cursor })).ok, true);

      const payload = await received;
      assert.equal(payload.event.id, String(inserted.insertedId));
      assert.equal(payload.cursor, fresh.receivedAt.getTime());
      socket.disconnect();
    });

    await t.test('requires a resync when the organization cursor is too old', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      assert.equal((await emitAck(socket, 'subscribe', { scope: 'organization' })).ok, true);

      const resync = nextEvent(socket, 'resync-required');
      const ack = await emitAck(socket, 'resume', {
        cursor: Date.now() - CURSOR_RETENTION_MS - 60_000,
      });
      assert.equal(ack.ok, true);
      assert.deepEqual(await resync, { reason: 'CURSOR_TOO_OLD' });
      socket.disconnect();
    });

    await t.test('requires a resync when a shipment cursor is too far behind', async () => {
      const longShipment = await shipmentStore.create({
        organizationId: orgA._id,
        input: {
          reference: 'RT-LONG',
          mode: 'live',
          origin: { point: KOLKATA, label: 'Kolkata distribution centre' },
          destination: { point: MUMBAI, label: 'Mumbai hub' },
        },
      });
      const history = Array.from({ length: 250 }, (_, index) =>
        trackingEvent({
          organizationId: orgA._id,
          shipmentId: longShipment._id,
          sequence: index + 2,
        }),
      );
      await db.collection('trackingEvents').insertMany(history);
      await db
        .collection('shipments')
        .updateOne({ _id: longShipment._id }, { $set: { lastEventSequence: 251 } });

      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      assert.equal(
        (
          await emitAck(socket, 'subscribe', {
            scope: 'shipment',
            shipmentId: String(longShipment._id),
          })
        ).ok,
        true,
      );

      const resync = nextEvent(socket, 'resync-required');
      const ack = await emitAck(socket, 'resume', { cursor: 0 });
      assert.equal(ack.ok, true);
      assert.equal(ack.replayed, 0);
      assert.deepEqual(await resync, { reason: 'CURSOR_TOO_OLD' });
      socket.disconnect();
    });

    await t.test('does not leak another tenant on a forged room subscription', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      const ack = await emitAck(socket, 'subscribe', {
        scope: 'organization',
        room: `org:${orgB._id}`,
      });
      assert.equal(ack.room, `org:${orgA._id}`);

      let leaked = false;
      socket.once('tracking-event', () => {
        leaked = true;
      });
      publisher.publish(trackingEvent({ organizationId: orgB._id, shipmentId: null, sequence: 1 }));

      await new Promise((resolve) => setTimeout(resolve, 150));
      assert.equal(leaked, false);
      socket.disconnect();
    });

    await t.test('disconnects sockets belonging to a revoked session', async () => {
      const socket = track(openSocket(base, { cookie: owner.cookie }));
      const connected = waitConnected(socket);
      socket.connect();
      await connected;

      const session = await db
        .collection('sessions')
        .findOne({ userId: dispatcher._id, revokedAt: null });
      assert.ok(session);

      const disconnected = nextEvent(socket, 'disconnect');
      const count = await gateway.disconnectSession(String(session._id));
      assert.ok(count >= 1, 'the revoked session must have at least one socket closed');
      await disconnected;
    });
  } finally {
    for (const socket of sockets) socket.disconnect();
    gateway.close();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
    await resetTestDatabase(db);
    await client.close();
  }
});

test('publisher is a safe no-op without a gateway', () => {
  const publisher = createRealtimePublisher(null);
  assert.doesNotThrow(() =>
    publisher.publish({
      organizationId: '65f1a2b3c4d5e6f7a8b9c0d1',
      shipmentId: '65f1a2b3c4d5e6f7a8b9c0d2',
      sequence: 1,
    }),
  );
});
