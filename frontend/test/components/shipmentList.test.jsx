import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ShipmentList from '../../src/map/ShipmentList.jsx';

// Gap 27/28: ARIA 1.2 defines aria-sort only on columnheader/rowheader. The
// attribute must live on the <th> alone; the sort button inside it must not
// carry it, and the direction glyph is decorative.

const SHIPMENTS = [
  {
    id: 'shp-1',
    reference: 'E2E-STATE-1796413154482-151',
    status: 'in_transit',
    mode: 'live',
    carrierId: null,
    currentLocation: { point: [88.36, 22.57], type: 'carrier_scan', observedAt: null },
    updatedAt: '2026-12-04T10:00:00.000Z',
  },
  {
    id: 'shp-2',
    reference: 'E2E-FILTER-1796413149716-391',
    status: 'delayed',
    mode: 'live',
    carrierId: 'carrier-1',
    currentLocation: { point: [72.87, 19.07], type: 'gps', observedAt: null },
    updatedAt: '2026-12-04T11:00:00.000Z',
  },
];

function renderList(props = {}) {
  return render(
    <ShipmentList
      shipments={SHIPMENTS}
      selectedId={null}
      onSelect={() => {}}
      onSort={() => {}}
      sort={{ column: 'updated', direction: 'desc' }}
      {...props}
    />,
  );
}

describe('list table semantics', () => {
  it('puts aria-sort on the column header only, never on the button', () => {
    renderList();

    const headers = screen.getAllByRole('columnheader');
    expect(headers.length).toBeGreaterThan(0);

    for (const header of headers) {
      // Only sortable headers carry a value; all of them may legally omit it.
      const value = header.getAttribute('aria-sort');
      if (value !== null) {
        expect(['ascending', 'descending', 'none']).toContain(value);
      }
      for (const button of header.querySelectorAll('button')) {
        expect(button.hasAttribute('aria-sort')).toBe(false);
      }
    }

    const updated = screen.getByRole('columnheader', { name: /updated/i });
    expect(updated.getAttribute('aria-sort')).toBe('descending');

    const status = screen.getByRole('columnheader', { name: /status/i });
    expect(status.getAttribute('aria-sort')).toBe('none');
  });

  it('reflects the active sort on the right header after a change', () => {
    renderList({ sort: { column: 'status', direction: 'asc' } });

    expect(screen.getByRole('columnheader', { name: /status/i }).getAttribute('aria-sort')).toBe(
      'ascending',
    );
    expect(screen.getByRole('columnheader', { name: /updated/i }).getAttribute('aria-sort')).toBe(
      'none',
    );
  });

  it('marks the sort glyph decorative', () => {
    const { container } = renderList();

    const glyphs = container.querySelectorAll('.list__sort-glyph');
    expect(glyphs.length).toBe(2);
    for (const glyph of glyphs) {
      expect(glyph.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('asks for a sort without an accessible-name or glyph dependency', () => {
    const onSort = vi.fn();
    renderList({ onSort });

    screen.getByRole('button', { name: 'Sort by Status' }).click();
    expect(onSort).toHaveBeenCalledWith('status');

    screen.getByRole('button', { name: 'Sort by Updated' }).click();
    expect(onSort).toHaveBeenCalledWith('updated');
  });

  it('names each sort control "Sort by <column>" and keeps the visible label', () => {
    renderList();

    const statusButton = screen.getByRole('button', { name: 'Sort by Status' });
    expect(statusButton.textContent).toContain('Status');
    expect(statusButton.hasAttribute('aria-sort')).toBe(false);

    const updatedButton = screen.getByRole('button', { name: 'Sort by Updated' });
    expect(updatedButton.textContent).toContain('Updated');
    expect(updatedButton.hasAttribute('aria-sort')).toBe(false);
  });

  it('tells the reader that Status and Updated are sortable, and aria-sort stays on the th', () => {
    const { container } = renderList();

    const caption = container.querySelector('caption');
    expect(caption.textContent).toMatch(/Status and\s+Updated columns are sortable/);

    const sorted = container.querySelectorAll('[aria-sort]');
    expect(sorted.length).toBe(2);
    for (const node of sorted) {
      expect(node.tagName).toBe('TH');
    }
  });
});

describe('reference readability', () => {
  it('exposes the full reference in the title and the visible text', () => {
    const { container } = renderList();

    const firstRef = container.querySelector('.list__reference');
    expect(firstRef.getAttribute('title')).toBe('E2E-STATE-1796413154482-151');
    expect(within(firstRef).getByText('E2E-STATE-1796413154482-151')).toBeTruthy();
  });
});
