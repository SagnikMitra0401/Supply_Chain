import { receivedAtMillis } from './cursor.js';
import { toSocketTrackingEvent } from './format.js';
import { orgRoom, shipmentRoom } from './rooms.js';

export function createRealtimePublisher(gateway) {
  function publish(event) {
    if (!event || !event.organizationId) return;
    if (!gateway || typeof gateway.emitToRoom !== 'function') return;

    const resource = toSocketTrackingEvent(event);
    gateway.emitToRoom(orgRoom(event.organizationId), 'tracking-event', {
      cursor: receivedAtMillis(event),
      event: resource,
    });

    if (event.shipmentId) {
      gateway.emitToRoom(shipmentRoom(event.shipmentId), 'tracking-event', {
        cursor: Number.isInteger(event.sequence) ? event.sequence : null,
        event: resource,
      });
    }
  }

  return { publish };
}
