import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AnalyticsPanel from '../../src/analytics/AnalyticsPanel.jsx';

// Gap 33: the panel's four fetch states were implemented but unasserted. These
// tests pin the skeleton, the sentence retained from a failed refresh, the
// stale frame and the retry control that returns the operator to a fresh load.

const baseProps = {
  overview: null,
  throughput: null,
  loading: false,
  refreshing: false,
  error: null,
  days: 7,
  mode: 'live',
  timeZone: 'UTC',
  onRangeChange: () => {},
  onRefresh: () => {},
};

function renderPanel(props = {}) {
  return render(<AnalyticsPanel {...baseProps} {...props} />);
}

const OVERVIEW = {
  total: 4,
  byStatus: [
    { status: 'delivered', count: 2 },
    { status: 'in_transit', count: 2 },
  ],
  pipeline: 'shipmentCountsByStatus',
  generatedAt: new Date().toISOString(),
  window: { from: '2026-11-27T00:00:00.000Z', to: '2026-12-04T00:00:00.000Z' },
};

const THROUGHPUT = {
  total: 3,
  days: [{ date: '2026-12-03', count: 3 }],
  pipeline: 'shipmentThroughputByDay',
};

describe('loading with no data', () => {
  it('renders the skeleton and names it for assistive technology', () => {
    const { container } = renderPanel({ loading: true });

    fireEvent.click(container.querySelector('.analytics__collapse'));
    expect(screen.getByLabelText('Loading charts')).toBeTruthy();
    expect(container.querySelector('.analytics__skeleton')).toBeTruthy();
    // KPI placeholders, not zeros, while the first fetch is outstanding.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });
});

describe('error with last-known data', () => {
  it('keeps the numbers, says they are last known, and offers Retry', () => {
    const { container } = renderPanel({
      overview: OVERVIEW,
      throughput: THROUGHPUT,
      error: 'Analytics could not be refreshed.',
    });
    fireEvent.click(container.querySelector('.analytics__collapse'));

    expect(screen.getByText(/Analytics could not be refreshed\./)).toBeTruthy();
    expect(screen.getByText(/Showing last known values\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
    // The last good total survives the error.
    expect(screen.getAllByText('4').length).toBeGreaterThan(0);
  });
});

describe('stale data', () => {
  it('marks the frame stale and keeps the numbers visible', () => {
    const staleOverview = {
      ...OVERVIEW,
      generatedAt: new Date(Date.now() - 30 * 60000).toISOString(),
    };
    const { container } = renderPanel({ overview: staleOverview, throughput: THROUGHPUT });

    expect(container.querySelector('.analytics')).toBeTruthy();
    expect(container.querySelector('.analytics--stale')).toBeTruthy();
    expect(screen.getByText('Numbers are from an earlier fetch.')).toBeTruthy();
  });
});

const NETWORK = {
  pipeline: 'hubToHubVolumeByPair',
  pairs: [
    {
      fromHubId: 'hub-a',
      toHubId: 'hub-b',
      fromHubName: 'Pune Major',
      toHubName: 'Nashik Minor',
      count: 2,
      units: 10,
    },
  ],
  satellites: [
    {
      satelliteHubId: 'sat-1',
      satelliteHubName: 'Goa Satellite',
      parentHubName: 'Pune Major',
      exceptionCount: 2,
      delayedCount: 1,
    },
  ],
  coverage: { hubsWithoutZone: 1, zonesWithoutMajor: 1, hubsWithoutParent: 1 },
};

describe('network chart', () => {
  it('names each hub pair with its volume and the coverage gaps', () => {
    const { container } = renderPanel({
      overview: OVERVIEW,
      throughput: THROUGHPUT,
      network: NETWORK,
    });
    fireEvent.click(container.querySelector('.analytics__collapse'));

    expect(screen.getByText(/Pune Major → Nashik Minor/)).toBeTruthy();
    expect(screen.getByText('10 units')).toBeTruthy();
    expect(screen.getByText(/hub\(s\) without a zone/)).toBeTruthy();
    expect(screen.getByText(/zone\(s\) without a major/)).toBeTruthy();
    expect(screen.getByText(/satellite\(s\) without a parent/)).toBeTruthy();
    expect(screen.getAllByText(/hubToHubVolumeByPair/).length).toBeGreaterThan(0);
  });

  it('groups exceptions per satellite and names its parent major', () => {
    const { container } = renderPanel({
      overview: OVERVIEW,
      throughput: THROUGHPUT,
      network: NETWORK,
    });
    fireEvent.click(container.querySelector('.analytics__collapse'));

    expect(screen.getByText('Goa Satellite · parent Pune Major')).toBeTruthy();
    expect(screen.getByText('exception(s) · 1 delayed')).toBeTruthy();
    expect(screen.getAllByText(/satelliteExceptionsByHub/).length).toBeGreaterThan(0);
  });

  it('says when a satellite has no exception in the range', () => {
    const { container } = renderPanel({
      overview: OVERVIEW,
      throughput: THROUGHPUT,
      network: {
        ...NETWORK,
        satellites: [
          {
            ...NETWORK.satellites[0],
            exceptionCount: 0,
            delayedCount: 0,
          },
        ],
      },
    });
    fireEvent.click(container.querySelector('.analytics__collapse'));

    expect(screen.getByText(/No satellite exceptions in this range\./)).toBeTruthy();
  });

  it('says when no transfer moved in the range', () => {
    const { container } = renderPanel({
      overview: OVERVIEW,
      throughput: THROUGHPUT,
      network: { ...NETWORK, pairs: [] },
    });
    fireEvent.click(container.querySelector('.analytics__collapse'));

    expect(screen.getByText(/No hub-to-hub transfers in this range\./)).toBeTruthy();
  });
});

describe('refresh control', () => {
  it('calls onRefresh', () => {
    const onRefresh = vi.fn();
    const { container } = renderPanel({ overview: OVERVIEW, throughput: THROUGHPUT, onRefresh });

    fireEvent.click(container.querySelector('.analytics__refresh'));
    expect(onRefresh).toHaveBeenCalled();
  });
});
