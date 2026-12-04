import { describe, expect, it } from 'vitest';
import {
  LEGEND_GROUPS,
  LEGEND_ITEMS,
  FRESHNESS_ITEMS,
  MODE_ITEMS,
  fitViewForPoints,
  freshnessLabel,
  freshnessState,
  locationTypeLabel,
  mappableShipments,
  modeLabel,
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
  it('maps each shipment status to a label and a status-keyed tone', () => {
    expect(statusMeta('exception')).toEqual({ label: 'Exception', tone: 'exception' });
    expect(statusMeta('in_transit').label).toBe('In transit');
    expect(statusMeta('not-a-status').tone).toBe('created');
    expect(statusMeta(null).label).toBe('Unknown status');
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

  it('classifies the same thresholds the label and ring use', () => {
    const at = (minutes) => new Date(now - minutes * 60_000).toISOString();

    expect(freshnessState(null, now)).toBe('unknown');
    expect(freshnessState('not-a-date', now)).toBe('unknown');
    expect(freshnessState(at(0), now)).toBe('fresh');
    expect(freshnessState(at(15), now)).toBe('fresh');
    expect(freshnessState(at(16), now)).toBe('aging');
    expect(freshnessState(at(120), now)).toBe('aging');
    expect(freshnessState(at(121), now)).toBe('stale');
    expect(freshnessState(at(-5), now)).toBe('fresh');
  });

  it('labels the mode without a hue', () => {
    expect(modeLabel('simulation')).toBe('Simulated');
    expect(modeLabel('live')).toBe('Live');
    expect(modeLabel(undefined)).toBe('Live');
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

  it('gives every status a distinct tone that the CSS palette defines', () => {
    const tones = new Set(LEGEND_ITEMS.map((entry) => entry.tone));
    expect(tones.size).toBe(LEGEND_ITEMS.length);

    const byStatus = Object.fromEntries(LEGEND_ITEMS.map((entry) => [entry.status, entry]));
    expect(byStatus.created.tone).toBe('created');
    expect(byStatus.cancelled.tone).toBe('cancelled');
    expect(byStatus.in_transit.tone).toBe('in-transit');
  });

  it('distinguishes cancelled from created by shape, not just colour', () => {
    expect(statusGlyph('created')).toBe('filled');
    expect(statusGlyph('cancelled')).toBe('hollow');
    expect(statusGlyph('in_transit')).toBe('filled');
    expect(statusGlyph('not-a-status')).toBe('filled');
  });
});

describe('legend grouping', () => {
  it('never merges status, freshness and mode', () => {
    expect(LEGEND_GROUPS.map((group) => group.id)).toEqual(['status', 'freshness', 'mode']);
    expect(LEGEND_GROUPS.every((group) => group.items.length > 0)).toBe(true);
  });

  it('covers every status, all four freshness states and both modes', () => {
    const byId = Object.fromEntries(LEGEND_GROUPS.map((group) => [group.id, group]));

    expect(byId.status.items.map((item) => item.status)).toEqual(
      LEGEND_ITEMS.map((item) => item.status),
    );
    expect(byId.freshness.items.map((item) => item.state)).toEqual(
      FRESHNESS_ITEMS.map((item) => item.state),
    );
    expect(byId.mode.items.map((item) => item.mode)).toEqual(['live', 'simulation']);
    expect(MODE_ITEMS).toHaveLength(2);
  });

  it('gives each group a text label, not colour alone', () => {
    for (const group of LEGEND_GROUPS) {
      expect(group.title.length).toBeGreaterThan(0);
      for (const item of group.items) {
        expect(typeof item.label).toBe('string');
        expect(item.label.length).toBeGreaterThan(0);
      }
    }
  });
});
