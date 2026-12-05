const DEFAULT_PROVIDER = 'openfreemap';

export const TILE_PROVIDERS = Object.freeze({
  openfreemap: Object.freeze({
    id: 'openfreemap',
    kind: 'vector',
    // The dark style is the product basemap: the workspace is a dark operations
    // surface, and inverting a light style lost road hierarchy and shifted the
    // palette. The raster fallback below stays light and is labelled.
    styleUrl: 'https://tiles.openfreemap.org/styles/dark',
    attribution: 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors',
    maxZoom: 19,
  }),
  osm: Object.freeze({
    id: 'osm',
    kind: 'raster',
    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19,
  }),
});

export function resolveTileProvider(value) {
  const requested = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return TILE_PROVIDERS[requested] ?? TILE_PROVIDERS[DEFAULT_PROVIDER];
}

export const selectedTileProvider = resolveTileProvider(import.meta.env.VITE_MAP_PROVIDER);
