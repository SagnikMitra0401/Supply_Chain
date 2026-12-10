import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// These queries are the same ones the Playwright suite uses. They are part of
// the external contract: a restyle may change classes, never these roles,
// names or labels (WORKSTREAM_PHASE2 "Keep the e2e test selectors working").

const api = vi.hoisted(() => {
  const shipment = {
    id: 'shp-1',
    reference: 'LIVE-1',
    status: 'in_transit',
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
    allowedNextStatuses: ['delayed', 'delivered'],
  };

  return {
    shipment,
    session: {
      user: { email: 'dispatcher@example.test' },
      activeOrganizationId: 'org-1',
      organizations: [{ id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' }],
      csrfToken: 'csrf-test',
    },
    listShipments: vi.fn(async () => ({ ok: true, status: 200, body: { shipments: [shipment] } })),
  };
});

vi.mock('../../src/api/client.js', () => ({
  checkReadiness: vi.fn(async () => ({
    reachable: true,
    ready: true,
    status: 'ok',
    checks: { mongodb: { status: 'ok' } },
    checkedAt: new Date().toISOString(),
  })),
  loadSession: vi.fn(async () => ({ ok: true, status: 200, body: api.session })),
  signIn: vi.fn(),
  signOut: vi.fn(),
  listCarriers: vi.fn(async () => ({ ok: true, status: 200, body: { carriers: [] } })),
  listHubs: vi.fn(async () => ({ ok: true, status: 200, body: { hubs: [] } })),
  listStorageAreas: vi.fn(async () => ({ ok: true, status: 200, body: { storageAreas: [] } })),
  createStorageArea: vi.fn(),
  updateStorageArea: vi.fn(),
  addHubToStorageArea: vi.fn(),
  removeHubFromStorageArea: vi.fn(),
  listHubStorageAreas: vi.fn(),
  switchOrganization: vi.fn(),
  createCarrier: vi.fn(),
  createShipment: vi.fn(),
  listShipments: api.listShipments,
  listMapShipments: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { shipments: [api.shipment], truncated: false },
  })),
  listShipmentEvents: vi.fn(async () => ({ ok: true, status: 200, body: { events: [] } })),
  listShipmentAudit: vi.fn(async () => ({ ok: true, status: 200, body: { entries: [] } })),
  changeShipmentStatus: vi.fn(),
  assignShipmentCarrier: vi.fn(),
  getAnalyticsOverview: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      overview: {
        total: 1,
        byStatus: [{ status: 'in_transit', count: 1 }],
        pipeline: 'shipmentCountsByStatus',
        generatedAt: new Date().toISOString(),
      },
    },
  })),
  getAnalyticsThroughput: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      throughput: {
        total: 1,
        days: [{ date: '2026-12-04', count: 1 }],
        pipeline: 'shipmentThroughputByDay',
      },
    },
  })),
  getAnalyticsNetwork: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      network: {
        pipeline: 'hubToHubVolumeByPair',
        pairs: [],
        coverage: { hubsWithoutZone: 0, zonesWithoutMajor: 0 },
      },
    },
  })),
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
}));

vi.mock('../../src/map/MapView.jsx', async () => {
  const { useEffect } = await import('react');
  let pickCount = 0;

  return {
    default: ({ onViewportChange, pickMode, onMapPick }) => {
      useEffect(() => {
        onViewportChange?.([-180, -90, 180, 90]);
      }, [onViewportChange]);

      return (
        <div aria-label="Shipment map" role="application">
          {pickMode ? (
            <button
              type="button"
              aria-label="Pick map point"
              onClick={() => {
                pickCount += 1;
                onMapPick({ lat: 20 + pickCount, lng: 70 + pickCount });
              }}
            >
              Pick
            </button>
          ) : null}
        </div>
      );
    },
  };
});

import App from '../../src/App.jsx';

async function renderWorkspace() {
  render(<App />);
  await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByRole('region', { name: /Shipments/ })).toBeTruthy());
}

describe('e2e selector contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps every load-bearing landmark, label and button', async () => {
    await renderWorkspace();

    expect(screen.getByRole('region', { name: /Shipments/ })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Shipment detail' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Shipment filters' })).toBeTruthy();
    expect(screen.getByRole('application', { name: 'Shipment map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /New shipment/ })).toBeTruthy();

    expect(screen.getByLabelText('Status')).toBeTruthy();
    expect(screen.getByLabelText('Mode')).toBeTruthy();
    expect(screen.getByText(/Updates are not pushed/)).toBeTruthy();
  });

  it('keeps the create form region and its labels and buttons', async () => {
    await renderWorkspace();

    const { fireEvent } = await import('@testing-library/react');
    fireEvent.click(screen.getByRole('button', { name: /New shipment/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));

    const form = screen.getByRole('region', { name: 'Create shipment' });
    expect(within(form).getByLabelText('Reference')).toBeTruthy();
    expect(within(form).getByLabelText('Mode')).toBeTruthy();
    expect(within(form).getByRole('button', { name: 'Create shipment' })).toBeTruthy();
  });

  it('keeps the sign-in labels and button', async () => {
    const { loadSession } = await import('../../src/api/client.js');
    loadSession.mockResolvedValueOnce({ ok: false, status: 401, body: null });

    render(<App />);

    const signIn = await screen.findByRole('region', { name: 'Sign in' });
    expect(within(signIn).getByLabelText('Email')).toBeTruthy();
    expect(within(signIn).getByLabelText('Password')).toBeTruthy();
    expect(within(signIn).getByRole('button', { name: 'Sign in' })).toBeTruthy();
  });
});
