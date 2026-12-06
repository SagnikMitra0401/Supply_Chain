import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ShipmentDetail from '../../src/map/ShipmentDetail.jsx';

function shipment(overrides = {}) {
  return {
    id: 'shp-1',
    reference: 'LIVE-1',
    status: 'exception',
    mode: 'live',
    carrierId: null,
    origin: { label: 'Kolkata', point: [88.36, 22.57] },
    destination: { label: 'Mumbai', point: [72.87, 19.07] },
    currentLocation: {
      point: [88.36, 22.57],
      type: 'carrier_scan',
      observedAt: '2026-12-04T10:00:00.000Z',
    },
    updatedAt: '2026-12-04T10:00:00.000Z',
    allowedNextStatuses: ['in_transit', 'delivered'],
    exception: null,
    ...overrides,
  };
}

function renderDetail(props = {}) {
  return render(
    <ShipmentDetail
      shipment={shipment()}
      events={[]}
      audit={{ entries: [], loading: false, error: null }}
      canReadAudit={false}
      carriers={[]}
      canUpdate
      busy={false}
      error={null}
      onStatusChange={vi.fn()}
      onAssignCarrier={vi.fn()}
      onAddNote={vi.fn()}
      onAcknowledgeException={vi.fn()}
      onResolveException={vi.fn()}
      onClear={vi.fn()}
      {...props}
    />,
  );
}

describe('exception panel placement', () => {
  it('renders the panel in the detail rail above the timeline', () => {
    renderDetail({
      shipment: shipment({
        exception: {
          state: 'open',
          openedAt: '2026-12-04T10:00:00.000Z',
          openedBy: 'user-1',
          acknowledgedAt: null,
          acknowledgedBy: null,
          resolvedAt: null,
          resolvedBy: null,
          resolutionNote: null,
        },
      }),
      canAcknowledgeException: true,
      canResolveException: true,
    });

    const rail = screen.getByRole('complementary', { name: 'Shipment detail' });
    const exception = screen.getByRole('region', { name: /Exception/ });
    const timeline = screen.getByRole('region', { name: /Lifecycle timeline/ });

    expect(rail.contains(exception)).toBe(true);

    const order = exception.compareDocumentPosition(timeline);
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders no exception panel when the shipment has no exception', () => {
    const { container } = renderDetail();

    expect(container.querySelector('.exception')).toBe(null);
    expect(screen.queryByRole('region', { name: /Exception/ })).toBe(null);
  });
});
