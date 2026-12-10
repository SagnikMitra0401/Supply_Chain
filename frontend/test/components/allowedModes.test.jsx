import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Gap 14: the client must not offer simulation the server will refuse, and must
// stay usable against an older payload that has no `allowedModes` at all.

const api = vi.hoisted(() => {
  const baseSession = {
    user: { email: 'dispatcher@example.test' },
    activeOrganizationId: 'org-1',
    organizations: [{ id: 'org-1', name: 'Acme Logistics', role: 'dispatcher' }],
    csrfToken: 'csrf-test',
  };

  return {
    baseSession,
    session: { ...baseSession, allowedModes: ['live', 'simulation'] },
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
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
}));

vi.mock('../../src/map/MapView.jsx', async () => {
  const { useEffect } = await import('react');
  let picks = 0;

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
                picks += 1;
                onMapPick({ lat: 20 + picks, lng: 70 + picks });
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
import { loadSession } from '../../src/api/client.js';

function modeOptions() {
  const filters = screen.getByRole('region', { name: 'Shipment filters' });
  return [...within(filters).getByLabelText('Mode').querySelectorAll('option')].map((option) => ({
    value: option.value,
    label: option.textContent,
  }));
}

async function renderWithSession(session) {
  api.session = session;
  loadSession.mockResolvedValue({ ok: true, status: 200, body: session });

  render(<App />);
  await waitFor(() => expect(api.listShipments).toHaveBeenCalled());
}

// The create form asks for two map points before it shows the mode field.
function openCreateForm() {
  fireEvent.click(screen.getByRole('button', { name: /New shipment/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));
  fireEvent.click(screen.getByRole('button', { name: 'Pick map point' }));
  return screen.getByRole('region', { name: 'Create shipment' });
}

function formModeOptions() {
  const form = screen.getByRole('region', { name: 'Create shipment' });
  return [...within(form).getByLabelText('Mode').options].map((option) => option.value);
}

describe('allowed modes — simulation permitted', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers all three mode options and no hint', async () => {
    await renderWithSession({ ...api.baseSession, allowedModes: ['live', 'simulation'] });

    expect(modeOptions().map((option) => option.value)).toEqual(['live', 'simulation', '']);
    expect(screen.queryByText(/simulation is disabled/i)).toBe(null);

    openCreateForm();
    expect(formModeOptions()).toEqual(['live', 'simulation']);
  });
});

describe('allowed modes — simulation disabled by the server', () => {
  beforeEach(() => vi.clearAllMocks());

  it('hides simulation in both the filter and the create form, with a hint', async () => {
    await renderWithSession({ ...api.baseSession, allowedModes: ['live'] });

    expect(modeOptions().map((option) => option.value)).toEqual(['live']);
    expect(screen.getAllByText(/simulation is disabled/i).length).toBeGreaterThan(0);

    openCreateForm();
    expect(formModeOptions()).toEqual(['live']);
  });

  it('never sends a simulation mode filter the server would reject', async () => {
    await renderWithSession({ ...api.baseSession, allowedModes: ['live'] });

    const queries = api.listShipments.mock.calls.map(([query]) => query);
    expect(queries.every((query) => !String(query).includes('mode=simulation'))).toBe(true);
  });
});

describe('allowed modes — legacy payload', () => {
  beforeEach(() => vi.clearAllMocks());

  it('treats a missing allowedModes as both modes, without crashing', async () => {
    const legacy = { ...api.baseSession };
    delete legacy.allowedModes;
    await renderWithSession(legacy);

    expect(modeOptions().map((option) => option.value)).toEqual(['live', 'simulation', '']);
    expect(screen.queryByText(/simulation is disabled/i)).toBe(null);
  });
});
