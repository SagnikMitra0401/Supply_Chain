import { statusMeta } from './markers.js';

const SOURCE_LABELS = Object.freeze({
  carrier: 'Carrier system',
  gps: 'GPS device',
  operator: 'Operator',
  simulation: 'Simulation',
  system: 'System',
});

export function eventSummary(event) {
  if (!event) return 'Operational event';

  if (event.eventType === 'shipment.created') return 'Shipment created';
  if (event.eventType === 'shipment.carrier_assigned') return 'Carrier assigned';
  if (event.eventType === 'shipment.note_added') return 'Operational note added';
  if (event.eventType === 'shipment.exception_acknowledged') return 'Exception acknowledged';
  if (event.eventType === 'shipment.exception_resolved') return 'Exception resolved';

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

// Source type is part of the event contract (FR-SH-06). Missing means the
// backend did not record one, which is different from "unknown source".
export function sourceLabel(event) {
  const source = event?.sourceType;
  if (!source) return 'Source not recorded';
  return SOURCE_LABELS[source] ?? String(source);
}

// Received time is only worth a separate line when ingestion lagged occurrence
// by more than a minute; otherwise the single timestamp already tells the story.
export const RECEIVED_LAG_MS = 60 * 1000;

export function receivedLabel(event, lagMs = RECEIVED_LAG_MS) {
  const occurred = new Date(event?.occurredAt ?? NaN).getTime();
  const received = new Date(event?.receivedAt ?? NaN).getTime();

  if (!Number.isFinite(received)) return 'Received time not recorded';
  if (!Number.isFinite(occurred)) return `Received ${new Date(received).toLocaleString()}`;

  if (Math.abs(received - occurred) <= lagMs) return null;

  return `Received ${new Date(received).toLocaleString()} (after occurrence)`;
}

export function auditSummary(entry) {
  if (!entry) return 'Audit record';

  if (entry.action === 'shipment.created') return 'Shipment created';
  if (entry.action === 'shipment.carrier_assigned') {
    return 'Carrier assignment recorded';
  }
  if (entry.action === 'shipment.status_changed') return 'Status change recorded';
  if (entry.action === 'shipment.note_added') return 'Operational note recorded';
  if (entry.action === 'shipment.exception_acknowledged') return 'Exception acknowledged';
  if (entry.action === 'shipment.exception_resolved') return 'Exception resolved';

  return 'Operational change recorded';
}
