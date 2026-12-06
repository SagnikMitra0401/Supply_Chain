import { describe, expect, it } from 'vitest';
import { buildMapList, reconcileSelection } from '../../src/map/selection.js';
import { describeDataFetch } from '../../src/health/dataState.js';

function row(id) {
  return { id, reference: id };
}

describe('selection reconciliation under filtering', () => {
  it('keeps a selection that still matches the filter', () => {
    expect(reconcileSelection('a', [row('a'), row('b')])).toBe('a');
  });

  it('clears a selection that the filter removed', () => {
    expect(reconcileSelection('a', [row('b'), row('c')])).toBe(null);
  });

  it('is empty when nothing is selected or the result set is empty', () => {
    expect(reconcileSelection(null, [row('a')])).toBe(null);
    expect(reconcileSelection('a', [])).toBe(null);
  });
});

describe('map list keeps the selected shipment visible', () => {
  it('returns the viewport rows untouched when nothing is selected', () => {
    const rows = [row('a')];
    expect(buildMapList(rows, null)).toBe(rows);
  });

  it('does not duplicate a selected shipment already inside the viewport', () => {
    const rows = [row('a'), row('b')];
    expect(buildMapList(rows, row('a'))).toHaveLength(2);
  });

  it('adds a selected shipment that falls outside the viewport', () => {
    const rows = [row('a')];
    const result = buildMapList(rows, row('z'));

    expect(result.map((shipment) => shipment.id)).toEqual(['a', 'z']);
  });
});

describe('honest data fetch state', () => {
  const now = new Date('2026-12-04T12:00:00.000Z').getTime();

  it('says nothing has been fetched yet instead of implying live data', () => {
    expect(describeDataFetch(null, now)).toMatch(/not been fetched/i);
  });

  it('reports an age and states that updates are not pushed', () => {
    expect(describeDataFetch(new Date(now - 20_000).toISOString(), now)).toBe(
      'Shipments fetched just now. Updates are not pushed.',
    );
    expect(describeDataFetch(new Date(now - 5 * 60_000).toISOString(), now)).toBe(
      'Shipments fetched 5 min ago. Updates are not pushed.',
    );
    expect(describeDataFetch(new Date(now - 3 * 60 * 60_000).toISOString(), now)).toBe(
      'Shipments fetched 3 h ago. Updates are not pushed.',
    );
  });

  it('never claims a push or realtime connection', () => {
    const text = describeDataFetch(new Date(now - 1000).toISOString(), now);
    expect(text).not.toMatch(/real-?time|connected|live updates/i);
  });

  it('stops saying updates are not pushed once the socket is live', () => {
    const text = describeDataFetch(new Date(now - 5 * 60_000).toISOString(), now, {
      pushState: 'live',
    });

    expect(text).toBe('Shipments fetched 5 min ago. Push events are being applied.');
  });
});
