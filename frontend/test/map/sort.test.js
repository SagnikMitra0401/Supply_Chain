import { describe, expect, it } from 'vitest';
import { ariaSortFor, nextSort, sortShipments } from '../../src/map/sort.js';

function row(id, status, updatedAt) {
  return { id, status, updatedAt };
}

describe('sortShipments', () => {
  const rows = [
    row('a', 'delivered', '2026-12-01T10:00:00.000Z'),
    row('b', 'exception', '2026-12-03T10:00:00.000Z'),
    row('c', 'in_transit', '2026-12-02T10:00:00.000Z'),
    row('d', 'delayed', '2026-12-04T10:00:00.000Z'),
  ];

  it('orders by last update, newest first by default', () => {
    const sorted = sortShipments(rows, { column: 'updated', direction: 'desc' });
    expect(sorted.map((entry) => entry.id)).toEqual(['d', 'b', 'c', 'a']);
  });

  it('orders by updating oldest first when the direction is asc', () => {
    const sorted = sortShipments(rows, { column: 'updated', direction: 'asc' });
    expect(sorted.map((entry) => entry.id)).toEqual(['a', 'c', 'b', 'd']);
  });

  it('puts exceptions and delays above routine statuses', () => {
    const sorted = sortShipments(rows, { column: 'status', direction: 'asc' });
    expect(sorted.map((entry) => entry.status)).toEqual([
      'exception',
      'delayed',
      'in_transit',
      'delivered',
    ]);
  });

  it('keeps the input array untouched', () => {
    const original = rows.map((entry) => entry.id);
    sortShipments(rows, { column: 'status', direction: 'asc' });
    expect(rows.map((entry) => entry.id)).toEqual(original);
  });

  it('treats a missing timestamp as oldest and keeps unknown statuses last', () => {
    const sorted = sortShipments(
      [row('x', 'mystery', null), row('y', 'created', '2026-12-01T00:00:00.000Z')],
      { column: 'updated', direction: 'desc' },
    );
    expect(sorted.map((entry) => entry.id)).toEqual(['y', 'x']);

    const byStatus = sortShipments(
      [row('x', 'mystery', null), row('y', 'created', '2026-12-01T00:00:00.000Z')],
      { column: 'status', direction: 'asc' },
    );
    expect(byStatus.map((entry) => entry.id)).toEqual(['y', 'x']);
  });
});

describe('nextSort', () => {
  it('starts status ascending and updated descending', () => {
    expect(nextSort({ column: 'updated', direction: 'desc' }, 'status')).toEqual({
      column: 'status',
      direction: 'asc',
    });
    expect(nextSort({ column: 'status', direction: 'asc' }, 'updated')).toEqual({
      column: 'updated',
      direction: 'desc',
    });
  });

  it('flips direction when the same column is chosen again', () => {
    expect(nextSort({ column: 'updated', direction: 'desc' }, 'updated').direction).toBe('asc');
    expect(nextSort({ column: 'updated', direction: 'asc' }, 'updated').direction).toBe('desc');
  });

  it('reports aria-sort only for the active column', () => {
    const sort = { column: 'status', direction: 'asc' };
    expect(ariaSortFor(sort, 'status')).toBe('ascending');
    expect(ariaSortFor({ column: 'status', direction: 'desc' }, 'status')).toBe('descending');
    expect(ariaSortFor(sort, 'updated')).toBe('none');
  });
});
