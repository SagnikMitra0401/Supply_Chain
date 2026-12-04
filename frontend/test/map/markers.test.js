import { describe, expect, it } from 'vitest';
import {
  LEGEND_ITEMS,
  fitViewForPoints,
  freshnessLabel,
  locationTypeLabel,
  mappableShipments,
  plottablePoints,
  shipmentFocusPoint,
  statusGlyph,
  statusMeta,
} from '../../src/map/markers.js';
import { TILE_PROVIDERS, resolveTileProvider } from '../../src/map/tileProvider.js';

describe('tile provider', () => {
  it('defaults to the keyless OpenFreeMap provider', () => {
    expect(resolveTileProvider(undefined).id).toBe('openfreemap');
    expect(resolveTileProvider('').id).toBe('openfreemap');
    expect(resolveTileProvider('unknown-provider').id).toBe('openfreemap');
  });

  it('accepts the documented raster fallback by name', () => {
    expect(resolveTileProvider(' OSM ').id).toBe('osm');
    expect(TILE_PROVIDERS.osm.kind).toBe('raster');
    expect(TILE_PROVIDERS.osm.urlTemplate).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  });

  it('requires attribution for both providers and carries no credentials', () => {
    for (const provider of Object.values(TILE_PROVIDERS)) {
      expect(provider.attribution).toMatch(/OpenStreetMap/);
      expect(JSON.stringify(provider)).not.toMatch(/key|token|secret/i);
    }
  });
});

describe('status and provenance labels', () => {
  it('maps each shipment status to a label and tone', () => {
    expect(statusMeta('exception')).toEqual({ label: 'Exception', tone: 'danger' });
    expect(statusMeta('in_transit').label).toBe('In transit');
    expect(statusMeta('not-a-status').tone).toBe('neutral');
  });

  it('names every location type distinctly', () => {
    expect(locationTypeLabel('gps')).toBe('GPS position');
    expect(locationTypeLabel('carrier_scan')).toBe('Carrier scan');
    expect(locationTypeLabel(undefined)).toBe('No location');
  });
});

describe('freshness', () => {
  const now = new Date('2026-12-03T12:00:00.000Z').getTime();

  it('reports no location when there is no observation', () => {
    expect(freshnessLabel(null, now)).toBe('No location reported');
  });

  it('describes minutes, hours and days', () => {
    expect(freshnessLabel('2026-12-03T11:59:40.000Z', now)).toBe('Observed just now');
    expect(freshnessLabel('2026-12-03T11:30:00.000Z', now)).toBe('Observed 30 min ago');
    expect(freshnessLabel('2026-12-03T09:00:00.000Z', now)).toBe('Observed 3 h ago');
    expect(freshnessLabel('2026-12-01T12:00:00.000Z', now)).toBe('Observed 2 d ago');
  });

  it('does not produce a negative age for clock skew', () => {
    expect(freshnessLabel('2026-12-03T12:05:00.000Z', now)).toBe('Observed just now');
  });
});

describe('plottable data', () => {
  it('never plots a shipment without a current location', () => {
    const samples = [
      { id: 'a', currentLocation: { point: [88.36, 22.57] } },
      { id: 'b', currentLocation: null },
    ];

    expect(mappableShipments(samples).map((shipment) => shipment.id)).toEqual(['a']);
  });

  it('converts GeoJSON points into Leaflet latitude/longitude pairs', () => {
    const points = plottablePoints(
      [{ currentLocation: { point: [88.36, 22.57] } }],
      [{ point: [72.87, 19.07] }],
    );

    expect(points).toEqual([
      [22.57, 88.36],
      [19.07, 72.87],
    ]);
  });
});

describe('map focus point', () => {
  it('prefers the current location over the route endpoints', () => {
    expect(
      shipmentFocusPoint({
        currentLocation: { point: [88.36, 22.57] },
        origin: { point: [72.87, 19.07] },
        destination: { point: [80.27, 13.08] },
      }).coordinates,
    ).toEqual([88.36, 22.57]);
  });

  it('falls back to the midpoint of a newly created route', () => {
    const point = shipmentFocusPoint({
      currentLocation: null,
      origin: { point: [88.36, 22.57] },
      destination: { point: [72.87, 19.07] },
    });

    expect(point.coordinates[0]).toBeCloseTo(80.615, 3);
    expect(point.coordinates[1]).toBeCloseTo(20.82, 3);
  });

  it('returns null when nothing can be plotted', () => {
    expect(shipmentFocusPoint({ currentLocation: null })).toBe(null);
    expect(shipmentFocusPoint(null)).toBe(null);
  });
});

describe('viewport fit', () => {
  it('does not frame an empty set', () => {
    expect(fitViewForPoints([])).toBe(null);
    expect(fitViewForPoints(null)).toBe(null);
  });

  it('centres and zooms on a single shipment', () => {
    expect(fitViewForPoints([[22.57, 88.36]])).toEqual({
      type: 'center',
      center: [22.57, 88.36],
      zoom: 8,
    });
  });

  it('bounds every shipment and caps the zoom', () => {
    const fit = fitViewForPoints([
      [22.57, 88.36],
      [19.07, 72.87],
    ]);

    expect(fit.type).toBe('bounds');
    expect(fit.bounds).toEqual([
      [19.07, 72.87],
      [22.57, 88.36],
    ]);
    expect(fit.maxZoom).toBe(12);
    expect(fit.padding).toBeGreaterThan(0);
  });
});

describe('legend and marker glyphs', () => {
  it('gives every status a legend row', () => {
    expect(LEGEND_ITEMS.map((entry) => entry.status)).toEqual([
      'created',
      'in_transit',
      'delayed',
      'exception',
      'delivered',
      'cancelled',
    ]);
  });

  it('assigns every row a tone that the CSS palette defines', () => {
    const tones = new Set(LEGEND_ITEMS.map((entry) => entry.tone));
    expect([...tones].sort()).toEqual(['danger', 'info', 'neutral', 'positive', 'warning']);

    const byStatus = Object.fromEntries(LEGEND_ITEMS.map((entry) => [entry.status, entry]));
    expect(byStatus.created.tone).toBe('neutral');
    expect(byStatus.cancelled.tone).toBe('neutral');
    expect(byStatus.in_transit.tone).toBe('info');
  });

  it('distinguishes cancelled from created by shape, not just colour', () => {
    expect(statusGlyph('created')).toBe('filled');
    expect(statusGlyph('cancelled')).toBe('hollow');
    expect(statusGlyph('in_transit')).toBe('filled');
    expect(statusGlyph('not-a-status')).toBe('filled');
  });
});
