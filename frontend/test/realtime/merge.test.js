import { describe, expect, it } from 'vitest';
import { mergeTimeline, patchShipment } from '../../src/realtime/merge.js';

describe('timeline merge', () => {
  it('ignores an event that is already in the timeline', () => {
    const events = [{ id: 'ev-1', sequence: 1 }];
    expect(mergeTimeline(events, { id: 'ev-1', sequence: 1 })).toBe(events);
  });

  it('inserts a new event in sequence order', () => {
    const events = [
      { id: 'ev-1', sequence: 1 },
      { id: 'ev-3', sequence: 3 },
    ];
    const merged = mergeTimeline(events, { id: 'ev-2', sequence: 2 });

    expect(merged.map((event) => event.id)).toEqual(['ev-1', 'ev-2', 'ev-3']);
  });

  it('keeps arrival order when the event carries no sequence', () => {
    const events = [{ id: 'ev-1', sequence: 1 }];
    const merged = mergeTimeline(events, { id: 'ev-x' });

    expect(merged.map((event) => event.id)).toEqual(['ev-1', 'ev-x']);
  });
});

describe('shipment row patch', () => {
  const row = {
    id: 'shp-1',
    status: 'in_transit',
    updatedAt: '2026-12-06T10:00:00.000Z',
    currentLocation: null,
  };

  it('applies a newer status event without touching updatedAt', () => {
    const patched = patchShipment(row, {
      occurredAt: '2026-12-06T11:00:00.000Z',
      toStatus: 'delivered',
    });

    expect(patched.status).toBe('delivered');
    expect(patched.updatedAt).toBe(row.updatedAt);
  });

  it('does not let a late event overwrite newer state', () => {
    const patched = patchShipment(row, {
      occurredAt: '2026-12-06T09:00:00.000Z',
      toStatus: 'cancelled',
    });

    expect(patched).toBe(row);
  });

  it('returns the same row when the event changes nothing', () => {
    const patched = patchShipment(row, {
      occurredAt: '2026-12-06T11:00:00.000Z',
      toStatus: 'in_transit',
    });

    expect(patched).toBe(row);
  });
});
