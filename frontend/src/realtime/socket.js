const EVENTS_NAMESPACE = '/events';
const SEEN_EVENT_LIMIT = 500;

function eventKey(event) {
  if (!event) return null;
  if (event.id) return event.id;
  if (event.eventId) return event.eventId;
  if (event.sequence !== undefined && event.sequence !== null) {
    return `${event.sequence}-${event.occurredAt ?? ''}`;
  }
  return null;
}

function eventsUrl(url) {
  const base = String(url ?? '').replace(/\/+$/, '');
  return `${base}${EVENTS_NAMESPACE}`;
}

async function defaultSocketFactory(url, options) {
  const { io } = await import('socket.io-client');
  return io(url, options);
}

// The socket only reports 'live' after the server acknowledges a subscription.
// A connected transport with no authorized room is not a live stream.
export function createRealtimeClient({
  url = '',
  scope = 'organization',
  shipmentId = null,
  onEvent,
  onResync,
  onStateChange,
  socketFactory,
} = {}) {
  let socket = null;
  let state = 'offline';
  let cursor = null;
  let closed = false;
  let starting = false;
  const seen = new Set();

  function setState(next) {
    if (state === next) return;
    state = next;
    onStateChange?.(next);
  }

  function subscriptionPayload() {
    if (scope === 'shipment' && shipmentId) return { scope, shipmentId };
    return { scope };
  }

  function subscribe(resumeFrom) {
    socket.emit('subscribe', subscriptionPayload(), (ack) => {
      if (!ack?.ok) {
        setState('offline');
        return;
      }

      if (resumeFrom === null && ack.cursor !== undefined && ack.cursor !== null) {
        cursor = ack.cursor;
      }
      setState('live');

      if (resumeFrom !== null) socket.emit('resume', { cursor: resumeFrom });
    });
  }

  function handleConnect() {
    const resumeFrom = cursor;
    subscribe(resumeFrom);
  }

  function applyTrackingEvent(payload) {
    const event = payload?.event;
    if (!event) return;

    const key = eventKey(event);
    if (key && seen.has(key)) return;

    onEvent?.(event, {
      cursor: payload.cursor ?? null,
      scope,
      shipmentId: event.shipmentId ?? (scope === 'shipment' ? shipmentId : null),
    });

    if (key) seen.add(key);
    if (seen.size > SEEN_EVENT_LIMIT) {
      // Cursors make long disconnects recoverable; the cache only needs to
      // cover at-least-once redelivery near the head of the stream.
      seen.delete(seen.values().next().value);
    }
    if (payload.cursor !== undefined && payload.cursor !== null) cursor = payload.cursor;
  }

  function bind(activeSocket) {
    activeSocket.on('connect', handleConnect);
    activeSocket.on('disconnect', () => setState('offline'));
    activeSocket.on('connect_error', () => setState('offline'));
    activeSocket.on('tracking-event', applyTrackingEvent);
    activeSocket.on('resync-required', (payload) => {
      cursor = null;
      onResync?.(payload?.reason ?? null);
    });
    activeSocket.on('error', (payload) => {
      if (payload?.code === 'AUTH_REQUIRED') setState('offline');
    });
  }

  async function connect() {
    if (closed || socket || starting) return;
    starting = true;
    setState('connecting');

    const factory = socketFactory ?? defaultSocketFactory;
    let created;
    try {
      created = await factory(eventsUrl(url), { withCredentials: true, autoConnect: false });
    } catch {
      starting = false;
      setState('offline');
      return;
    }
    starting = false;

    if (closed) {
      created?.disconnect?.();
      return;
    }

    socket = created;
    bind(socket);
    socket.connect?.();
  }

  function disconnect() {
    if (socket) socket.disconnect?.();
    socket = null;
    setState('offline');
  }

  function close() {
    closed = true;
    if (socket) socket.disconnect?.();
    socket = null;
    state = 'offline';
  }

  return {
    connect,
    disconnect,
    close,
    getState: () => state,
    getCursor: () => cursor,
  };
}
