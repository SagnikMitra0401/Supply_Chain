import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0023: a customer membership renders the portal. The tower reads belong to
// the operator shell and the server refuses them for a customer, so the shell
// must not send them at all.

const api = vi.hoisted(() => {
  const customerSession = {
    user: { email: 'buyer@acme.test' },
    activeOrganizationId: 'org-c',
    organizations: [{ id: 'org-c', name: 'Acme Retail', role: 'customer' }],
    csrfToken: 'csrf-test',
  };

  return {
    customerSession,
    operatorSession: {
      user: { email: 'dispatcher@nw.test' },
      activeOrganizationId: 'org-1',
      organizations: [{ id: 'org-1', name: 'NW Logistics', role: 'dispatcher' }],
      csrfToken: 'csrf-test',
    },
    listCarriers: vi.fn(async () => ({ ok: true, status: 200, body: { carriers: [] } })),
    listHubs: vi.fn(async () => ({ ok: true, status: 200, body: { hubs: [] } })),
    listStorageAreas: vi.fn(async () => ({ ok: true, status: 200, body: { storageAreas: [] } })),
    listShipments: vi.fn(async () => ({ ok: true, status: 200, body: { shipments: [] } })),
    listMapShipments: vi.fn(async () => ({
      ok: true,
      status: 200,
      body: { shipments: [], truncated: false },
    })),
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
    getPortalCart: vi.fn(async () => ({
      ok: true,
      status: 200,
      body: { cart: { version: 0, lines: [], totalUnits: 0 } },
    })),
    listPortalOrders: vi.fn(async () => ({ ok: true, status: 200, body: { orders: [] } })),
  };
});

vi.mock('../../src/api/client.js', () => ({
  acknowledgeShipmentException: vi.fn(),
  addHubToStorageArea: vi.fn(),
  addShipmentNote: vi.fn(),
  assignShipmentCarrier: vi.fn(),
  changeShipmentStatus: vi.fn(),
  checkReadiness: vi.fn(async () => ({
    reachable: true,
    ready: true,
    status: 'ok',
    checks: { mongodb: { status: 'ok' } },
    checkedAt: new Date().toISOString(),
  })),
  createCarrier: vi.fn(),
  createShipment: vi.fn(),
  createStorageArea: vi.fn(),
  createPortalOrder: vi.fn(),
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
  getAnalyticsNetwork: api.getAnalyticsNetwork,
  getAnalyticsOverview: api.getAnalyticsOverview,
  getAnalyticsThroughput: api.getAnalyticsThroughput,
  getPortalAddresses: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { addresses: [], defaultAddressId: null },
  })),
  getPortalCart: api.getPortalCart,
  getPortalCatalogue: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      customer: { id: 'c1', code: 'ACME', name: 'Acme Retail', contacts: [] },
      destination: { label: 'Acme store' },
      products: [],
    },
  })),
  getPortalOrder: vi.fn(),
  getShipment: vi.fn(),
  listCarriers: api.listCarriers,
  listHubs: api.listHubs,
  listMapShipments: api.listMapShipments,
  listPortalOrders: api.listPortalOrders,
  listShipmentAudit: vi.fn(),
  listShipmentEvents: vi.fn(),
  listShipments: api.listShipments,
  listStorageAreas: api.listStorageAreas,
  loadSession: vi.fn(),
  postPortalPreview: vi.fn(),
  receiveTransfer: vi.fn(),
  removeHubFromStorageArea: vi.fn(),
  resolveShipmentException: vi.fn(),
  savePortalCart: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  switchOrganization: vi.fn(),
  updateStorageArea: vi.fn(),
}));

vi.mock('../../src/map/MapView.jsx', async () => {
  const { useEffect } = await import('react');

  return {
    default: ({ onViewportChange }) => {
      useEffect(() => {
        onViewportChange?.([-180, -90, 180, 90]);
      }, [onViewportChange]);

      return <div aria-label="Shipment map" role="application" />;
    },
  };
});

import App from '../../src/App.jsx';
import { loadSession } from '../../src/api/client.js';

const TOWER_READS = [
  ['listCarriers', api.listCarriers],
  ['listHubs', api.listHubs],
  ['listStorageAreas', api.listStorageAreas],
  ['listShipments', api.listShipments],
  ['listMapShipments', api.listMapShipments],
  ['getAnalyticsOverview', api.getAnalyticsOverview],
  ['getAnalyticsThroughput', api.getAnalyticsThroughput],
  ['getAnalyticsNetwork', api.getAnalyticsNetwork],
];

describe('customer session', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the portal and sends no tower read', async () => {
    loadSession.mockResolvedValue({ ok: true, status: 200, body: api.customerSession });

    render(<App />);

    // The portal read proves the shell settled on the customer view.
    expect(await screen.findByText('Supply store')).toBeTruthy();
    await waitFor(() => expect(api.listPortalOrders).toHaveBeenCalled());

    for (const [name, read] of TOWER_READS) {
      expect(read, `${name} must not be sent for a customer`).not.toHaveBeenCalled();
    }
    expect(screen.queryByRole('button', { name: /New shipment/ })).toBeNull();
  });

  it('still sends the tower reads for an operator session', async () => {
    loadSession.mockResolvedValue({ ok: true, status: 200, body: api.operatorSession });

    render(<App />);

    await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
    expect(api.listHubs).toHaveBeenCalled();
    expect(api.listCarriers).toHaveBeenCalled();
    expect(api.listStorageAreas).toHaveBeenCalled();
    expect(api.getAnalyticsOverview).toHaveBeenCalled();
    expect(api.getPortalCart).not.toHaveBeenCalled();
  });
});
