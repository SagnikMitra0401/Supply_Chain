import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  assignHubNetwork,
  createHub,
  createNetworkZone,
  errorMessage,
  listNetwork,
  updateNetworkZone,
} from '../api/client.js';
import MapView from '../map/MapView.jsx';
import { distanceKm } from '../map/createDraft.js';

const ROLE_LABELS = { major: 'Major', minor: 'Minor', satellite: 'Satellite' };
const EMPTY_ZONE = { name: '', maxDeliveryRadiusKm: '150' };
const EMPTY_HUB = { name: '', lat: '', lng: '' };
const EMPTY_ASSIGN = {
  hubId: '',
  role: 'major',
  networkZoneId: '',
  parentHubId: '',
  coverageRadiusKm: '25',
};

// A zone's extent is a radius, so the area it covers is πr². The planner uses
// that to show how many hubs a company's chosen coverage radius implies
// (ADR 0020): one major, then one minor per π·coverage² of area.
function hubEstimate(areaKm2, coverageKm) {
  if (!areaKm2 || !coverageKm) return null;
  return Math.max(1, Math.ceil(areaKm2 / (Math.PI * coverageKm ** 2)));
}

export default function NetworkView({ canWrite }) {
  const [overview, setOverview] = useState({ zones: [], unassigned: [] });
  const [zoneForm, setZoneForm] = useState(EMPTY_ZONE);
  const [hubForm, setHubForm] = useState(EMPTY_HUB);
  const [assign, setAssign] = useState(EMPTY_ASSIGN);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  // N7a: a boundary is drawn on the map from this tab. Empty id means no draw.
  const [boundaryZoneId, setBoundaryZoneId] = useState('');
  const [boundaryPoints, setBoundaryPoints] = useState([]);

  const refresh = useCallback(async () => {
    const response = await listNetwork();
    setLoading(false);
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }
    setOverview(response.body ?? { zones: [], unassigned: [] });
    setError(null);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const allHubs = useMemo(() => {
    const hubs = [...(overview.unassigned ?? [])];
    for (const zone of overview.zones ?? []) {
      if (zone.major) hubs.push(zone.major);
      hubs.push(...(zone.minors ?? []), ...(zone.satellites ?? []));
    }
    return hubs.sort((left, right) => left.name.localeCompare(right.name));
  }, [overview]);

  // The map layer needs a flat, geographic view of the network: which zones
  // have an extent, where each hub is, and what each one covers.
  const mapHubs = useMemo(
    () =>
      allHubs
        .map((hub) => {
          const coordinates = hub.location?.coordinates;
          return {
            id: hub.id,
            name: hub.name,
            point:
              Array.isArray(coordinates) && coordinates.length === 2
                ? [coordinates[0], coordinates[1]]
                : null,
            role: hub.effectiveRole ?? hub.networkRole ?? null,
            coverageRadiusKm: hub.coverageRadiusKm ?? null,
          };
        })
        .filter((hub) => hub.point),
    [allHubs],
  );

  const mapZones = useMemo(
    () =>
      (overview.zones ?? []).map((zone) => {
        const coordinates = zone.major?.location?.coordinates;
        return {
          id: zone.id,
          name: zone.name,
          maxDeliveryRadiusKm: zone.maxDeliveryRadiusKm ?? null,
          // N7a: the map draws the written boundary when the zone has one.
          boundary: zone.boundary ?? null,
          major:
            Array.isArray(coordinates) && coordinates.length === 2
              ? { point: [coordinates[0], coordinates[1]] }
              : null,
        };
      }),
    [overview.zones],
  );

  const majors = allHubs.filter((hub) => hub.effectiveRole === 'major');
  const selectedHub = allHubs.find((hub) => hub.id === assign.hubId) ?? null;
  const boundaryZone =
    (overview.zones ?? []).find((zone) => zone.id === boundaryZoneId) ?? null;

  const selectHub = (hubId) => {
    const hub = allHubs.find((candidate) => candidate.id === hubId);
    if (!hub) {
      setAssign(EMPTY_ASSIGN);
      return;
    }
    const zone = (overview.zones ?? []).find((candidate) => candidate.id === hub.networkZoneId);
    setAssign({
      hubId,
      // A zone with no major can only accept its first hub as the major; the API
      // refuses a minor there, so do not offer that dead end.
      role: hub.networkRole ?? (zone && !zone.major ? 'major' : 'minor'),
      networkZoneId: hub.networkZoneId ?? '',
      parentHubId: hub.parentHubId ?? '',
      coverageRadiusKm: hub.coverageRadiusKm ? String(hub.coverageRadiusKm) : '25',
    });
  };

  const run = async (action, successMessage) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const response = await action();
    setBusy(false);
    if (!response.ok) {
      setError(errorMessage(response));
      return null;
    }
    setNotice(successMessage);
    await refresh();
    return response;
  };

  const submitZone = async (event) => {
    event.preventDefault();
    const ok = await run(
      () =>
        createNetworkZone({
          name: zoneForm.name,
          maxDeliveryRadiusKm: zoneForm.maxDeliveryRadiusKm
            ? Number(zoneForm.maxDeliveryRadiusKm)
            : null,
        }),
      `Zone ${zoneForm.name} created. Place its major hub next.`,
    );
    if (ok) setZoneForm(EMPTY_ZONE);
  };

  const submitHub = async (event) => {
    event.preventDefault();
    const latitude = Number(hubForm.lat);
    const longitude = Number(hubForm.lng);
    const name = hubForm.name;
    const response = await run(
      () =>
        createHub({
          name,
          location: { type: 'Point', coordinates: [longitude, latitude] },
        }),
      `${name} created. Choose its role and save the placement.`,
    );
    if (!response) return;

    setHubForm(EMPTY_HUB);
    const zones = overview.zones ?? [];
    const created = response.body;
    if (created?.id) {
      // The next step is always placement, so select the new hub and prefill
      // the zone when there is no choice to make.
      setAssign({
        hubId: created.id,
        role: 'minor',
        networkZoneId: zones.length === 1 ? zones[0].id : '',
        parentHubId: '',
        coverageRadiusKm: '25',
      });
    }
  };

  const submitAssignment = async (event) => {
    event.preventDefault();
    const payload = { role: assign.role };
    if (assign.role === 'satellite') {
      payload.parentHubId = assign.parentHubId;
    } else {
      payload.networkZoneId = assign.networkZoneId;
    }
    if (assign.role !== 'major' && assign.coverageRadiusKm) {
      payload.coverageRadiusKm = Number(assign.coverageRadiusKm);
    }
    const ok = await run(
      () => assignHubNetwork(assign.hubId, payload),
      `${selectedHub?.name ?? 'Hub'} saved as ${ROLE_LABELS[assign.role].toLowerCase()} hub.`,
    );
    if (ok && selectedHub) selectHub(selectedHub.id);
  };

  // Live preview: the coordinates being picked (or the hub being placed), with
  // the role and coverage currently chosen. The extent hint is information, not
  // validation — containment by polygon is slice N7.
  const pickedPoint = useMemo(() => {
    const lat = Number(hubForm.lat);
    const lng = Number(hubForm.lng);
    if (!hubForm.lat || !hubForm.lng || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    return [lng, lat];
  }, [hubForm.lat, hubForm.lng]);

  const placementZone =
    (overview.zones ?? []).find((zone) => zone.id === assign.networkZoneId) ?? null;
  const previewPoint =
    pickedPoint ?? mapHubs.find((hub) => hub.id === assign.hubId)?.point ?? null;
  const draftCoverageKm = Number(assign.coverageRadiusKm);
  const networkDraft = previewPoint
    ? {
        point: previewPoint,
        role: assign.role,
        coverageRadiusKm:
          assign.role === 'major' || !Number.isFinite(draftCoverageKm) ? null : draftCoverageKm,
        label: hubForm.name || selectedHub?.name || 'New hub',
      }
    : null;

  const majorPoint = placementZone?.major?.location?.coordinates ?? null;
  const distanceFromMajor =
    Array.isArray(majorPoint) && previewPoint ? distanceKm(previewPoint, majorPoint) : null;
  const outsideExtent =
    distanceFromMajor != null &&
    Number.isFinite(placementZone?.maxDeliveryRadiusKm) &&
    distanceFromMajor > placementZone.maxDeliveryRadiusKm;

  const placementReady =
    Boolean(assign.hubId) &&
    (assign.role === 'satellite' ? Boolean(assign.parentHubId) : Boolean(assign.networkZoneId));

  const handleMapPick = (latlng) => {
    // A boundary needs many clicks, so the draw mode stays on until it is saved.
    if (boundaryZoneId) {
      setBoundaryPoints((previous) => [...previous, [latlng.lng, latlng.lat]]);
      return;
    }
    setHubForm((previous) => ({
      ...previous,
      lat: latlng.lat.toFixed(5),
      lng: latlng.lng.toFixed(5),
    }));
    setPicking(false);
  };

  const startBoundary = (zone) => {
    setPicking(false);
    setBoundaryZoneId(zone.id);
    setBoundaryPoints([]);
    setError(null);
    setNotice(null);
  };

  const cancelBoundary = () => {
    setBoundaryZoneId('');
    setBoundaryPoints([]);
  };

  const saveBoundary = async () => {
    if (!boundaryZone || boundaryPoints.length < 3) return;
    // The ring closes itself: the first corner is repeated as the last position.
    const ring = [...boundaryPoints, boundaryPoints[0]];
    const ok = await run(
      () =>
        updateNetworkZone(boundaryZone.id, {
          boundary: { type: 'Polygon', coordinates: [ring] },
        }),
      `Boundary saved for ${boundaryZone.name}.`,
    );
    if (ok) cancelBoundary();
  };

  const clearBoundary = async (zone) => {
    await run(
      () => updateNetworkZone(zone.id, { boundary: null }),
      `${zone.name} boundary cleared. The nearest major decides its destinations again.`,
    );
    if (boundaryZoneId === zone.id) cancelBoundary();
  };

  return (
    <section className="fulfillment" aria-label="Network">
      <header className="fulfillment__head">
        <div>
          <h2 className="fulfillment__title">Zones &amp; hubs</h2>
          <p className="fulfillment__hint">
            A zone is a geographic region with exactly one major hub. Minors cover its extent
            and only exchange stock with that major; majors exchange directly with other
            zones&apos; majors. A region too small for a zone gets a satellite that reports to
            one major.
          </p>
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={refresh}>
          Refresh
        </button>
      </header>

      {error ? (
        <p className="feedback feedback--error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="feedback feedback--notice" role="status">
          {notice}
        </p>
      ) : null}

      <div className="fulfillment__orders network__layout">
        <div className="fulfillment__panel">
          <h3 className="fulfillment__subhead">Create a zone</h3>
          {canWrite ? (
            <form className="fulfillment__form" onSubmit={submitZone}>
              <label className="field">
                <span>Zone name</span>
                <input
                  value={zoneForm.name}
                  onChange={(event) =>
                    setZoneForm((previous) => ({ ...previous, name: event.target.value }))
                  }
                  placeholder="e.g. West"
                  required
                />
              </label>
              <label className="field">
                <span>Delivery extent (km)</span>
                <input
                  value={zoneForm.maxDeliveryRadiusKm}
                  inputMode="numeric"
                  onChange={(event) =>
                    setZoneForm((previous) => ({
                      ...previous,
                      maxDeliveryRadiusKm: event.target.value,
                    }))
                  }
                />
              </label>
              <button type="submit" className="btn btn--sm" disabled={busy}>
                Create zone
              </button>
            </form>
          ) : (
            <p className="detail__empty">Your role can read the network but not change it.</p>
          )}

          <h3 className="fulfillment__subhead">Add a hub</h3>
          {canWrite ? (
            <form className="fulfillment__form" onSubmit={submitHub}>
              <label className="field">
                <span>Hub name</span>
                <input
                  value={hubForm.name}
                  onChange={(event) =>
                    setHubForm((previous) => ({ ...previous, name: event.target.value }))
                  }
                  placeholder="e.g. Pune Minor"
                  required
                />
              </label>
              <div className="fulfillment__line">
                <label className="field">
                  <span>Latitude</span>
                  <input
                    value={hubForm.lat}
                    inputMode="decimal"
                    onChange={(event) =>
                      setHubForm((previous) => ({ ...previous, lat: event.target.value }))
                    }
                    required
                  />
                </label>
                <label className="field">
                  <span>Longitude</span>
                  <input
                    value={hubForm.lng}
                    inputMode="decimal"
                    onChange={(event) =>
                      setHubForm((previous) => ({ ...previous, lng: event.target.value }))
                    }
                    required
                  />
                </label>
              </div>
              <div className="fulfillment__line">
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  aria-pressed={picking}
                  onClick={() =>
                    setPicking((previous) => {
                      if (!previous) cancelBoundary();
                      return !previous;
                    })
                  }
                >
                  {picking ? 'Picking… click the map' : 'Pick on map'}
                </button>
                {pickedPoint ? (
                  <span className="fulfillment__muted">
                    {pickedPoint[1].toFixed(4)}, {pickedPoint[0].toFixed(4)}
                  </span>
                ) : null}
              </div>
              <button type="submit" className="btn btn--sm" disabled={busy}>
                Add hub
              </button>
            </form>
          ) : null}
        </div>

        <div className="fulfillment__map">
          <MapView
            shipments={[]}
            fitShipments={[]}
            hubs={mapHubs}
            hubsAvailable
            selectedId={null}
            onSelect={() => {}}
            draft={{ active: false }}
            pickMode={picking || Boolean(boundaryZoneId)}
            pickLabel={
              boundaryZoneId ? `boundary corner for ${boundaryZone?.name ?? 'the zone'}` : 'new hub position'
            }
            onMapPick={handleMapPick}
            onViewportChange={() => {}}
            networkZones={mapZones}
            networkDraft={networkDraft}
            boundaryDraft={boundaryPoints}
          />
        </div>

        <div className="fulfillment__panel">
          <h3 className="fulfillment__subhead">Place a hub in the hierarchy</h3>
          {canWrite ? (
            <form className="fulfillment__form" onSubmit={submitAssignment}>
              <label className="field">
                <span>Hub</span>
                <select
                  value={assign.hubId}
                  onChange={(event) => selectHub(event.target.value)}
                  required
                >
                  <option value="">Select a hub…</option>
                  {allHubs.map((hub) => (
                    <option key={hub.id} value={hub.id}>
                      {hub.name}
                      {hub.networkRole ? ` · ${ROLE_LABELS[hub.networkRole]}` : ' · unassigned'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Role</span>
                <select
                  value={assign.role}
                  onChange={(event) =>
                    setAssign((previous) => ({ ...previous, role: event.target.value }))
                  }
                >
                  {Object.entries(ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              {assign.role === 'satellite' ? (
                <label className="field">
                  <span>Parent major hub</span>
                  <select
                    value={assign.parentHubId}
                    onChange={(event) =>
                      setAssign((previous) => ({ ...previous, parentHubId: event.target.value }))
                    }
                    required
                  >
                    <option value="">Select a major hub…</option>
                    {majors.map((hub) => (
                      <option key={hub.id} value={hub.id}>
                        {hub.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="field">
                  <span>Zone</span>
                  <select
                    value={assign.networkZoneId}
                    onChange={(event) => {
                      const zoneId = event.target.value;
                      const zone = (overview.zones ?? []).find(
                        (candidate) => candidate.id === zoneId,
                      );
                      setAssign((previous) => ({
                        ...previous,
                        networkZoneId: zoneId,
                        // Picking a zone that still needs its major promotes the
                        // placement to major: a minor there is refused by the API.
                        role: previous.role === 'minor' && zone && !zone.major ? 'major' : previous.role,
                      }));
                    }}
                    required
                  >
                    <option value="">Select a zone…</option>
                    {(overview.zones ?? []).map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name}
                        {zone.major ? '' : ' · needs a major'}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {assign.role !== 'major' ? (
                <label className="field">
                  <span>Coverage radius (km)</span>
                  <input
                    value={assign.coverageRadiusKm}
                    inputMode="numeric"
                    onChange={(event) =>
                      setAssign((previous) => ({
                        ...previous,
                        coverageRadiusKm: event.target.value,
                      }))
                    }
                  />
                </label>
              ) : null}

              <button type="submit" className="btn btn--sm" disabled={busy || !placementReady}>
                Save placement
              </button>

              {distanceFromMajor != null ? (
                <p className="fulfillment__muted">
                  {distanceFromMajor} km from {placementZone?.major?.name ?? 'the zone major'}
                  {Number.isFinite(placementZone?.maxDeliveryRadiusKm)
                    ? outsideExtent
                      ? ` — outside the ${placementZone.maxDeliveryRadiusKm} km zone extent`
                      : ` — inside the ${placementZone.maxDeliveryRadiusKm} km zone extent`
                    : ''}
                </p>
              ) : null}

              {selectedHub ? (
                <p className="fulfillment__muted">
                  {selectedHub.name}: {selectedHub.effectiveRole ?? 'unassigned'} ·{' '}
                  {selectedHub.networkZoneId
                    ? overview.zones.find((zone) => zone.id === selectedHub.networkZoneId)?.name
                    : selectedHub.parentHubId
                      ? `reports to ${
                          allHubs.find((hub) => hub.id === selectedHub.parentHubId)?.name ?? '—'
                        }`
                      : 'not in a zone'}
                </p>
              ) : null}
            </form>
          ) : null}
        </div>
      </div>

      <div className="fulfillment__panel fulfillment__panel--wide" aria-label="Zone hierarchy">
        <h3 className="fulfillment__subhead">Hierarchy</h3>
        {loading ? <p className="detail__empty">Loading the network…</p> : null}
        {!loading && (overview.zones ?? []).length === 0 ? (
          <p className="detail__empty">No zones yet. Create one, then promote its major hub.</p>
        ) : null}

        <div className="network__zones">
          {(overview.zones ?? []).map((zone) => {
            const estimate = hubEstimate(zone.estimatedAreaKm2, 25);
            return (
              <article className="network__zone" key={zone.id}>
                <header className="network__zone-head">
                  <div>
                    <h4 className="network__zone-name">{zone.name}</h4>
                    <p className="fulfillment__muted">
                      {zone.maxDeliveryRadiusKm
                        ? `Extent ${zone.maxDeliveryRadiusKm} km · ≈ ${Math.round(
                            zone.estimatedAreaKm2,
                          ).toLocaleString()} km²`
                        : 'Extent not set'}
                      {estimate
                        ? ` · about ${estimate} hubs at a 25 km coverage radius`
                        : ''}
                    </p>
                    <p className="fulfillment__muted">
                      {zone.hasBoundary
                        ? 'Destination zone set by its boundary.'
                        : 'No boundary yet — the nearest major decides the destination zone.'}
                    </p>
                  </div>
                  <span className={zone.major ? 'chip chip--allocated' : 'chip chip--placed'}>
                    {zone.major ? 'major set' : 'needs major'}
                  </span>
                </header>

                <div className="network__tier">
                  <span className="network__tier-label">Major</span>
                  {zone.major ? (
                    <span className="network__hub network__hub--major">{zone.major.name}</span>
                  ) : (
                    <span className="fulfillment__muted">
                      Promote one hub to major before adding minors.
                    </span>
                  )}
                </div>

                <div className="network__tier">
                  <span className="network__tier-label">Minors</span>
                  {zone.minors.length === 0 ? (
                    <span className="fulfillment__muted">None yet.</span>
                  ) : (
                    zone.minors.map((hub) => (
                      <span className="network__hub network__hub--minor" key={hub.id}>
                        {hub.name}
                        {hub.coverageRadiusKm ? ` · ${hub.coverageRadiusKm} km` : ''}
                      </span>
                    ))
                  )}
                </div>

                {canWrite ? (
                  <div className="fulfillment__line">
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => startBoundary(zone)}
                      disabled={busy}
                    >
                      {zone.hasBoundary ? 'Redraw boundary' : 'Set boundary'}
                    </button>
                    {zone.hasBoundary ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => clearBoundary(zone)}
                        disabled={busy}
                      >
                        Clear boundary
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {boundaryZoneId === zone.id ? (
                  <div className="network__boundary" role="group" aria-label="Zone boundary">
                    <p className="fulfillment__muted">
                      Click the map to add corners. {boundaryPoints.length} of at least 3 added.
                    </p>
                    <div className="fulfillment__line">
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={saveBoundary}
                        disabled={busy || boundaryPoints.length < 3}
                      >
                        Save boundary
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setBoundaryPoints((previous) => previous.slice(0, -1))}
                        disabled={busy || boundaryPoints.length === 0}
                      >
                        Undo corner
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={cancelBoundary}
                        disabled={busy}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="network__tier">
                  <span className="network__tier-label">Satellites</span>
                  {zone.satellites.length === 0 ? (
                    <span className="fulfillment__muted">None yet.</span>
                  ) : (
                    zone.satellites.map((hub) => (
                      <span className="network__hub network__hub--satellite" key={hub.id}>
                        {hub.name}
                        {hub.coverageRadiusKm ? ` · ${hub.coverageRadiusKm} km` : ''}
                      </span>
                    ))
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {(overview.unassigned ?? []).length > 0 ? (
          <>
            <h4 className="fulfillment__subhead">Unassigned hubs</h4>
            <ul className="fulfillment__allocations">
              {overview.unassigned.map((hub) => (
                <li key={hub.id} className="fulfillment__allocation">
                  <strong>{hub.name}</strong>
                  <span className="fulfillment__muted">
                    {' '}
                    · legacy {hub.tier} hub · not yet in a zone
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  );
}
