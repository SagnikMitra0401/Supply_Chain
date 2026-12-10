import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => {
  const shipments = [
    {
      id: 'shp-live-1',
      reference: 'LIVE-1',
      status: 'in_transit',
      mode: 'live',
      carrierId: null,
      updatedAt: '2026-12-06T09:00:00.000Z',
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
      updatedAt: '2026-12-06T08:00:00.000Z',
      origin: { label: 'Delhi', point: [77.2, 28.6] },
      destination: { label: 'Pune', point: [73.85, 18.52] },
      currentLocation: { point: [77.2, 28.6], type: 'gps', observedAt: null },
      allowedNextStatuses: [],
    },
  ];

  return {
    shipments,
    session: {
      user: { email: 'dispatcher@example.test' },
      activeOrganizationId: 'org-1',
      organizations: [{ id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' }],
      csrfToken: 'csrf-test',
    },
    listShipments: vi.fn(async () => ({ ok: true, status: 200, body: { shipments } })),
    listMapShipments: vi.fn(async () => ({
      ok: true,
      status: 200,
      body: { shipments, truncated: false },
    })),
  };
});

const realtime = vi.hoisted(() => ({
  options: null,
  connect: vi.fn(),
  close: vi.fn(),
  create: vi.fn((options) => {
    realtime.options = options;
    return { connect: realtime.connect, close: realtime.close };
  }),
}));

vi.mock('../../src/realtime/socket.js', () => ({
  createRealtimeClient: realtime.create,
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
  listMapShipments: api.listMapShipments,
  listShipmentEvents: vi.fn(async () => ({ ok: true, status: 200, body: { events: [] } })),
  listShipmentAudit: vi.fn(async () => ({ ok: true, status: 200, body: { entries: [] } })),
  changeShipmentStatus: vi.fn(),
  assignShipmentCarrier: vi.fn(),
  addShipmentNote: vi.fn(),
  acknowledgeShipmentException: vi.fn(),
  resolveShipmentException: vi.fn(),
  getShipment: vi.fn(),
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

  return {
    default: ({ shipments, selectedId, onSelect, onViewportChange }) => {
      useEffect(() => {
        onViewportChange?.([-180, -90, 180, 90]);
      }, [onViewportChange]);

      return (
        <div aria-label="Shipment map">
          <p data-testid="map-selected">{selectedId ?? 'none'}</p>
          {shipments.map((shipment) => (
            <button
              key={shipment.id}
              type="button"
              aria-label={`map marker ${shipment.reference}`}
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

function statusEvent(overrides = {}) {
  return {
    id: 'ev-1',
    eventType: 'shipment.status_changed',
    occurredAt: '2026-12-06T10:00:00.000Z',
    receivedAt: '2026-12-06T10:00:01.000Z',
    sourceType: 'operator',
    location: null,
    sequence: 2,
    fromStatus: 'in_transit',
    toStatus: 'delayed',
    note: null,
    actorType: 'operator',
    ...overrides,
  };
}

async function renderWorkspace() {
  render(<App />);
  await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
  await waitFor(() => expect(within(listPanel()).getByText('LIVE-1')).toBeTruthy());
  await waitFor(() => expect(realtime.options).not.toBe(null));
}

describe('realtime tracking events in the workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    realtime.options = null;
    vi.stubEnv('VITE_REALTIME', '1');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps the poll fallback while realtime is enabled', async () => {
    await renderWorkspace();

    expect(realtime.connect).toHaveBeenCalled();
    expect(api.listShipments).toHaveBeenCalled();
  });

  it('appends a selected shipment event to the timeline exactly once', async () => {
    await renderWorkspace();
    fireEvent.click(listButton('LIVE-1'));
    await waitFor(() => expect(within(detailPanel()).getByText('LIVE-1')).toBeTruthy());

    const event = statusEvent();
    realtime.options.onEvent(event, { shipmentId: 'shp-live-1' });
    realtime.options.onEvent(event, { shipmentId: 'shp-live-1' });

    await waitFor(() => {
      expect(
        within(detailPanel()).getAllByText(/Status changed from in transit to delayed/),
      ).toHaveLength(1);
    });
    expect(screen.getByTestId('map-selected').textContent).toBe('shp-live-1');
  });

  it('updates another shipment row without changing the selection', async () => {
    await renderWorkspace();
    fireEvent.click(listButton('LIVE-1'));
    await waitFor(() => expect(within(detailPanel()).getByText('LIVE-1')).toBeTruthy());

    realtime.options.onEvent(statusEvent({ id: 'ev-2', toStatus: 'delivered' }), {
      shipmentId: 'shp-live-2',
    });

    await waitFor(() => {
      const row = listButton('LIVE-2').closest('tr');
      expect(within(row).getByText('Delivered')).toBeTruthy();
    });
    expect(screen.getByTestId('map-selected').textContent).toBe('shp-live-1');
    expect(within(detailPanel()).queryByText(/Status changed from in transit to delayed/)).toBe(
      null,
    );
  });

  it('does not reorder rows when an event updates one of them', async () => {
    await renderWorkspace();
    const order = () =>
      [...listPanel().querySelectorAll('tbody tr')].map(
        (row) => row.querySelector('.list__reference-text').textContent,
      );
    const updatedTitle = () =>
      listButton('LIVE-2').closest('tr').querySelector('.list__meta').getAttribute('title');
    const before = order();
    const beforeUpdate = updatedTitle();

    realtime.options.onEvent(statusEvent({ id: 'ev-3', toStatus: 'delivered' }), {
      shipmentId: 'shp-live-2',
    });

    await waitFor(() => {
      const row = listButton('LIVE-2').closest('tr');
      expect(within(row).getByText('Delivered')).toBeTruthy();
    });

    expect(order()).toEqual(before);
    expect(updatedTitle()).toBe(beforeUpdate);
  });

  it('refetches when an organization event does not identify its shipment', async () => {
    await renderWorkspace();
    expect(api.listShipments).toHaveBeenCalledTimes(1);

    realtime.options.onEvent(statusEvent({ id: 'ev-4' }), {});

    await waitFor(() => expect(api.listShipments).toHaveBeenCalledTimes(2));
  });

  it('refetches the list when the server asks for a resync', async () => {
    await renderWorkspace();
    expect(api.listShipments).toHaveBeenCalledTimes(1);

    realtime.options.onResync('CURSOR_TOO_OLD');

    await waitFor(() => expect(api.listShipments).toHaveBeenCalledTimes(2));
  });
});

describe('realtime flag off', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    realtime.options = null;
    vi.stubEnv('VITE_REALTIME', '0');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('never creates a socket and keeps the honest poll label', async () => {
    render(<App />);
    await waitFor(() => expect(within(listPanel()).getByText('LIVE-1')).toBeTruthy());

    expect(realtime.create).not.toHaveBeenCalled();
    const push = [...document.querySelectorAll('.conn__item')].find((element) =>
      element.textContent.includes('Push'),
    );
    expect(push.textContent).toContain('poll 15s');
  });
});
