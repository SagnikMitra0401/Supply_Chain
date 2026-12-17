import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The zones view is map-first: the picked point fills the hub coordinates, the
// map shows the zone extent and each hub's role, and creating a hub selects it
// for placement so the operator never has to hunt for it in the list.

const api = vi.hoisted(() => ({
  listNetwork: vi.fn(),
  createHub: vi.fn(),
  createNetworkZone: vi.fn(),
  assignHubNetwork: vi.fn(),
  updateNetworkZone: vi.fn(),
  errorMessage: (result) =>
    result?.body?.error?.message ?? 'The request could not be completed.',
}));

vi.mock('../../src/api/client.js', () => api);

vi.mock('../../src/map/MapView.jsx', () => ({
  default: ({
    hubs = [],
    networkZones = [],
    networkDraft,
    boundaryDraft = [],
    pickMode,
    pickLabel,
    onMapPick,
  }) => (
    <div aria-label="Network map" role="application">
      <p data-testid="map-hubs">
        {hubs.map((hub) => `${hub.name}:${hub.role ?? 'none'}`).join(',')}
      </p>
      <p data-testid="map-zones">
        {networkZones.map((zone) => `${zone.name}:${zone.maxDeliveryRadiusKm}`).join(',')}
      </p>
      <p data-testid="map-boundaries">
        {networkZones.map((zone) => (zone.boundary ? 'outline' : 'extent')).join(',')}
      </p>
      <p data-testid="map-boundary-draft">{boundaryDraft.length}</p>
      <p data-testid="map-draft">
        {networkDraft
          ? `${networkDraft.role}:${networkDraft.coverageRadiusKm}`
          : 'none'}
      </p>
      <p data-testid="map-pick">{pickMode ? pickLabel : 'off'}</p>
      <button type="button" onClick={() => onMapPick?.({ lat: 18.5, lng: 73.85 })}>
        Mock pick
      </button>
    </div>
  ),
}));

import NetworkView from '../../src/network/NetworkView.jsx';

const geo = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });

const PUNE = {
  id: 'hub-1',
  name: 'Pune Major',
  networkRole: 'major',
  effectiveRole: 'major',
  networkZoneId: 'zone-1',
  coverageRadiusKm: null,
  location: geo(73.85, 18.52),
};
const NASHIK = {
  id: 'hub-2',
  name: 'Nashik Minor',
  networkRole: 'minor',
  effectiveRole: 'minor',
  networkZoneId: 'zone-1',
  coverageRadiusKm: 80,
  location: geo(73.79, 19.99),
};

const overview = () => ({
  ok: true,
  status: 200,
  body: {
    zones: [
      {
        id: 'zone-1',
        name: 'West',
        maxDeliveryRadiusKm: 300,
        estimatedAreaKm2: 282743,
        major: PUNE,
        minors: [NASHIK],
        satellites: [],
        hubCount: 2,
      },
    ],
    unassigned: [],
  },
});

describe('network view', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listNetwork.mockResolvedValue(overview());
  });

  it('plots the zone extent and each hub role on the map', async () => {
    render(<NetworkView canWrite />);

    await waitFor(() =>
      expect(screen.getByTestId('map-zones').textContent).toBe('West:300'),
    );
    // Hubs are listed alphabetically, so the assertion is order-independent.
    const hubs = screen.getByTestId('map-hubs').textContent.split(',');
    expect(hubs).toContain('Pune Major:major');
    expect(hubs).toContain('Nashik Minor:minor');
  });

  it('hands a written boundary to the map instead of the extent circle', async () => {
    const withBoundary = overview();
    withBoundary.body.zones[0].boundary = {
      type: 'Polygon',
      coordinates: [
        [
          [73, 19],
          [74, 19],
          [74, 21],
          [73, 21],
          [73, 19],
        ],
      ],
    };
    withBoundary.body.zones[0].hasBoundary = true;
    api.listNetwork.mockResolvedValue(withBoundary);

    render(<NetworkView canWrite />);

    await waitFor(() => expect(screen.getByTestId('map-boundaries').textContent).toBe('outline'));
    expect(screen.getByText('Destination zone set by its boundary.')).toBeTruthy();
  });

  it('draws a boundary from map clicks and saves it for the zone', async () => {
    api.updateNetworkZone.mockResolvedValue({ ok: true, status: 200, body: {} });

    render(<NetworkView canWrite />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Set boundary' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Set boundary' }));
    expect(screen.getByTestId('map-pick').textContent).toBe('boundary corner for West');

    const mapPick = screen.getByRole('button', { name: 'Mock pick' });
    fireEvent.click(mapPick);
    fireEvent.click(mapPick);
    fireEvent.click(mapPick);

    await waitFor(() => expect(screen.getByTestId('map-boundary-draft').textContent).toBe('3'));
    expect(screen.getByText(/3 of at least 3 added/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Save boundary' }));

    await waitFor(() => expect(api.updateNetworkZone).toHaveBeenCalled());
    const [zoneId, patch] = api.updateNetworkZone.mock.calls[0];
    expect(zoneId).toBe('zone-1');
    const ring = patch.boundary.coordinates[0];
    expect(patch.boundary.type).toBe('Polygon');
    expect(ring).toHaveLength(4);
    expect(ring[0]).toEqual(ring[3]);
    expect(ring[0]).toEqual([73.85, 18.5]);
    // Saving leaves draw mode, so the next map click is a hub position again.
    await waitFor(() => expect(screen.getByTestId('map-pick').textContent).toBe('off'));
  });

  it('clears a written boundary and brings the nearest major back', async () => {
    const bounded = overview();
    bounded.body.zones[0].boundary = {
      type: 'Polygon',
      coordinates: [[[73, 19], [74, 19], [74, 21], [73, 21], [73, 19]]],
    };
    bounded.body.zones[0].hasBoundary = true;
    api.listNetwork.mockResolvedValue(bounded);
    api.updateNetworkZone.mockResolvedValue({ ok: true, status: 200, body: {} });

    render(<NetworkView canWrite />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clear boundary' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Clear boundary' }));

    await waitFor(() => expect(api.updateNetworkZone).toHaveBeenCalledWith('zone-1', { boundary: null }));
  });

  it('fills the hub coordinates from a map click', async () => {
    render(<NetworkView canWrite />);
    await waitFor(() => expect(screen.getByTestId('map-pick')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: 'Pick on map' }));
    expect(screen.getByTestId('map-pick').textContent).toBe('new hub position');

    fireEvent.click(screen.getByRole('button', { name: 'Mock pick' }));

    expect(screen.getByLabelText('Latitude').value).toBe('18.50000');
    expect(screen.getByLabelText('Longitude').value).toBe('73.85000');
    expect(screen.getByTestId('map-pick').textContent).toBe('off');
  });

  it('creates a hub and selects it for placement in the only zone', async () => {
    const created = {
      ...NASHIK,
      id: 'hub-9',
      name: 'Nashik New',
      networkRole: null,
      effectiveRole: 'minor',
      networkZoneId: null,
      location: geo(73.85, 18.5),
    };
    api.listNetwork
      .mockResolvedValueOnce(overview())
      .mockResolvedValue({ ok: true, status: 200, body: { zones: overview().body.zones, unassigned: [created] } });
    api.createHub.mockResolvedValue({ ok: true, status: 201, body: created });

    render(<NetworkView canWrite />);
    await waitFor(() => expect(screen.getByTestId('map-hubs')).toBeTruthy());

    fireEvent.change(screen.getByLabelText('Hub name'), { target: { value: 'Nashik New' } });
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '18.5' } });
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '73.85' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add hub' }));

    await waitFor(() => expect(api.createHub).toHaveBeenCalled());
    expect(api.createHub.mock.calls[0][0]).toEqual({
      name: 'Nashik New',
      location: { type: 'Point', coordinates: [73.85, 18.5] },
    });

    await waitFor(() => expect(screen.getByLabelText('Hub').value).toBe('hub-9'));
    expect(screen.getByLabelText('Zone').value).toBe('zone-1');
    expect(screen.getByTestId('map-draft').textContent).toBe('minor:25');
  });
});
