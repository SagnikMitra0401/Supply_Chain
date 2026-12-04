# ADR 0007: Keyless OpenFreeMap tiles with a documented OpenStreetMap dev fallback

- Status: Accepted
- Date: 2026-12-03

## Context

ADR 0005 fixes Leaflet and requires the tile provider to be chosen on terms, rate limits,
coverage, attribution and cost, behind a replaceable interface. Phase 1 must work on free
hosting without a paid plan, and `NFR-SEC-02` and `AGENT_RULES.md` §7 forbid API keys in the
frontend bundle, so a keyed tile URL in the browser is not an acceptable default. `MAP_UX.md` §9
requires treating OpenStreetMap data rights separately from permission to use the public OSM
tile servers.

## Decision

- The Phase 1 default is the OpenFreeMap public instance (`https://tiles.openfreemap.org`), which
  is keyless, free, permits commercial use and publishes no request or view limit.
- Tiles are vector tiles rendered inside Leaflet through `maplibre-gl` and
  `@maplibre/maplibre-gl-leaflet`; Leaflet remains the map and interaction library.
- All tile configuration lives in one frontend adapter module. URL templates, styles, attribution
  and zoom limits are not built anywhere else, so a provider switch touches one file.
- Required attribution is shown on the map, naming OpenFreeMap, OpenMapTiles and OpenStreetMap
  contributors, per the provider terms.
- The documented development and demonstration fallback is the OSM standard raster layer
  (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`) with visible attribution, a valid `Referer`,
  default caching and no prefetching. It is excluded from production configuration, and the
  README records why: the OSM tile policy is best-effort, may block traffic without notice and
  prohibits bulk downloading, prefetching and offline use.
- A keyed provider (CARTO, MapTiler, Stadia, Thunderforest, Mapbox) may be adopted later only
  behind a backend tile proxy so the credential stays server-side. That is Phase 4 or later work
  and needs its own decision.
- Routing and geocoding are not implied by the tile provider (ADR 0005). Phase 1 shows origin,
  destination, last-known location and hub markers, and does not draw a route polyline.

## Consequences

Positive:

- No tile credential in the bundle, so no secret exposure and no frontend key rotation.
- No free-tier request cap or billing surprise; the provider permits commercial use.
- A provider change is confined to one adapter.

Trade-offs:

- Two additional frontend dependencies, a larger bundle and a MapLibre worker setup in Vite.
- The provider publishes no SLA and is donation funded. Slow or missing tiles must degrade to the
  operational list and timeline (`MAP_UX.md` §8), never to a blank canvas.
- OpenFreeMap data is zoom 14 and is overzoomed above that; there is no offline or prefetch
  support.
- The OSM fallback is for development only and must not be described as the production tile
  service.
