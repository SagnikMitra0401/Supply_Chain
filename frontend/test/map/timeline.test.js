import { expect, test } from 'vitest';
import { actorLabel, auditSummary, eventSummary } from '../../src/map/timeline.js';

test('describes lifecycle events in operator language', () => {
  expect(eventSummary({ eventType: 'shipment.created' })).toBe('Shipment created');
  expect(eventSummary({ eventType: 'shipment.carrier_assigned' })).toBe('Carrier assigned');
  expect(
    eventSummary({
      eventType: 'shipment.status_changed',
      fromStatus: 'created',
      toStatus: 'in_transit',
    }),
  ).toBe('Status changed from created to in transit');
  expect(
    eventSummary({
      eventType: 'shipment.status_changed',
      fromStatus: 'in_transit',
      toStatus: 'delivered',
    }),
  ).toBe('Status changed from in transit to delivered');
});

test('falls back for unknown events and statuses', () => {
  expect(eventSummary({ eventType: 'shipment.replanned' })).toBe('Operational event');
  expect(eventSummary(null)).toBe('Operational event');
  expect(
    eventSummary({
      eventType: 'shipment.status_changed',
      fromStatus: 'paused',
      toStatus: 'delivered',
    }),
  ).toBe('Status changed from unknown status to delivered');
});

test('summarizes audit records', () => {
  expect(auditSummary({ action: 'shipment.created' })).toBe('Shipment created');
  expect(auditSummary({ action: 'shipment.status_changed' })).toBe('Status change recorded');
  expect(auditSummary({ action: 'shipment.carrier_assigned' })).toBe('Carrier assignment recorded');
  expect(auditSummary({ action: 'shipment.replanned' })).toBe('Operational change recorded');
  expect(auditSummary(null)).toBe('Audit record');
});

test('labels the event actor', () => {
  expect(actorLabel({ actorType: 'user' })).toBe('Operator');
  expect(actorLabel({ actorType: 'system' })).toBe('System');
  expect(actorLabel(null)).toBe('Unknown actor');
});
