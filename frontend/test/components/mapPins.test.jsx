import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Pins must sit on the right place. The API sends GeoJSON points as
// [longitude, latitude]; Leaflet wants [latitude, longitude]. A swap puts a
// shipment in the wrong country and is invisible in a unit test that only
// checks that a marker exists, so this test reads the coordinates back out of
// the Leaflet stub.

const leaflet = vi.hoisted(() => ({ markers: [], circles: [], polylines: [] }));

vi.mock('leaflet', () => {
  const layerObject = () => {
    const node = {
      bindTooltip: () => node,
      on: () => node,
      addTo: () => node,
    };
    return node;
  };

  const group = { addTo: () => group, clearLayers: () => group };

  const marker = (latlng, options) => {
    leaflet.markers.push({ latlng, html: options?.icon?.html ?? '' });
    return layerObject();
  };

  const circleMarker = (latlng, options) => {
    leaflet.circles.push({ latlng, options });
    return layerObject();
  };

  const polyline = (latlngs, options) => {
    leaflet.polylines.push({ latlngs, options });
    return layerObject();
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
    circleMarker,
    circle: circleMarker,
    polyline,
    divIcon: (options) => ({ html: options?.html ?? '' }),
    latLngBounds: () => ({}),
    tileLayer: () => layerObject(),
    control: { zoom: () => layerObject() },
  };

  return { default: L, ...L };
});

vi.mock('maplibre-gl', () => ({ setWorkerUrl: vi.fn() }));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url', () => ({ default: 'worker.js' }));
vi.mock('@maplibre/maplibre-gl-leaflet', () => ({ default: () => ({ addTo: () => ({}) }) }));

import MapView from '../../src/map/MapView.jsx';

// GeoJSON order: [longitude, latitude]. Kolkata and Mumbai.
const SHIPMENT = {
  id: 'shp-1',
  reference: 'LIVE-1',
  status: 'in_transit',
  mode: 'live',
  origin: { label: 'Kolkata', point: [88.36, 22.57] },
  destination: { label: 'Mumbai', point: [72.87, 19.07] },
  currentLocation: { point: [88.36, 22.57], type: 'gps', observedAt: null },
};
const HUB = { id: 'hub-1', name: 'Mumbai DC', point: [72.87, 19.07], status: 'active' };

function renderMap(props = {}) {
  return render(
    <MapView
      shipments={[SHIPMENT]}
      fitShipments={[SHIPMENT]}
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

describe('map pin points', () => {
  beforeEach(() => {
    leaflet.markers.length = 0;
    leaflet.circles.length = 0;
    leaflet.polylines.length = 0;
    vi.clearAllMocks();
  });

  it('puts the shipment and hub pins at latitude then longitude', () => {
    renderMap();

    const ship = leaflet.markers.find((entry) => entry.html.includes('ship'));
    const hub = leaflet.markers.find((entry) => entry.html.includes('hub'));

    expect(ship.latlng).toEqual([22.57, 88.36]);
    expect(hub.latlng).toEqual([19.07, 72.87]);
  });

  it('draws the selected route endpoints on the two places, not mirrored', () => {
    renderMap({ selectedId: 'shp-1' });

    const endpoints = leaflet.circles
      .filter((entry) => entry.options?.className === 'map-endpoint')
      .map((entry) => entry.latlng);

    expect(endpoints).toEqual([
      [22.57, 88.36],
      [19.07, 72.87],
    ]);

    const route = leaflet.polylines.at(-1);
    expect(route.latlngs).toEqual([
      [22.57, 88.36],
      [19.07, 72.87],
    ]);
  });
});
