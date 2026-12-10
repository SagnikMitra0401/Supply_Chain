import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => {
  const shipments = [
    {
      id: 'shp-live-1',
      reference: 'LIVE-1',
      status: 'in_transit',
      mode: 'live',
      carrierId: null,
      origin: { label: 'Kolkata', point: [88.36, 22.57] },
      destination: { label: 'Mumbai', point: [72.87, 19.07] },
      currentLocation: { point: [88.36, 22.57], type: 'carrier_scan', observedAt: null },
      allowedNextStatuses: [],
    },
    {
      id: 'shp-live-2',
      reference: 'LIVE-2',
      status: 'delayed',
      mode: 'live',
      carrierId: null,
      origin: { label: 'Delhi', point: [77.2, 28.6] },
      destination: { label: 'Pune', point: [73.85, 18.52] },
      currentLocation: { point: [77.2, 28.6], type: 'gps', observedAt: null },
      allowedNextStatuses: [],
    },
    {
      id: 'shp-sim-1',
      reference: 'SIM-1',
      status: 'in_transit',
      mode: 'simulation',
      carrierId: null,
      origin: { label: 'Chennai', point: [80.27, 13.08] },
      destination: { label: 'Hyderabad', point: [78.48, 17.38] },
      currentLocation: { point: [80.27, 13.08], type: 'simulated', observedAt: null },
      allowedNextStatuses: [],
    },
  ];

  function filtered(query) {
    const params = new URLSearchParams(query);
    const mode = params.get('mode');
    const status = params.get('status');
    const search = (params.get('search') ?? '').toLowerCase();

    return shipments.filter(
      (shipment) =>
        (!mode || shipment.mode === mode) &&
        (!status || shipment.status === status) &&
        (!search || shipment.reference.toLowerCase().includes(search)),
    );
  }

  return {
    shipments,
    session: {
      user: { email: 'dispatcher@example.test' },
      activeOrganizationId: 'org-1',
      organizations: [{ id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' }],
      csrfToken: 'csrf-test',
    },
    listShipments: vi.fn(async (query = '') => ({
      ok: true,
      status: 200,
      body: { shipments: filtered(query) },
    })),
    listMapShipments: vi.fn(async (query = '') => ({
      ok: true,
      status: 200,
      body: { shipments: filtered(query), truncated: false },
    })),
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
  createShipment: vi.fn(async (input) => ({
    ok: true,
    status: 201,
    body: {
      id: 'shp-new',
      reference: input.reference,
      status: 'created',
      mode: input.mode,
      carrierId: null,
      origin: input.origin,
      destination: input.destination,
      currentLocation: null,
      allowedNextStatuses: ['in_transit', 'cancelled'],
    },
  })),
  listShipments: api.listShipments,
  listMapShipments: api.listMapShipments,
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
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
}));

vi.mock('../../src/map/MapView.jsx', async () => {
  const { useEffect } = await import('react');
  let pickCount = 0;

  return {
    default: ({ shipments, selectedId, onSelect, onViewportChange, pickMode, onMapPick }) => {
      useEffect(() => {
        onViewportChange?.([-180, -90, 180, 90]);
      }, [onViewportChange]);

      return (
        <div aria-label="Shipment map">
          <p data-testid="map-selected">{selectedId ?? 'none'}</p>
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
          {shipments.map((shipment) => (
            <button
              key={shipment.id}
              type="button"
              aria-label={`map marker ${shipment.reference}`}
              aria-pressed={shipment.id === selectedId}
              onClick={() => onSelect(shipment.id)}
            >
              {shipment.reference}
            </button>
          ))}
        </div>
      );
    },
  };
});

import App from '../../src/App.jsx';

function listPanel() {
  return screen.getByRole('region', { name: /Shipments/ });
}

function detailPanel() {
  return screen.getByRole('complementary', { name: 'Shipment detail' });
}

function listButton(reference) {
  return within(listPanel()).getByRole('button', { name: new RegExp(reference) });
}

async function renderWorkspace() {
  render(<App />);
  await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
  await waitFor(() => expect(within(listPanel()).getByText('LIVE-1')).toBeTruthy());
  // The map rows arrive from their own request. Wait for them, so a marker
  // click never races the fetch under parallel test load.
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'map marker LIVE-1' })).toBeTruthy(),
  );
}

describe('map, list and detail selection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults the shipment list to live data only', async () => {
    await renderWorkspace();

    expect(within(listPanel()).queryByText('SIM-1')).toBe(null);
    expect(api.listShipments).toHaveBeenCalledWith(expect.stringContaining('mode=live'));
  });

  it('shows the same shipment in the detail panel when selected in the list', async () => {
    await renderWorkspace();

    fireEvent.click(listButton('LIVE-2'));

    await waitFor(() => {
      expect(within(detailPanel()).getByText('LIVE-2')).toBeTruthy();
    });
    expect(screen.getByTestId('map-selected').textContent).toBe('shp-live-2');
  });

  it('selects the same shipment when the map marker is clicked', async () => {
    await renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: 'map marker LIVE-1' }));

    await waitFor(() => {
      expect(within(detailPanel()).getByText('LIVE-1')).toBeTruthy();
    });
    const row = listButton('LIVE-1').closest('tr');
    expect(row.getAttribute('aria-selected')).toBe('true');
    expect(row.className).toContain('list__row--selected');
  });

  it('clears the selection and detail when a filter removes the selected shipment', async () => {
    await renderWorkspace();

    fireEvent.click(listButton('LIVE-2'));
    await waitFor(() => {
      expect(within(detailPanel()).getByText('LIVE-2')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'delivered' } });

    await waitFor(() => {
      expect(
        within(detailPanel()).getByText(/Select a shipment on the map or in the list/),
      ).toBeTruthy();
    });
    expect(screen.getByTestId('map-selected').textContent).toBe('none');
  });

  it('keeps the selection when the operator widens the mode filter', async () => {
    await renderWorkspace();

    fireEvent.click(listButton('LIVE-1'));
    fireEvent.change(screen.getByLabelText('Mode'), { target: { value: '' } });

    await waitFor(() => {
      expect(within(listPanel()).getByText('SIM-1')).toBeTruthy();
    });
    expect(within(detailPanel()).getByText('LIVE-1')).toBeTruthy();
  });

  it('states when data was fetched instead of implying pushed updates', async () => {
    await renderWorkspace();

    expect(screen.getByText(/Updates are not pushed/)).toBeTruthy();
  });

  it('requests the viewport map rows with the live default too', async () => {
    await renderWorkspace();

    await waitFor(() => {
      expect(api.listMapShipments).toHaveBeenCalledWith(expect.stringContaining('mode=live'));
    });
    expect(api.listMapShipments).toHaveBeenCalledWith(expect.stringContaining('bbox='));
  });
});

describe('shipment creation defaults', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a live shipment unless simulation is chosen explicitly', async () => {
    await renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: /New shipment/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));

    const form = screen.getByRole('region', { name: 'Create shipment' });
    expect(within(form).getByLabelText('Mode').value).toBe('live');

    fireEvent.change(within(form).getByLabelText('Reference'), { target: { value: 'NEW-1' } });
    fireEvent.submit(within(form).getByRole('button', { name: 'Create shipment' }).closest('form'));

    const { createShipment } = await import('../../src/api/client.js');
    await waitFor(() => {
      expect(createShipment).toHaveBeenCalledWith(expect.objectContaining({ mode: 'live' }));
    });
  });

  it('does not insert a simulation shipment into the live-only list', async () => {
    await renderWorkspace();

    await createShipmentWith('simulation', 'SIM-NEW');

    await waitFor(() => {
      expect(within(listPanel()).queryByText('SIM-NEW')).toBe(null);
    });
    expect(
      screen.getByText(/not shown because the current filters exclude simulation/),
    ).toBeTruthy();
    expect(screen.getByTestId('map-selected').textContent).toBe('none');
  });

  it('still inserts a live shipment into the live list and selects it', async () => {
    await renderWorkspace();

    await createShipmentWith('live', 'LIVE-NEW');

    await waitFor(() => {
      expect(within(listPanel()).getByText('LIVE-NEW')).toBeTruthy();
    });
    expect(within(detailPanel()).getByText('LIVE-NEW')).toBeTruthy();
    expect(screen.getByTestId('map-selected').textContent).toBe('shp-new');
  });
});

async function createShipmentWith(mode, reference) {
  fireEvent.click(screen.getByRole('button', { name: /New shipment/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));

  const form = screen.getByRole('region', { name: 'Create shipment' });
  fireEvent.change(within(form).getByLabelText('Mode'), { target: { value: mode } });
  fireEvent.change(within(form).getByLabelText('Reference'), { target: { value: reference } });
  fireEvent.submit(within(form).getByRole('button', { name: 'Create shipment' }).closest('form'));

  await waitFor(() => {
    expect(screen.queryByRole('region', { name: 'Create shipment' })).toBe(null);
  });
}
