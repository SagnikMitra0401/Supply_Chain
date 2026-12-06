import { expect, test } from 'vitest';
import {
  actorLabel,
  auditSummary,
  eventSummary,
  receivedLabel,
  sourceLabel,
} from '../../src/map/timeline.js';

test('describes lifecycle events in operator language', () => {
  expect(eventSummary({ eventType: 'shipment.created' })).toBe('Shipment created');
  expect(eventSummary({ eventType: 'shipment.carrier_assigned' })).toBe('Carrier assigned');
  expect(eventSummary({ eventType: 'shipment.exception_acknowledged' })).toBe(
    'Exception acknowledged',
  );
  expect(eventSummary({ eventType: 'shipment.exception_resolved' })).toBe('Exception resolved');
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
  expect(auditSummary({ action: 'shipment.exception_acknowledged' })).toBe(
    'Exception acknowledged',
  );
  expect(auditSummary({ action: 'shipment.exception_resolved' })).toBe('Exception resolved');
  expect(auditSummary({ action: 'shipment.replanned' })).toBe('Operational change recorded');
  expect(auditSummary(null)).toBe('Audit record');
});

test('labels the event actor', () => {
  expect(actorLabel({ actorType: 'user' })).toBe('Operator');
  expect(actorLabel({ actorType: 'system' })).toBe('System');
  expect(actorLabel(null)).toBe('Unknown actor');
});

test('names the source type, and says when it was not recorded', () => {
  expect(sourceLabel({ sourceType: 'operator' })).toBe('Operator');
  expect(sourceLabel({ sourceType: 'carrier' })).toBe('Carrier system');
  expect(sourceLabel({ sourceType: 'gps' })).toBe('GPS device');
  expect(sourceLabel({ sourceType: 'simulation' })).toBe('Simulation');
  expect(sourceLabel({ sourceType: null })).toBe('Source not recorded');
  expect(sourceLabel(null)).toBe('Source not recorded');
});

test('only shows received time when ingestion lagged occurrence by over a minute', () => {
  const occurredAt = '2026-12-04T10:00:00.000Z';

  expect(receivedLabel({ occurredAt, receivedAt: '2026-12-04T10:00:30.000Z' })).toBe(null);
  expect(receivedLabel({ occurredAt, receivedAt: occurredAt })).toBe(null);

  const lagged = receivedLabel({ occurredAt, receivedAt: '2026-12-04T10:05:00.000Z' });
  expect(lagged).toMatch(/^Received /);
  expect(lagged).toMatch(/after occurrence/);

  expect(receivedLabel({ occurredAt, receivedAt: null })).toBe('Received time not recorded');
});
