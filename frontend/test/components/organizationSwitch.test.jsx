import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Gap 15: switching organizations is an explicit, auditable session action.
// The UI must reset the previous tenant's view, and a 403 must not sign out.

const api = vi.hoisted(() => {
  const twoOrgs = [
    { id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' },
    { id: 'org-2', name: 'Beta Freight', role: 'viewer' },
  ];

  return {
    session: {
      user: { email: 'dispatcher@example.test' },
      activeOrganizationId: 'org-1',
      organizations: twoOrgs,
      allowedModes: ['live', 'simulation'],
      csrfToken: 'csrf-test',
    },
    listShipments: vi.fn(async () => ({ ok: true, status: 200, body: { shipments: [] } })),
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
    body: { shipments: [], truncated: false },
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
import { switchOrganization } from '../../src/api/client.js';

async function renderWorkspace() {
  render(<App />);
  await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
}

function orgSelect() {
  return screen.getByRole('combobox', { name: 'Organization' });
}

describe('organization switcher', () => {
  beforeEach(() => vi.clearAllMocks());

  it('lists the memberships and switches through the API', async () => {
    switchOrganization.mockResolvedValue({
      ok: true,
      status: 200,
      body: { ...api.session, activeOrganizationId: 'org-2' },
    });
    await renderWorkspace();

    expect(orgSelect().value).toBe('org-1');
    fireEvent.change(orgSelect(), { target: { value: 'org-2' } });

    await waitFor(() => expect(switchOrganization).toHaveBeenCalledWith('org-2'));
    await waitFor(() => expect(orgSelect().value).toBe('org-2'));
  });

  it('resets filters and refetches after a switch', async () => {
    switchOrganization.mockResolvedValue({
      ok: true,
      status: 200,
      body: { ...api.session, activeOrganizationId: 'org-2' },
    });
    await renderWorkspace();

    const filters = screen.getByRole('region', { name: 'Shipment filters' });
    fireEvent.change(within(filters).getByLabelText('Reference search'), {
      target: { value: 'AB-1' },
    });
    await waitFor(() => {
      expect(
        api.listShipments.mock.calls.some(([query]) => String(query).includes('search=')),
      ).toBe(true);
    });

    fireEvent.change(orgSelect(), { target: { value: 'org-2' } });

    await waitFor(() => {
      const last = api.listShipments.mock.calls.at(-1)?.[0] ?? '';
      expect(String(last)).not.toContain('search=');
    });
  });

  it('keeps the user signed in when the server refuses the switch with 403', async () => {
    switchOrganization.mockResolvedValue({
      ok: false,
      status: 403,
      body: { error: { code: 'ORGANIZATION_FORBIDDEN', message: 'Not a member.' } },
    });
    await renderWorkspace();

    fireEvent.change(orgSelect(), { target: { value: 'org-2' } });

    await waitFor(() => expect(screen.getByText('Not a member.')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByRole('region', { name: /Shipments/ })).toBeTruthy();
    expect(orgSelect().value).toBe('org-1');
  });

  it('surfaces a 429 on switch without crashing or signing out', async () => {
    switchOrganization.mockResolvedValue({ ok: false, status: 429, retryAfter: '15', body: null });
    await renderWorkspace();

    fireEvent.change(orgSelect(), { target: { value: 'org-2' } });

    await waitFor(() => expect(screen.getByText(/rate limiting/i)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(orgSelect().value).toBe('org-1');
  });

  it('hides the control when the user has only one organization', async () => {
    const single = {
      ...api.session,
      organizations: [api.session.organizations[0]],
    };
    const { loadSession } = await import('../../src/api/client.js');
    loadSession.mockResolvedValueOnce({ ok: true, status: 200, body: single });

    await renderWorkspace();

    expect(screen.queryByRole('combobox', { name: 'Organization' })).toBe(null);
    expect(screen.getAllByText(/Acme Logistics/).length).toBeGreaterThan(0);
  });
});
