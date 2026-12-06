import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { createRealtimePublisher } from '../../src/realtime/publisher.js';

function fakeGateway() {
  const emitted = [];
  return {
    emitted,
    emitToRoom(room, name, payload) {
      emitted.push({ room, name, payload });
      return true;
    },
  };
}

function event(overrides = {}) {
  const receivedAt = new Date('2026-12-06T10:00:00.000Z');
  return {
    _id: new ObjectId(),
    organizationId: new ObjectId(),
    shipmentId: new ObjectId(),
    eventId: 'event-1',
    eventType: 'shipment.note_added',
    sourceType: 'operator',
    occurredAt: new Date('2026-12-06T09:59:00.000Z'),
    receivedAt,
    sequence: 7,
    fromStatus: null,
    toStatus: null,
    note: 'note',
    actorType: 'system',
    location: null,
    locationType: 'unknown',
    ...overrides,
  };
}

test('publisher emits to the org room and the shipment room', () => {
  const gateway = fakeGateway();
  const publisher = createRealtimePublisher(gateway);
  const row = event();

  publisher.publish(row);

  assert.equal(gateway.emitted.length, 2);
  const [org, shipment] = gateway.emitted;
  assert.equal(org.room, `org:${row.organizationId}`);
  assert.equal(org.name, 'tracking-event');
  assert.equal(org.payload.cursor, row.receivedAt.getTime());
  assert.equal(org.payload.event.shipmentId, String(row.shipmentId));
  assert.equal(org.payload.event.id, String(row._id));

  assert.equal(shipment.room, `shipment:${row.shipmentId}`);
  assert.equal(shipment.payload.cursor, row.sequence);
});

test('publisher omits the shipment room and shipmentId when the event has none', () => {
  const gateway = fakeGateway();
  const publisher = createRealtimePublisher(gateway);

  publisher.publish(event({ shipmentId: null }));

  assert.equal(gateway.emitted.length, 1);
  assert.equal(gateway.emitted[0].room.startsWith('org:'), true);
  assert.equal('shipmentId' in gateway.emitted[0].payload.event, false);
});

test('publisher is a no-op without a gateway or an event', () => {
  assert.doesNotThrow(() => createRealtimePublisher(null).publish(event()));
  assert.doesNotThrow(() => createRealtimePublisher(undefined).publish(event()));
  assert.doesNotThrow(() => createRealtimePublisher(fakeGateway()).publish(null));
});

test('publisher propagates an emit failure so the relay can retry it', () => {
  const publisher = createRealtimePublisher({
    emitToRoom() {
      throw new Error('adapter failure');
    },
  });

  // The relay catches a publish error and schedules a retry; swallowing it here
  // would silently drop the notification instead.
  assert.throws(() => publisher.publish(event()), /adapter failure/);
});
