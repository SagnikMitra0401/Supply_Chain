import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Gap 16: hubs come from GET /hubs, are a toggleable context layer, and never
// take the map down when the request fails.

const api = vi.hoisted(() => ({
  session: {
    user: { email: 'dispatcher@example.test' },
    activeOrganizationId: 'org-1',
    organizations: [{ id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' }],
    allowedModes: ['live', 'simulation'],
    csrfToken: 'csrf-test',
  },
  shipment: {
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
    allowedNextStatuses: [],
  },
  listShipments: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { shipments: [api.shipment] },
  })),
  listHubs: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      hubs: [
        {
          id: 'hub-1',
          name: 'Kolkata DC',
          point: [88.36, 22.57],
          status: 'active',
        },
      ],
    },
  })),
}));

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
  listHubs: api.listHubs,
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
    body: { overview: { total: 0, byStatus: [], pipeline: 'shipmentCountsByStatus' } },
  })),
  getAnalyticsThroughput: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { throughput: { total: 0, days: [], pipeline: 'shipmentThroughputByDay' } },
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
  errorMessage: (result) =>
    result?.status === 429
      ? 'The API is rate limiting this session. Wait a moment, then try again.'
      : (result?.body?.error?.message ?? 'The request could not be completed.'),
}));

// Expose the hub props so the test can prove they reached the map layer.
vi.mock('../../src/map/MapView.jsx', async () => {
  const { useEffect } = await import('react');

  return {
    default: ({ hubs = [], hubsAvailable = true, onViewportChange }) => {
      useEffect(() => {
        onViewportChange?.([-180, -90, 180, 90]);
      }, [onViewportChange]);

      return (
        <div aria-label="Shipment map" role="application">
          <p data-testid="hub-count">{hubs.length}</p>
          <p data-testid="hub-names">{hubs.map((hub) => hub.name).join(',')}</p>
          <p data-testid="hubs-available">{String(hubsAvailable)}</p>
        </div>
      );
    },
  };
});

import App from '../../src/App.jsx';

async function renderWorkspace() {
  render(<App />);
  await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
}

describe('hub layer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listHubs.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        hubs: [{ id: 'hub-1', name: 'Kolkata DC', point: [88.36, 22.57], status: 'active' }],
      },
    });
  });

  it('loads hubs and passes them to the map', async () => {
    await renderWorkspace();

    await waitFor(() => expect(screen.getByTestId('hub-count').textContent).toBe('1'));
    expect(screen.getByTestId('hub-names').textContent).toBe('Kolkata DC');
    expect(screen.getByTestId('hubs-available').textContent).toBe('true');
    expect(api.listHubs).toHaveBeenCalled();
  });

  it('keeps the map working and says hubs are unavailable on failure', async () => {
    api.listHubs.mockResolvedValue({ ok: false, status: 500, body: null });
    await renderWorkspace();

    await waitFor(() => expect(screen.getByText(/hubs are unavailable/i)).toBeTruthy());
    expect(screen.getByTestId('hubs-available').textContent).toBe('false');
    expect(screen.getByTestId('hub-count').textContent).toBe('0');
    // The shipment surface is untouched.
    expect(screen.getByRole('region', { name: /Shipments/ })).toBeTruthy();
  });

  it('surfaces a 429 on the hub request without breaking the map', async () => {
    api.listHubs.mockResolvedValue({ ok: false, status: 429, retryAfter: '10', body: null });
    await renderWorkspace();

    await waitFor(() => expect(screen.getByText(/rate limiting/i)).toBeTruthy());
    expect(screen.getByRole('region', { name: /Shipments/ })).toBeTruthy();
  });
});
