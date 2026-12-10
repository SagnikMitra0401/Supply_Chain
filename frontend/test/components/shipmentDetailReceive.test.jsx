import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ShipmentDetail from '../../src/map/ShipmentDetail.jsx';

const HUBS = [
  { id: 'hub-a', name: 'Pune Major' },
  { id: 'hub-b', name: 'Pune Ambient' },
];

function transfer(overrides = {}) {
  return {
    id: 'shp-tr-1',
    reference: 'ORD-1-T1-P1',
    kind: 'transfer',
    status: 'in_transit',
    mode: 'live',
    carrierId: null,
    fromHubId: 'hub-a',
    toHubId: 'hub-b',
    origin: { label: 'Pune Major', point: [73.85, 18.52] },
    destination: { label: 'Pune Ambient', point: [73.9, 18.6] },
    currentLocation: null,
    updatedAt: '2026-12-09T10:00:00.000Z',
    allowedNextStatuses: ['delayed'],
    exception: null,
    ...overrides,
  };
}

function renderDetail(props = {}) {
  return render(
    <ShipmentDetail
      shipment={transfer()}
      events={[]}
      audit={{ entries: [], loading: false, error: null }}
      canReadAudit={false}
      carriers={[]}
      hubs={HUBS}
      canUpdate
      busy={false}
      error={null}
      onStatusChange={vi.fn()}
      onAssignCarrier={vi.fn()}
      onAddNote={vi.fn()}
      onAcknowledgeException={vi.fn()}
      onResolveException={vi.fn()}
      onReceive={vi.fn()}
      onClear={vi.fn()}
      {...props}
    />,
  );
}

describe('receive action for hub-to-hub transfers', () => {
  it('offers the receipt with the destination hub and calls it', () => {
    const onReceive = vi.fn();
    renderDetail({ onReceive });

    fireEvent.click(screen.getByRole('button', { name: 'Receive at Pune Ambient' }));

    expect(onReceive).toHaveBeenCalledWith('shp-tr-1');
  });

  it('says receipt is the only completion and offers no cancel', () => {
    renderDetail();

    expect(screen.getByText(/Pune Major → Pune Ambient/)).toBeTruthy();
    expect(screen.getByText(/never completed or cancelled/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Cancel/i })).toBe(null);
  });

  it('states that a delivered transfer was received and offers no receipt', () => {
    renderDetail({ shipment: transfer({ status: 'delivered', allowedNextStatuses: [] }) });

    expect(screen.queryByRole('button', { name: /Receive at/i })).toBe(null);
    expect(screen.getByText(/was received at the hub/i)).toBeTruthy();
  });

  it('shows no receipt for a delivery leg', () => {
    renderDetail({
      shipment: transfer({ kind: 'delivery', toHubId: null, allowedNextStatuses: ['delivered'] }),
    });

    expect(screen.queryByRole('button', { name: /Receive at/i })).toBe(null);
  });
});
