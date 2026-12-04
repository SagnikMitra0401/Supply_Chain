import { statusMeta } from './markers.js';

export function eventSummary(event) {
  if (!event) return 'Operational event';

  if (event.eventType === 'shipment.created') return 'Shipment created';
  if (event.eventType === 'shipment.carrier_assigned') return 'Carrier assigned';

  if (event.eventType === 'shipment.status_changed') {
    const from = statusMeta(event.fromStatus).label.toLowerCase();
    const to = statusMeta(event.toStatus).label.toLowerCase();
    return `Status changed from ${from} to ${to}`;
  }

  return 'Operational event';
}

export function actorLabel(event) {
  if (!event) return 'Unknown actor';
  return event.actorType === 'system' ? 'System' : 'Operator';
}

export function auditSummary(entry) {
  if (!entry) return 'Audit record';

  if (entry.action === 'shipment.created') return 'Shipment created';
  if (entry.action === 'shipment.carrier_assigned') {
    return 'Carrier assignment recorded';
  }
  if (entry.action === 'shipment.status_changed') return 'Status change recorded';

  return 'Operational change recorded';
}
