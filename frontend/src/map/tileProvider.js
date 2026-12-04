const DEFAULT_PROVIDER = 'openfreemap';

export const TILE_PROVIDERS = Object.freeze({
  openfreemap: Object.freeze({
    id: 'openfreemap',
    kind: 'vector',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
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
