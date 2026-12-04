import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The hub toggle and its legend entry live in the real MapView. Leaflet and
// MapLibre need a real layout engine, so the map library is stubbed while the
// component's own chrome is rendered and asserted.

vi.mock('leaflet', () => {
  // Every Leaflet object in this component is a fluent builder: stub them all
  // with one chainable proxy that answers any method.
  const chain = () => {
    const node = new Proxy(
      {},
      {
        get: () => () => node,
      },
    );
    return node;
  };

  const marker = () => chain();
  const group = {
    addTo: () => group,
    clearLayers: () => group,
  };

  const L = {
    map: () => {
      const api = {
        setView: () => api,
        on: () => api,
        whenReady: () => api,
        getBounds: () => ({
          getWest: () => -1,
          getSouth: () => -1,
          getEast: () => 1,
          getNorth: () => 1,
        }),
        getZoom: () => 6,
        panTo: () => api,
        fitBounds: () => api,
        remove: () => {},
        hasLayer: () => false,
        removeLayer: () => api,
        latLngToContainerPoint: () => ({ x: 0, y: 0 }),
      };
      return api;
    },
    layerGroup: () => group,
    marker,
    circleMarker: marker,
    divIcon: () => ({}),
    latLngBounds: () => ({}),
    tileLayer: () => chain(),
    control: { zoom: () => chain() },
  };

  return { default: L, ...L };
});

vi.mock('maplibre-gl', () => ({ setWorkerUrl: vi.fn() }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: 'worker.js' }));
vi.mock('@maplibre/maplibre-gl-leaflet', () => ({ default: () => ({ addTo: () => ({}) }) }));

import MapView from '../../src/map/MapView.jsx';

const HUB = { id: 'hub-1', name: 'Kolkata DC', point: [88.36, 22.57], status: 'active' };

function renderMap(props = {}) {
  return render(
    <MapView
      shipments={[]}
      fitShipments={[]}
      hubs={[HUB]}
      selectedId={null}
      onSelect={() => {}}
      draft={{ active: false }}
      pickMode={false}
      onMapPick={() => {}}
      onViewportChange={() => {}}
      {...props}
    />,
  );
}

describe('hub layer chrome', () => {
  beforeEach(() => vi.clearAllMocks());

  it('offers a labelled toggle, pressed by default when hubs exist', () => {
    renderMap();

    const toggle = screen.getByRole('button', { name: 'Toggle hubs layer' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(toggle.textContent).toMatch(/hubs on/i);
  });

  it('toggles the layer off and back on', () => {
    renderMap();

    const toggle = screen.getByRole('button', { name: 'Toggle hubs layer' });
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.textContent).toMatch(/hubs off/i);

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('disables the toggle and explains when hubs are unavailable', () => {
    renderMap({ hubsAvailable: false, hubs: [] });

    const toggle = screen.getByRole('button', { name: 'Toggle hubs layer' });
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText(/hubs are unavailable/i)).toBeTruthy();
  });

  it('shows hubs in a separate context legend group, not as a status', () => {
    renderMap();

    expect(screen.getByText('Context')).toBeTruthy();
    expect(screen.getByText(/Hub \(not status\)/)).toBeTruthy();
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('Freshness')).toBeTruthy();
    expect(screen.getByText('Mode')).toBeTruthy();
  });
});
