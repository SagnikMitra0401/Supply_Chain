import { describe, expect, test } from 'vitest';
import {
  buildShipmentPayload,
  coordinateLabel,
  pointFromLatLng,
} from '../../src/map/createDraft.js';

const KOLKATA = { type: 'Point', coordinates: [88.3639, 22.5726] };
const MUMBAI = { type: 'Point', coordinates: [72.8777, 19.076] };

describe('pointFromLatLng', () => {
  test('converts a Leaflet point to GeoJSON longitude/latitude order', () => {
    expect(pointFromLatLng({ lat: 22.5726, lng: 88.3639 })).toEqual({
      type: 'Point',
      coordinates: [88.3639, 22.5726],
    });
  });

  test('rounds to five decimals without exceeding the valid range', () => {
    const point = pointFromLatLng({ lat: 19.076012345, lng: 72.8777654321 });
    expect(point.coordinates).toEqual([72.87777, 19.07601]);
  });

  test('rejects non-numeric map points', () => {
    expect(() => pointFromLatLng(null)).toThrow(/invalid/);
    expect(() => pointFromLatLng({ lat: '19', lng: 72 })).toThrow(/invalid/);
    expect(() => pointFromLatLng({ lat: Number.NaN, lng: 72 })).toThrow(/invalid/);
  });
});

describe('coordinateLabel', () => {
  test('labels latitude before longitude', () => {
    expect(coordinateLabel(KOLKATA)).toBe('22.5726, 88.3639');
  });
});

describe('buildShipmentPayload', () => {
  const draft = {
    origin: { point: KOLKATA, label: 'Map point 22.5726, 88.3639' },
    destination: { point: MUMBAI, label: 'Map point 19.0760, 72.8777' },
  };

  test('builds the API payload with trimmed reference and places', () => {
    const payload = buildShipmentPayload({
      reference: '  ab-12 ',
      mode: 'live',
      ...draft,
    });

    expect(payload).toEqual({
      reference: 'ab-12',
      mode: 'live',
      origin: { point: KOLKATA, label: 'Map point 22.5726, 88.3639' },
      destination: { point: MUMBAI, label: 'Map point 19.0760, 72.8777' },
    });
  });

  test('adds an ISO expected delivery timestamp when provided', () => {
    const payload = buildShipmentPayload({
      reference: 'AB-12',
      mode: 'simulation',
      ...draft,
      expectedDeliveryAt: '2026-12-10T09:30',
    });

    expect(payload.expectedDeliveryAt).toBe(new Date('2026-12-10T09:30').toISOString());
  });

  test('rejects missing reference, mode, points and invalid dates', () => {
    expect(() => buildShipmentPayload({ reference: '  ', mode: 'live', ...draft })).toThrow(
      /reference/,
    );
    expect(() =>
      buildShipmentPayload({ reference: 'A'.repeat(65), mode: 'live', ...draft }),
    ).toThrow(/at most 64/);
    expect(() => buildShipmentPayload({ reference: 'AB-12', mode: 'other', ...draft })).toThrow(
      /mode/,
    );
    expect(() =>
      buildShipmentPayload({
        reference: 'AB-12',
        mode: 'live',
        origin: null,
        destination: draft.destination,
      }),
    ).toThrow(/origin and a destination/);
    expect(() =>
      buildShipmentPayload({
        reference: 'AB-12',
        mode: 'live',
        ...draft,
        expectedDeliveryAt: 'not-a-date',
      }),
    ).toThrow(/valid date/);
  });
});
