import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { setWorkerUrl } from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import maplibreGL from '@maplibre/maplibre-gl-leaflet';
import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TILE_PROVIDERS, selectedTileProvider } from './tileProvider.js';
import { bboxFromBounds } from './filterQuery.js';
import {
  LEGEND_GROUPS,
  NETWORK_LEGEND_ITEMS,
  fitViewForPoints,
  freshnessLabel,
  freshnessState,
  locationTypeLabel,
  modeLabel,
  plottablePoints,
  shipmentFocusPoint,
  statusGlyph,
  statusMeta,
} from './markers.js';
import {
  clusterCenter,
  clusterDiameter,
  clusterShipments,
  clusterSummary,
  donutBackground,
} from './clusters.js';

setWorkerUrl(maplibreWorkerUrl);

const ENDPOINT_CLASS = 'map-endpoint';
const DRAFT_CLASS = 'map-draft-point';
const CLUSTER_MAX_ZOOM = 11;

export default function MapView({
  shipments,
  fitShipments = shipments,
  hubs,
  hubsAvailable = true,
  selectedId,
  onSelect,
  draft,
  pickMode,
  onMapPick,
  onViewportChange,
  drawRoutes = false,
  // ADR 0020 network overlay: zone extents, hub coverage and role markers.
  // `networkZones` is [{ id, name, maxDeliveryRadiusKm, major: { point } }] and
  // hubs may carry `role` and `coverageRadiusKm`.
  networkZones = [],
  networkDraft = null,
  // N7a: boundary corners being drawn, in [longitude, latitude] order.
  boundaryDraft = [],
  pickLabel = null,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerLayerRef = useRef(null);
  const pickRef = useRef(null);
  const viewportRef = useRef(null);
  const shipmentsRef = useRef(shipments);
  const fitShipmentsRef = useRef(fitShipments);
  const drawRef = useRef(() => {});
  const fittedRef = useRef(false);
  const reducedMotionRef = useRef(false);
  const [notice, setNotice] = useState(null);
  const [clusterIds, setClusterIds] = useState(null);
  const [hubsVisible, setHubsVisible] = useState(true);
  // On short desktops the legend is a third of the map, so it starts folded to a
  // title row and the operator opens it when needed. Taller viewports keep the
  // full legend open (FR-MAP-06 still requires it to be present either way).
  const [legendOpen, setLegendOpen] = useState(() => {
    if (typeof window === 'undefined' || !window.innerHeight) return true;
    return window.innerHeight >= 900;
  });

  // Reduced motion: pans and fits become instant (DESIGN_SYSTEM §10).
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;

    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      reducedMotionRef.current = query.matches;
    };
    update();
    query.addEventListener?.('change', update);

    return () => query.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    pickRef.current = pickMode ? onMapPick : null;
  }, [pickMode, onMapPick]);

  useEffect(() => {
    viewportRef.current = onViewportChange ?? null;
  }, [onViewportChange]);

  useEffect(() => {
    shipmentsRef.current = shipments;
  }, [shipments]);

  useEffect(() => {
    fitShipmentsRef.current = fitShipments;
  }, [fitShipments]);

  // A cluster either zooms apart or, when its shipments sit on the same point
  // (many orders leaving one city), opens the list of what it contains.
  const handleClusterClick = useCallback((cluster) => {
    const map = mapRef.current;
    if (!map) return;

    if (cluster.count > 1 && cluster.spread > 18 && map.getZoom() < CLUSTER_MAX_ZOOM) {
      const bounds = L.latLngBounds(
        cluster.members.map((member) => [
          member.currentLocation.point[1],
          member.currentLocation.point[0],
        ]),
      );
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 12, animate: !reducedMotionRef.current });
      setClusterIds(null);
      return;
    }

    setClusterIds(cluster.members.map((member) => member.id));
  }, []);

  const handleFit = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const fit = fitViewForPoints(plottablePoints(fitShipmentsRef.current, []));
    if (!fit) return;

    setClusterIds(null);
    applyFit(map, fit, !reducedMotionRef.current);
  }, []);

  useEffect(() => {
    setClusterIds(null);
  }, [selectedId]);

  useEffect(() => {
    const map = L.map(containerRef.current, { minZoom: 4, maxZoom: 18 }).setView([21.8, 80.5], 6);
    mapRef.current = map;

    map.on('click', (event) => {
      const pick = pickRef.current;
      if (pick) pick(event.latlng);
    });

    let viewportTimer = null;
    const emitViewport = () => {
      const emit = viewportRef.current;
      if (emit) emit(bboxFromBounds(map.getBounds()));
    };

    // One handler for both: the marker layer is clustered in pixels, so it has to
    // be redrawn after any pan or zoom, and an open cluster no longer matches
    // what is on screen once the map moves.
    const handleMoveEnd = () => {
      drawRef.current();
      setClusterIds(null);
      if (viewportTimer) clearTimeout(viewportTimer);
      viewportTimer = setTimeout(emitViewport, 300);
    };

    map.on('moveend', handleMoveEnd);
    map.whenReady(emitViewport);

    let cancelled = false;
    let vectorLayer = null;

    const addRasterLayer = (provider) => {
      if (cancelled) return;
      const raster = L.tileLayer(provider.urlTemplate, {
        attribution: provider.attribution,
        maxZoom: provider.maxZoom,
      });
      raster.on('tileerror', () => {
        setNotice('Map tiles could not be loaded. The shipment list and details remain available.');
      });
      raster.addTo(map);
    };

    const fallBackToRaster = () => {
      setNotice('Vector tiles are unavailable. Showing the OpenStreetMap raster fallback.');
      addRasterLayer(TILE_PROVIDERS.osm);
    };

    if (selectedTileProvider.kind === 'vector') {
      try {
        vectorLayer = maplibreGL({
          style: selectedTileProvider.styleUrl,
          attribution: selectedTileProvider.attribution,
        }).addTo(map);

        const styleMap = vectorLayer.getMaplibreMap?.();
        let styleLoaded = false;

        // MapLibre reports every resource error here, including late glyph and
        // sprite misses. Only a failure before the style loads means the style
        // itself is unusable and the raster fallback should take over.
        styleMap?.on('style.load', () => {
          styleLoaded = true;
        });
        styleMap?.on('error', () => {
          if (styleLoaded || !vectorLayer || !map.hasLayer(vectorLayer)) return;
          map.removeLayer(vectorLayer);
          vectorLayer = null;
          fallBackToRaster();
        });
      } catch {
        fallBackToRaster();
      }
    } else {
      addRasterLayer(selectedTileProvider);
    }

    return () => {
      cancelled = true;
      if (viewportTimer) clearTimeout(viewportTimer);
      map.remove();
      mapRef.current = null;
      markerLayerRef.current = null;
    };
  }, []);

  // Frame the first matching shipments once, so the map opens on data instead of
  // an empty default extent. The fallback list covers the first load: the
  // default viewport can be empty, in which case no map rows exist yet to fit.
  // Later viewport changes are left to the operator.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fittedRef.current) return;

    const plotted = plottablePoints(shipments, []);
    const fallback = plotted.length > 0 ? plotted : plottablePoints(fitShipments, []);
    const fit = fitViewForPoints(fallback);
    if (!fit) return;

    fittedRef.current = true;
    applyFit(map, fit, false);
  }, [shipments, fitShipments]);

  useEffect(() => {
    const draw = () => {
      const map = mapRef.current;
      if (!map) return;

      if (markerLayerRef.current) map.removeLayer(markerLayerRef.current);
      const layer = L.layerGroup().addTo(map);
      markerLayerRef.current = layer;

      // The network is geography, so it is drawn under the shipments: a zone's
      // extent circle and each non-major hub's coverage radius, then the hubs
      // themselves with a role-specific glyph (never colour alone).
      if (hubsVisible) {
        for (const zone of networkZones) addZoneExtent(layer, zone);
        for (const hub of hubs) addHubCoverage(layer, hub);
        if (networkDraft) addNetworkDraft(layer, networkDraft);
        if (boundaryDraft.length > 0) addBoundaryDraft(layer, boundaryDraft);
      }

      for (const hub of hubsVisible ? hubs : []) {
        const role = hub.role ?? null;
        const marker = L.marker([hub.point[1], hub.point[0]], {
          icon: divIcon(`<span class="hub${role ? ` hub--${role}` : ''}"></span>`),
          keyboard: false,
        });
        marker.bindTooltip(
          `${hub.name} · ${role ? role.charAt(0).toUpperCase() + role.slice(1) : 'Hub'}`,
          {
            direction: 'top',
            offset: [0, -8],
            className: 'map__tip',
          },
        );
        marker.addTo(layer);
      }

      // The selected shipment is looked up across every row, not only plotted
      // ones: a shipment without a reported position still has an origin and
      // destination, and those endpoints are what the map can honestly show.
      const plottable = shipments.filter((shipment) => shipment.currentLocation?.point);
      // While a route is being drafted the map belongs to the draft: keeping the
      // previous selection's connector and endpoints on screen made two routes
      // look like one.
      const selected = draft?.active
        ? null
        : (shipments.find((shipment) => shipment.id === selectedId) ?? null);

      const project = (point) => {
        const projected = map.latLngToContainerPoint([point[1], point[0]]);
        return [projected.x, projected.y];
      };

      const radius = Math.max(16, 54 - map.getZoom() * 5);
      const clusters = clusterShipments(plottable, { project, radius });

      // The selected shipment stays inside its cluster: pulling it out hid the
      // other same-city shipments behind it, so the badge is highlighted instead.
      for (const cluster of clusters) {
        const containsSelection = cluster.members.some((member) => member.id === selectedId);

        if (cluster.count === 1) {
          addShipmentDot(layer, cluster.members[0], onSelect, containsSelection);
        } else {
          addCluster(layer, cluster, handleClusterClick, containsSelection);
        }
      }

      if (selected) {
        addEndpoint(layer, selected.origin, `Origin · ${selected.reference}`);
        addEndpoint(layer, selected.destination, `Destination · ${selected.reference}`);
        addSelectedRoute(layer, selected);
      }

      // The orders map shows each leg's hub → destination line as indicative
      // geometry: a planned route only exists when a carrier supplies one.
      if (drawRoutes) {
        for (const shipment of shipments) {
          if (shipment.id === selectedId) continue;
          addIndicativeRoute(layer, shipment);
        }
      }

      if (draft?.origin && draft?.destination) {
        addDraftLine(layer, draft.origin.point, draft.destination.point);
      }

      if (draft?.origin) {
        addDraftPoint(layer, draft.origin.point, `Draft origin ${draft.origin.label ?? ''}`);
      }
      if (draft?.destination) {
        addDraftPoint(
          layer,
          draft.destination.point,
          `Draft destination ${draft.destination.label ?? ''}`,
        );
      }
    };

    drawRef.current = draw;
    draw();
  }, [
    shipments,
    hubs,
    selectedId,
    draft,
    onSelect,
    handleClusterClick,
    hubsVisible,
    drawRoutes,
    networkZones,
    networkDraft,
    boundaryDraft,
  ]);

  // Focus a newly selected shipment only when the selection itself changes.
  // Depending on the shipment rows here re-centred the map after every viewport
  // fetch, which made dragging snap back to the selected marker. Without a
  // reported position the endpoints are framed instead, so the selection still
  // has a visible consequence without inventing a location.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;

    const selected = shipmentsRef.current.find((shipment) => shipment.id === selectedId);
    if (!selected) return;

    const animate = !reducedMotionRef.current;
    const origin = selected.origin?.point;
    const destination = selected.destination?.point;

    if (selected.currentLocation?.point) {
      const point = shipmentFocusPoint(selected);
      map.panTo([point.coordinates[1], point.coordinates[0]], { animate });
      return;
    }

    if (origin && destination) {
      map.fitBounds(L.latLngBounds([origin[1], origin[0]], [destination[1], destination[0]]), {
        padding: [56, 56],
        maxZoom: 8,
        animate,
      });
      return;
    }

    const fallback = shipmentFocusPoint(selected);
    if (fallback) {
      map.panTo([fallback.coordinates[1], fallback.coordinates[0]], { animate });
    }
  }, [selectedId]);

  const selected = shipments.find((shipment) => shipment.id === selectedId) ?? null;
  const clustered = clusterIds
    ? shipments.filter((shipment) => clusterIds.includes(shipment.id))
    : [];
  const canFit = plottablePoints(fitShipments, []).length > 0;
  const plottedCount = shipments.filter((shipment) => shipment.currentLocation?.point).length;

  return (
    <div className={pickMode ? 'map map--picking' : 'map'}>
      <div
        ref={containerRef}
        className="map__canvas"
        role="application"
        aria-label="Shipment map"
        aria-describedby="map-view-summary"
      />
      <p id="map-view-summary" className="visually-hidden">
        {plottedCount} shipments plotted in the current view.
        {selected ? ` Selected shipment ${selected.reference}.` : ' No shipment selected.'}
      </p>

      <div className="map__controls">
        {canFit ? (
          <button
            type="button"
            className="map__fit"
            title="Frame the filtered shipments"
            onClick={handleFit}
          >
            Fit
          </button>
        ) : null}

        <button
          type="button"
          className="map__layers"
          aria-label="Toggle hubs layer"
          aria-pressed={hubsVisible && hubsAvailable}
          disabled={!hubsAvailable}
          title={
            hubsAvailable
              ? 'Show or hide hubs'
              : 'Hubs are unavailable; the map and list still work'
          }
          onClick={() => setHubsVisible((previous) => !previous)}
        >
          {hubsAvailable ? (hubsVisible ? 'Hubs on' : 'Hubs off') : 'Hubs n/a'}
        </button>
      </div>

      {pickMode ? (
        <p className="map__pick-hint" role="status">
          Click the map to set the{' '}
          {pickLabel ?? (draft?.step === 'destination' ? 'destination' : 'origin')}.
        </p>
      ) : null}

      {notice || !hubsAvailable ? (
        <div className="map__notices">
          {!hubsAvailable ? (
            <p className="map__notice" role="status">
              Hubs are unavailable. Shipments, list and detail still work.
            </p>
          ) : null}
          {notice ? (
            <p className="map__notice" role="status">
              {notice}
            </p>
          ) : null}
        </div>
      ) : null}

      <details
        className="map__legend"
        aria-label="Map legend"
        open={legendOpen}
        onToggle={(event) => setLegendOpen(event.currentTarget.open)}
      >
        <summary className="map__legend-title">Legend</summary>
        {LEGEND_GROUPS.map((group) => (
          <div key={group.id} className="map__legend-group">
            <p className="map__legend-group-title">{group.title}</p>
            <ul className="map__legend-items">
              {group.items.map((item) => (
                <li key={item.status ?? item.state ?? item.mode}>
                  <span className={dotClass(itemTone(item), item.glyph)} aria-hidden="true" />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {networkZones.length > 0 || networkDraft ? (
          <div className="map__legend-group">
            <p className="map__legend-group-title">Network</p>
            <ul className="map__legend-items">
              {NETWORK_LEGEND_ITEMS.map((item) => (
                <li key={item.key}>
                  <span className={networkSampleClass(item)} aria-hidden="true" />
                  <span>{item.label}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {drawRoutes ? (
          <div className="map__legend-group">
            <p className="map__legend-group-title">Routes</p>
            <ul className="map__legend-items">
              <li>
                <span className="route-sample" aria-hidden="true" />
                <span>Leg (indicative)</span>
              </li>
            </ul>
          </div>
        ) : null}

        <div className="map__legend-group">
          <p className="map__legend-group-title">Context</p>
          <ul className="map__legend-items">
            <li>
              <span className="hub-sample" aria-hidden="true" />
              <span>Hub (not status)</span>
            </li>
            <li>
              <span className="cluster-sample" aria-hidden="true" />
              <span>Cluster</span>
            </li>
          </ul>
        </div>
      </details>

      {draft?.active ? null : clustered.length > 0 ? (
        <section className="map-panel" aria-label="Clustered shipments">
          <header className="map-panel__head">
            <p className="map-panel__eyebrow">{clustered.length} shipments at this point</p>
            <button
              type="button"
              className="map-panel__close"
              aria-label="Close cluster list"
              onClick={() => setClusterIds(null)}
            >
              ×
            </button>
          </header>

          <ul className="map-panel__list">
            {clustered.map((shipment) => {
              const meta = statusMeta(shipment.status);

              return (
                <li key={shipment.id}>
                  <button
                    type="button"
                    className="map-panel__row"
                    onClick={() => {
                      setClusterIds(null);
                      onSelect(shipment.id);
                    }}
                  >
                    <span
                      className={dotClass(meta.tone, statusGlyph(shipment.status))}
                      aria-hidden="true"
                    />
                    <span className="map-panel__ref">{shipment.reference}</span>
                    <span className="map-panel__status">{meta.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : selected ? (
        <section className="map-panel" aria-label="Selected shipment">
          <header className="map-panel__head">
            <p className="map-panel__eyebrow">Selected</p>
            <button
              type="button"
              className="map-panel__close"
              aria-label="Clear selection"
              onClick={() => onSelect(null)}
            >
              ×
            </button>
          </header>

          <p className="map-panel__ref map-panel__ref--large">{selected.reference}</p>

          <p className="map-panel__line">
            <span className={`chip chip--${statusMeta(selected.status).tone}`}>
              {statusMeta(selected.status).label}
            </span>
            <span className="map-panel__muted">
              {selected.mode === 'simulation' ? 'Simulated' : 'Live'}
            </span>
          </p>

          <p className="map-panel__muted">
            {selected.currentLocation?.point
              ? `${locationTypeLabel(selected.currentLocation.type)} · ${freshnessLabel(
                  selected.currentLocation.observedAt,
                )}`
              : 'Not plotted: no position has been reported.'}
          </p>

          {selected.currentLocation?.point ? (
            <p className="map-panel__muted">
              {selected.currentLocation.point[1].toFixed(4)},{' '}
              {selected.currentLocation.point[0].toFixed(4)}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function applyFit(map, fit, animate) {
  if (fit.type === 'center') {
    map.setView(fit.center, fit.zoom, { animate });
    return;
  }

  map.fitBounds(fit.bounds, {
    padding: [fit.padding, fit.padding],
    maxZoom: fit.maxZoom,
    animate,
  });
}

function divIcon(html) {
  return L.divIcon({ className: 'map-icon', iconSize: [0, 0], iconAnchor: [0, 0], html });
}

function dotClass(tone, glyph) {
  return `dot tone-${tone}${glyph === 'hollow' ? ' dot--hollow' : ''}${
    glyph === 'dashed' ? ' dot--dashed' : ''
  }`;
}

function itemTone(item) {
  if (item.tone) return item.tone;
  if (item.mode === 'live') return 'created';
  return 'cancelled';
}

// A stale or simulated shipment has to be distinguishable without relying on
// hue (DESIGN_SYSTEM §3.5, §3.6). Freshness is a ring on the inner dot; mode is
// a dashed outer ring, so the two can coexist.
function addShipmentDot(layer, shipment, onSelect, selected = false) {
  const meta = statusMeta(shipment.status);
  const classes = ['ship', `tone-${meta.tone}`];
  const freshness = freshnessState(shipment.currentLocation?.observedAt);

  if (statusGlyph(shipment.status) === 'hollow') classes.push('ship--hollow');
  if (freshness !== 'fresh') classes.push(`ship--freshness-${freshness}`);
  if (shipment.mode === 'simulation') classes.push('ship--simulated');
  if (selected) classes.push('ship--selected');

  const marker = L.marker([shipment.currentLocation.point[1], shipment.currentLocation.point[0]], {
    icon: divIcon(`<span class="${classes.join(' ')}"></span>`),
    keyboard: false,
    riseOnHover: true,
    zIndexOffset: selected ? 1000 : 0,
  });

  marker.bindTooltip(
    `${shipment.reference} · ${meta.label} · ${modeLabel(shipment.mode)} · ${freshnessLabel(
      shipment.currentLocation?.observedAt,
    )}`,
    {
      direction: 'top',
      offset: [0, -10],
      className: 'map__tip',
    },
  );
  marker.on('click', () => onSelect(shipment.id));
  marker.addTo(layer);
}

function addCluster(layer, cluster, onClick, selected = false) {
  const center = clusterCenter(cluster);
  const classes = ['cluster'];

  if (cluster.simulated) classes.push('cluster--simulated');
  if (selected) classes.push('cluster--selected');

  const marker = L.marker([center[1], center[0]], {
    icon: divIcon(
      `<span class="${classes.join(' ')}" style="--size:${clusterDiameter(
        cluster.count,
      )}px;--ring:${donutBackground(cluster.breakdown)}"><span class="cluster__count">${
        cluster.count
      }</span></span>`,
    ),
    keyboard: false,
    riseOnHover: true,
    zIndexOffset: selected ? 1000 : 0,
  });

  marker.bindTooltip(`${cluster.count} shipments · ${clusterSummary(cluster.breakdown)}`, {
    direction: 'top',
    offset: [0, -10],
    className: 'map__tip',
  });
  marker.on('click', () => onClick(cluster));
  marker.addTo(layer);
}

function addEndpoint(layer, place, tooltip) {
  if (!place?.point) return;

  const marker = L.circleMarker([place.point[1], place.point[0]], {
    radius: 5,
    weight: 1.5,
    dashArray: '2 3',
    fillOpacity: 0,
    className: ENDPOINT_CLASS,
  });
  marker.bindTooltip(tooltip, { direction: 'top', className: 'map__tip' });
  marker.addTo(layer);
}

function addSelectedRoute(layer, shipment) {
  if (typeof L.polyline !== 'function') return;

  const geometry = shipment.plannedRoute?.coordinates;
  const planned =
    Array.isArray(geometry) && geometry.length > 1
      ? geometry.map(([longitude, latitude]) => [latitude, longitude])
      : null;
  const origin = shipment.origin?.point;
  const destination = shipment.destination?.point;
  const indicative =
    origin && destination
      ? [
          [origin[1], origin[0]],
          [destination[1], destination[0]],
        ]
      : null;
  const path = planned ?? indicative;
  if (!path) return;

  L.polyline(path, {
    className: planned ? 'map-route' : 'map-route map-route--indicative',
    weight: planned ? 2.5 : 1.6,
    opacity: 0.9,
    dashArray: planned ? null : '2 7',
    interactive: false,
  }).addTo(layer);
}

function addIndicativeRoute(layer, shipment) {
  const origin = shipment.origin?.point;
  const destination = shipment.destination?.point;
  if (!origin || !destination || typeof L.polyline !== 'function') return;

  L.polyline(
    [
      [origin[1], origin[0]],
      [destination[1], destination[0]],
    ],
    {
      className: 'map-route map-route--indicative',
      weight: 1.6,
      opacity: 0.9,
      dashArray: '2 7',
      interactive: false,
    },
  )
    .bindTooltip(`${shipment.reference} · ${shipment.kind ?? 'delivery'} leg`, {
      sticky: true,
      className: 'map__tip',
    })
    .addTo(layer);
}

function addDraftLine(layer, origin, destination) {

  if (typeof L.polyline !== 'function') return;

  L.polyline(
    [
      [origin.coordinates[1], origin.coordinates[0]],
      [destination.coordinates[1], destination.coordinates[0]],
    ],
    {
      className: 'map-draft-line',
      weight: 2,
      opacity: 0.95,
      dashArray: '5 6',
      interactive: false,
    },
  ).addTo(layer);
}

function networkSampleClass(item) {
  if (item.sample === 'coverage' || item.sample === 'extent') {
    return `zone-sample zone-sample--${item.sample}`;
  }
  return `hub-sample hub-sample--${item.sample}`;
}

function addZoneExtent(layer, zone) {
  // N7a: a written boundary is the zone's shape, so it replaces the estimated
  // radius circle. A zone without one keeps the extent circle as information.
  const ring = zone?.boundary?.coordinates?.[0];
  if (Array.isArray(ring) && ring.length >= 4 && typeof L.polygon === 'function') {
    const latlngs = ring.map((position) => [position[1], position[0]]);
    L.polygon(latlngs, {
      className: 'map-zone map-zone--boundary',
      weight: 1.6,
      dashArray: null,
      fillOpacity: 0.06,
      interactive: false,
    })
      .bindTooltip(`${zone.name} · boundary`, { sticky: true, className: 'map__tip' })
      .addTo(layer);
    return;
  }

  if (typeof L.circle !== 'function') return;
  const point = zone?.major?.point;
  if (!point || !Number.isFinite(zone?.maxDeliveryRadiusKm)) return;

  L.circle([point[1], point[0]], {
    radius: zone.maxDeliveryRadiusKm * 1000,
    className: 'map-zone',
    weight: 1.2,
    dashArray: '5 7',
    fillOpacity: 0.05,
    interactive: false,
  })
    .bindTooltip(`${zone.name} · ${zone.maxDeliveryRadiusKm} km extent`, {
      sticky: true,
      className: 'map__tip',
    })
    .addTo(layer);
}

function addHubCoverage(layer, hub) {
  if (typeof L.circle !== 'function') return;
  if (!hub?.point || !Number.isFinite(hub?.coverageRadiusKm)) return;
  if ((hub.role ?? null) === 'major') return;

  // Solid, unlike the dashed zone extent: a minor's reach is a fact, the zone
  // extent is the promise the zone as a whole makes.
  L.circle([hub.point[1], hub.point[0]], {
    radius: hub.coverageRadiusKm * 1000,
    className: 'map-zone map-zone--coverage',
    weight: 1,
    fillOpacity: 0.04,
    interactive: false,
  }).addTo(layer);
}

function addBoundaryDraft(layer, points) {
  const latlngs = points.map(([lng, lat]) => [lat, lng]);

  if (latlngs.length >= 3 && typeof L.polygon === 'function') {
    L.polygon(latlngs, {
      className: 'map-zone map-zone--boundary map-zone--draft',
      weight: 2,
      fillOpacity: 0.08,
      interactive: false,
    }).addTo(layer);
  } else if (typeof L.polyline === 'function') {
    L.polyline(latlngs, {
      className: 'map-zone map-zone--draft',
      weight: 2,
      interactive: false,
    }).addTo(layer);
  }

  if (typeof L.circleMarker !== 'function') return;
  for (const point of latlngs) {
    L.circleMarker(point, {
      radius: 4,
      className: 'map-vertex',
      weight: 1.5,
      fillOpacity: 1,
      interactive: false,
    }).addTo(layer);
  }
}

function addNetworkDraft(layer, preview) {
  if (!preview?.point) return;

  if (typeof L.circle === 'function' && Number.isFinite(preview.coverageRadiusKm)) {
    L.circle([preview.point[1], preview.point[0]], {
      radius: preview.coverageRadiusKm * 1000,
      className: 'map-zone map-zone--coverage map-zone--draft',
      weight: 1.4,
      dashArray: '3 4',
      fillOpacity: 0.06,
      interactive: false,
    }).addTo(layer);
  }

  const marker = L.circleMarker([preview.point[1], preview.point[0]], {
    radius: 8,
    weight: 2,
    dashArray: '3 3',
    fillOpacity: 0.18,
    className: DRAFT_CLASS,
  });
  marker.bindTooltip(preview.label ?? 'New hub position', {
    direction: 'top',
    className: 'map__tip',
  });
  marker.addTo(layer);
}

function addDraftPoint(layer, point, tooltip) {
  const marker = L.circleMarker([point.coordinates[1], point.coordinates[0]], {
    radius: 7,
    weight: 2,
    fillOpacity: 0.9,
    className: DRAFT_CLASS,
  });
  marker.bindTooltip(tooltip, { direction: 'top', className: 'map__tip' });
  marker.addTo(layer);
}
