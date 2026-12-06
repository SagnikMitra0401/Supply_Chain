import { toTrackingEventResource } from '../http/resources/trackingEvents.js';

export function toSocketTrackingEvent(event) {
  const resource = toTrackingEventResource(event);
  if (event?.shipmentId) resource.shipmentId = String(event.shipmentId);
  return resource;
}
