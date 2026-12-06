import { Server } from 'socket.io';
import { COOKIE_SESSION, parseCookies } from '../auth/cookies.js';
import { hasPermission, PERMISSIONS } from '../auth/permissions.js';
import { isSessionExpired } from '../auth/sessionPolicy.js';
import { createAuthStore } from '../auth/store.js';
import { toObjectId } from '../lib/ids.js';
import { createShipmentStore } from '../store/shipments.js';
import { CURSOR_RETENTION_MS, receivedAtMillis } from './cursor.js';
import { toSocketTrackingEvent } from './format.js';
import { orgRoom, shipmentRoom } from './rooms.js';

const NAMESPACE = '/events';
const MESSAGE_WINDOW_MS = 60 * 1000;

export const REALTIME_LIMITS = Object.freeze({
  maxRoomsPerSocket: 20,
  maxMessagesPerWindow: 240,
  maxShipmentIdLength: 64,
  maxMessageBytes: 16 * 1024,
  replayLimit: 200,
  rejectFlushMs: 40,
});

export function createRealtimeGateway({ httpServer, config, db, logger } = {}) {
  if (!httpServer) throw new Error('createRealtimeGateway requires an HTTP server.');
  if (!db) throw new Error('createRealtimeGateway requires a database handle.');

  const authStore = createAuthStore(db);
  const shipments = createShipmentStore(db);
  const trackingEvents = db.collection('trackingEvents');
  const sessions = db.collection('sessions');

  const io = new Server(httpServer, {
    serveClient: false,
    maxHttpBufferSize: REALTIME_LIMITS.maxMessageBytes,
    cors: { origin: config?.clientOrigin, credentials: true },
    allowRequest: (request, callback) => {
      const origin = request.headers.origin;
      const allowed = origin === undefined || origin === config?.clientOrigin;
      callback(allowed ? null : 'Origin not allowed', allowed);
    },
  });

  const nsp = io.of(NAMESPACE);
  let closed = false;

  nsp.on('connection', (socket) => {
    socket.data.subscriptions = new Map();
    socket.data.budget = { windowStart: Date.now(), count: 0 };
    socket.data.auth = null;
    socket.data.authRejected = false;
    socket.data.authenticating = authenticate(socket);

    socket.on('subscribe', (payload, ack) => {
      handleSubscribe(socket, payload, ack).catch((error) => {
        logger?.error?.('realtime subscribe failed', { code: safeCode(error) });
        if (typeof ack === 'function') ack({ ok: false, code: 'PERMISSION_DENIED' });
      });
    });

    socket.on('resume', (payload, ack) => {
      handleResume(socket, payload, ack).catch((error) => {
        logger?.error?.('realtime resume failed', { code: safeCode(error) });
        if (typeof ack === 'function') ack({ ok: false, code: 'REPLAY_FAILED' });
      });
    });

    socket.data.authenticating
      .then((auth) => {
        if (auth) return;
        rejectSocket(socket, 'AUTH_REQUIRED', 'Sign in is required.');
      })
      .catch((error) => {
        logger?.error?.('realtime handshake failed', { code: safeCode(error) });
        rejectSocket(socket, 'AUTH_REQUIRED', 'Sign in is required.');
      });
  });

  async function authenticate(socket) {
    const cookies = parseCookies(socket.handshake.headers.cookie);
    const token = cookies[COOKIE_SESSION];
    if (!token) return null;

    const session = await authStore.findSession(token);
    if (!session) return null;

    const user = await authStore.findUserById(session.userId);
    if (!user || user.status !== 'active') return null;

    await authStore.touchSession(session);

    const auth = {
      sessionId: String(session._id),
      session,
      user,
      membership: await currentMembership(user, session),
    };
    socket.data.auth = auth;
    return auth;
  }

  async function currentAuth(socket) {
    if (socket.data.authRejected) return null;

    if (socket.data.auth) {
      const auth = await revalidate(socket.data.auth);
      socket.data.auth = auth;
      if (!auth) socket.data.authRejected = true;
      return auth;
    }

    // A message can arrive before the handshake lookup finishes; await it
    // rather than treating the socket as anonymous.
    return socket.data.authenticating;
  }

  async function revalidate(auth) {
    // Re-read the session by id: a logout or administrative revocation sets
    // revokedAt, and the socket must stop within the same message, not on the
    // next handshake.
    const session = await sessions.findOne({ _id: auth.session._id, revokedAt: null });
    if (!session || isSessionExpired(session)) return null;

    const user = await authStore.findUserById(session.userId);
    if (!user || user.status !== 'active') return null;

    return {
      sessionId: String(session._id),
      session,
      user,
      membership: await currentMembership(user, session),
    };
  }

  function currentMembership(user, session) {
    if (!session.activeOrganizationId) return Promise.resolve(null);
    return authStore.findMembership(user._id, session.activeOrganizationId);
  }

  async function handleSubscribe(socket, payload, ack) {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!consumeBudget(socket)) {
      rejectSocket(socket, 'RATE_LIMITED', 'Too many messages on this connection.');
      return;
    }

    const scope = payload?.scope;
    if (scope !== 'organization' && scope !== 'shipment') {
      respond({ ok: false, code: 'INVALID_SCOPE' });
      return;
    }

    const auth = await requireReadable(socket, respond);
    if (!auth) return;

    const organizationId = String(auth.session.activeOrganizationId);
    let room;
    let cursor;
    let shipmentId = null;

    if (scope === 'organization') {
      room = orgRoom(organizationId);
      cursor = Date.now();
    } else {
      const requested = payload?.shipmentId;
      if (
        typeof requested !== 'string' ||
        requested.length === 0 ||
        requested.length > REALTIME_LIMITS.maxShipmentIdLength
      ) {
        respond({ ok: false, code: 'INVALID_SCOPE' });
        return;
      }

      const shipment = await shipments.findById({ organizationId, shipmentId: requested });
      if (!shipment) {
        respond({ ok: false, code: 'PERMISSION_DENIED' });
        return;
      }

      shipmentId = String(shipment._id);
      room = shipmentRoom(shipmentId);
      cursor = Number.isInteger(shipment.lastEventSequence) ? shipment.lastEventSequence : 0;
    }

    const subscriptions = socket.data.subscriptions;
    if (!subscriptions.has(room) && subscriptions.size >= REALTIME_LIMITS.maxRoomsPerSocket) {
      respond({ ok: false, code: 'PERMISSION_DENIED' });
      return;
    }

    await socket.join(room);
    socket.data.subscriptions.set(room, { scope, organizationId, shipmentId });
    respond({ ok: true, room, cursor });
  }

  async function handleResume(socket, payload, ack) {
    const respond = typeof ack === 'function' ? ack : () => {};
    if (!consumeBudget(socket)) {
      rejectSocket(socket, 'RATE_LIMITED', 'Too many messages on this connection.');
      return;
    }

    const auth = await requireReadable(socket, respond);
    if (!auth) return;

    const cursor = payload?.cursor;
    if (!Number.isInteger(cursor) || cursor < 0) {
      socket.emit('resync-required', { reason: 'INVALID_CURSOR' });
      respond({ ok: true, replayed: 0 });
      return;
    }

    let replayed = 0;
    for (const subscription of socket.data.subscriptions.values()) {
      if (subscription.scope === 'organization') {
        replayed += await replayOrganization(socket, subscription, cursor);
      } else {
        replayed += await replayShipment(socket, subscription, cursor);
      }
    }
    respond({ ok: true, replayed });
  }

  async function requireReadable(socket, respond) {
    const auth = await currentAuth(socket);
    if (!auth) {
      rejectSocket(socket, 'AUTH_REQUIRED', 'Sign in is required.');
      return null;
    }
    if (!auth.membership || !hasPermission(auth.membership.role, PERMISSIONS.SHIPMENT_READ)) {
      respond({ ok: false, code: 'PERMISSION_DENIED' });
      return null;
    }
    return auth;
  }

  async function replayOrganization(socket, subscription, cursor) {
    if (Date.now() - cursor > CURSOR_RETENTION_MS) {
      socket.emit('resync-required', { reason: 'CURSOR_TOO_OLD' });
      return 0;
    }

    const organizationId = toObjectId(subscription.organizationId);
    if (!organizationId) {
      socket.emit('resync-required', { reason: 'INVALID_SCOPE' });
      return 0;
    }

    const rows = await trackingEvents
      .find({ organizationId, receivedAt: { $gt: new Date(cursor) } })
      .sort({ receivedAt: 1, _id: 1 })
      .limit(REALTIME_LIMITS.replayLimit + 1)
      .toArray();

    if (rows.length > REALTIME_LIMITS.replayLimit) {
      socket.emit('resync-required', { reason: 'REPLAY_LIMIT_EXCEEDED' });
      return 0;
    }

    for (const row of rows) {
      emitTrackingEvent(socket, receivedAtMillis(row), row);
    }
    return rows.length;
  }

  async function replayShipment(socket, subscription, cursor) {
    const organizationId = toObjectId(subscription.organizationId);
    const shipmentId = toObjectId(subscription.shipmentId);
    if (!organizationId || !shipmentId) {
      socket.emit('resync-required', { reason: 'INVALID_SCOPE' });
      return 0;
    }

    const shipment = await shipments.findById({ organizationId, shipmentId });
    if (!shipment) {
      socket.emit('resync-required', { reason: 'SUBSCRIPTION_REVOKED' });
      return 0;
    }

    // The shipment cursor is a per-shipment sequence, so a gap is exact as long
    // as the missing window is bounded. listEvents is the store's timeline read;
    // a history larger than one window falls back to an equally
    // organization-scoped bounded query.
    const latest = Number.isInteger(shipment.lastEventSequence) ? shipment.lastEventSequence : 0;
    if (latest - cursor > REALTIME_LIMITS.replayLimit) {
      socket.emit('resync-required', { reason: 'CURSOR_TOO_OLD' });
      return 0;
    }

    const missed =
      latest <= REALTIME_LIMITS.replayLimit
        ? (
            await shipments.listEvents({
              organizationId,
              shipmentId,
              limit: REALTIME_LIMITS.replayLimit,
            })
          ).filter((event) => Number.isInteger(event.sequence) && event.sequence > cursor)
        : await trackingEvents
            .find({ organizationId, shipmentId, sequence: { $gt: cursor } })
            .sort({ sequence: 1 })
            .limit(REALTIME_LIMITS.replayLimit + 1)
            .toArray();

    if (missed.length > REALTIME_LIMITS.replayLimit) {
      socket.emit('resync-required', { reason: 'REPLAY_LIMIT_EXCEEDED' });
      return 0;
    }

    for (const event of missed) {
      emitTrackingEvent(socket, event.sequence, event);
    }
    return missed.length;
  }

  function emitTrackingEvent(socket, cursor, event) {
    socket.emit('tracking-event', { cursor, event: toSocketTrackingEvent(event) });
  }

  function consumeBudget(socket) {
    const budget = socket.data.budget;
    if (!budget) return false;

    const now = Date.now();
    if (now - budget.windowStart >= MESSAGE_WINDOW_MS) {
      budget.windowStart = now;
      budget.count = 0;
    }
    budget.count += 1;
    return budget.count <= REALTIME_LIMITS.maxMessagesPerWindow;
  }

  function rejectSocket(socket, code, message) {
    if (!socket.connected || socket.data.rejecting) return;
    socket.data.rejecting = true;
    socket.emit('error', { code, message });
    const timer = setTimeout(() => socket.disconnect(true), REALTIME_LIMITS.rejectFlushMs);
    timer.unref?.();
  }

  function emitToRoom(room, name, payload) {
    if (closed || typeof room !== 'string' || room.length === 0) return false;
    nsp.to(room).emit(name, payload);
    return true;
  }

  // Async because a socket can be connected before its handshake lookup has
  // finished; the pending authentication is awaited so a just-connected socket
  // is not missed during a revocation.
  async function disconnectSession(sessionId) {
    const target = sessionId === undefined || sessionId === null ? '' : String(sessionId);
    if (!target) return 0;

    let disconnected = 0;
    for (const socket of nsp.sockets.values()) {
      const auth = socket.data.auth ?? (await socket.data.authenticating.catch(() => null));
      if (!auth || auth.sessionId !== target) continue;
      disconnected += 1;
      rejectSocket(socket, 'SESSION_REVOKED', 'Your session is no longer active.');
    }
    return disconnected;
  }

  function close() {
    if (closed) return;
    closed = true;
    for (const socket of nsp.sockets.values()) socket.disconnect(true);
  }

  return {
    io,
    namespace: nsp,
    limits: REALTIME_LIMITS,
    emitToRoom,
    disconnectSession,
    close,
  };
}

function safeCode(error) {
  return typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'UNKNOWN_ERROR';
}
