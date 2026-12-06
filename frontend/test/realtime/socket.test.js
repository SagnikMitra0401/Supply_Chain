import { describe, expect, it, vi } from 'vitest';
import { createRealtimeClient } from '../../src/realtime/socket.js';

function fakeSocket() {
  const handlers = new Map();
  const emitted = [];

  return {
    on(name, handler) {
      const list = handlers.get(name) ?? [];
      list.push(handler);
      handlers.set(name, list);
    },
    emit(name, payload, ack) {
      emitted.push({ name, payload, ack });
    },
    disconnect: vi.fn(),
    connect: vi.fn(),
    trigger(name, payload) {
      for (const handler of handlers.get(name) ?? []) handler(payload);
    },
    emitted,
  };
}

function setup(overrides = {}) {
  const socket = fakeSocket();
  const onEvent = vi.fn();
  const onResync = vi.fn();
  const onStateChange = vi.fn();
  const client = createRealtimeClient({
    socketFactory: async () => socket,
    onEvent,
    onResync,
    onStateChange,
    ...overrides,
  });

  return { client, socket, onEvent, onResync, onStateChange };
}

function lastEmit(socket, name) {
  return socket.emitted.filter((entry) => entry.name === name).at(-1);
}

describe('realtime client', () => {
  it('connects on the /events namespace with credentials and subscribes after connect', async () => {
    const { client, socket } = setup();
    await client.connect();

    socket.trigger('connect');

    expect(socket.emitted[0].name).toBe('subscribe');
    expect(socket.emitted[0].payload).toEqual({ scope: 'organization' });
  });

  it('builds the namespace from the configured url', async () => {
    const socket = fakeSocket();
    const socketFactory = vi.fn(async () => socket);
    const client = createRealtimeClient({ url: 'http://api.test/', socketFactory });

    await client.connect();

    expect(socketFactory).toHaveBeenCalledWith('http://api.test/events', {
      withCredentials: true,
      autoConnect: false,
    });
  });

  it('reports live only after the server acknowledges the subscription', async () => {
    const { client, socket } = setup();
    await client.connect();

    expect(client.getState()).toBe('connecting');
    socket.trigger('connect');
    expect(client.getState()).toBe('connecting');

    lastEmit(socket, 'subscribe').ack({ ok: true, room: 'org:1', cursor: 4 });
    expect(client.getState()).toBe('live');
  });

  it('stays offline when the subscription is denied', async () => {
    const { client, socket, onStateChange } = setup();
    await client.connect();
    socket.trigger('connect');

    lastEmit(socket, 'subscribe').ack({ ok: false, code: 'PERMISSION_DENIED' });

    expect(client.getState()).toBe('offline');
    expect(onStateChange).toHaveBeenLastCalledWith('offline');
  });

  it('subscribes to a single shipment scope when asked', async () => {
    const { client, socket } = setup({ scope: 'shipment', shipmentId: 'shp-9' });
    await client.connect();
    socket.trigger('connect');

    expect(socket.emitted[0].payload).toEqual({ scope: 'shipment', shipmentId: 'shp-9' });
  });

  it('applies a repeated event id once', async () => {
    const { client, socket, onEvent } = setup();
    await client.connect();
    socket.trigger('connect');
    lastEmit(socket, 'subscribe').ack({ ok: true, room: 'org:1', cursor: 1 });

    const payload = { cursor: 2, event: { id: 'ev-1', sequence: 2 } };
    socket.trigger('tracking-event', payload);
    socket.trigger('tracking-event', payload);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent.mock.calls[0][0].id).toBe('ev-1');
    expect(client.getCursor()).toBe(2);
  });

  it('resumes from the last applied cursor after a reconnect', async () => {
    const { client, socket } = setup();
    await client.connect();
    socket.trigger('connect');
    lastEmit(socket, 'subscribe').ack({ ok: true, room: 'org:1', cursor: 1 });

    socket.trigger('tracking-event', { cursor: 7, event: { id: 'ev-7', sequence: 7 } });
    socket.trigger('disconnect');
    expect(client.getState()).toBe('offline');

    socket.trigger('connect');
    lastEmit(socket, 'subscribe').ack({ ok: true, room: 'org:1', cursor: 99 });

    expect(client.getState()).toBe('live');
    expect(lastEmit(socket, 'resume').payload).toEqual({ cursor: 7 });
    expect(client.getCursor()).toBe(7);
  });

  it('signals a full refetch when the server requires a resync', async () => {
    const { client, socket, onResync } = setup();
    await client.connect();
    socket.trigger('connect');
    lastEmit(socket, 'subscribe').ack({ ok: true, room: 'org:1', cursor: 3 });

    socket.trigger('resync-required', { reason: 'CURSOR_TOO_OLD' });

    expect(onResync).toHaveBeenCalledWith('CURSOR_TOO_OLD');
    expect(client.getCursor()).toBe(null);
  });

  it('reports offline on disconnect and after close', async () => {
    const { client, socket, onStateChange } = setup();
    await client.connect();
    socket.trigger('connect');
    lastEmit(socket, 'subscribe').ack({ ok: true, room: 'org:1', cursor: 1 });

    socket.trigger('disconnect');
    expect(client.getState()).toBe('offline');
    expect(onStateChange).toHaveBeenLastCalledWith('offline');

    client.close();
    expect(socket.disconnect).toHaveBeenCalled();
  });

  it('never reports live when the factory cannot load the transport', async () => {
    const client = createRealtimeClient({
      socketFactory: async () => {
        throw new Error('socket.io-client is not installed');
      },
    });

    await client.connect();

    expect(client.getState()).toBe('offline');
  });
});
