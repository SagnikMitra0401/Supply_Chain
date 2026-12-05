import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FilterBar from '../../src/map/FilterBar.jsx';
import { EMPTY_FILTERS } from '../../src/map/filterQuery.js';

// Gap 34: the freshness filter is a real control, is labelled, and reports its
// value through the same onChange channel as the other filters.

function renderBar(props = {}) {
  const onChange = vi.fn();
  const utils = render(
    <FilterBar
      filters={EMPTY_FILTERS}
      search=""
      carriers={[]}
      matchingCount={0}
      viewCount={0}
      session={{ allowedModes: ['live', 'simulation'] }}
      onChange={onChange}
      onSearchChange={() => {}}
      onClear={() => {}}
      {...props}
    />,
  );
  return { onChange, ...utils };
}

describe('freshness filter control', () => {
  it('renders a labelled Freshness select with the documented options', () => {
    renderBar();

    const select = screen.getByLabelText('Freshness');
    expect(select.tagName).toBe('SELECT');

    const values = Array.from(select.querySelectorAll('option')).map((option) => option.value);
    expect(values).toEqual(['', 'fresh', 'aging', 'stale', 'unknown']);
  });

  it('reports a chosen freshness through onChange', () => {
    const { onChange } = renderBar();

    fireEvent.change(screen.getByLabelText('Freshness'), { target: { value: 'stale' } });
    expect(onChange).toHaveBeenCalledWith({ freshness: 'stale' });
  });

  it('marks the control active only when a freshness is selected', () => {
    const { container } = renderBar();
    const freshLabel = screen.getByText('Freshness').closest('label');
    expect(freshLabel.getAttribute('data-active')).toBe('false');

    const active = renderBar({ filters: { ...EMPTY_FILTERS, freshness: 'aging' } });
    expect(active.container.querySelectorAll('.ctl[data-active="true"]')).toHaveLength(1);
    expect(container.querySelector('.filters')).toBeTruthy();
  });
});
