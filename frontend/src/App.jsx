import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  assignShipmentCarrier,
  changeShipmentStatus,
  checkReadiness,
  createCarrier,
  createShipment,
  errorMessage,
  getAnalyticsOverview,
  getAnalyticsThroughput,
  listCarriers,
  listHubs,
  listMapShipments,
  listShipmentAudit,
  listShipmentEvents,
  listShipments,
  loadSession,
  signIn,
  signOut,
  switchOrganization,
} from './api/client.js';
import { isRateLimited } from './api/rateLimit.js';
import { clampMode } from './session/allowedModes.js';
import { switchErrorMessage } from './session/organizationSwitch.js';
import { toStatusView } from './health/status.js';
import MapView from './map/MapView.jsx';
import ShipmentList from './map/ShipmentList.jsx';
import ShipmentDetail from './map/ShipmentDetail.jsx';
import ShipmentCreate from './map/ShipmentCreate.jsx';
import FilterBar from './map/FilterBar.jsx';
import SessionBar from './session/SessionBar.jsx';
import LoginScreen from './session/LoginScreen.jsx';
import {
  EMPTY_FILTERS,
  activeFilterCount,
  addViewport,
  buildShipmentQuery,
  matchesShipmentFilters,
} from './map/filterQuery.js';
import { buildMapList, reconcileSelection } from './map/selection.js';
import { nextSort, sortShipments } from './map/sort.js';
import { describeDataFetch } from './health/dataState.js';
import { buildShipmentPayload, coordinateLabel, pointFromLatLng } from './map/createDraft.js';
import AnalyticsPanel from './analytics/AnalyticsPanel.jsx';
import {
  ANALYTICS_REFRESH_MS,
  DEFAULT_ANALYTICS_DAYS,
  analyticsMode,
  browserTimeZone,
  buildAnalyticsQuery,
} from './analytics/analytics.js';

const POLL_INTERVAL_MS = 15000;
const SEARCH_DEBOUNCE_MS = 300;
const MUTATE_ROLES = new Set(['org_admin', 'ops_manager', 'dispatcher']);
const AUDIT_ROLES = new Set(['org_admin', 'ops_manager']);
const CARRIER_WRITE_ROLES = new Set(['org_admin', 'ops_manager']);
const EMPTY_DRAFT = { active: false, step: null, origin: null, destination: null };
const analyticsTimeZone = browserTimeZone();
// An operator creates live shipments unless they deliberately choose simulation.
const EMPTY_FORM = { reference: '', mode: 'live', expectedDeliveryAt: '' };

export default function App() {
  const [readiness, setReadiness] = useState(null);
  const [pending, setPending] = useState(true);
  const [session, setSession] = useState(undefined);
  const [sessionError, setSessionError] = useState(null);
  const [signingIn, setSigningIn] = useState(false);
  const [signInError, setSignInError] = useState(null);
  const [shipments, setShipments] = useState([]);
  const [shipmentsError, setShipmentsError] = useState(null);
  const [fetchedAt, setFetchedAt] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [carriers, setCarriers] = useState([]);
  const [carriersError, setCarriersError] = useState(null);
  const [carrierCreating, setCarrierCreating] = useState(false);
  const [carrierFormError, setCarrierFormError] = useState(null);
  const [events, setEvents] = useState([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsError, setEventsError] = useState(null);
  const [auditEntries, setAuditEntries] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState(null);
  const [mutating, setMutating] = useState(false);
  const [mutationError, setMutationError] = useState(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [searchDraft, setSearchDraft] = useState('');
  const [viewport, setViewport] = useState(null);
  const [mapShipments, setMapShipments] = useState([]);
  const [mapTruncated, setMapTruncated] = useState(false);
  const [mapError, setMapError] = useState(null);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [form, setForm] = useState(EMPTY_FORM);
  const [sort, setSort] = useState({ column: 'updated', direction: 'desc' });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [createNotice, setCreateNotice] = useState(null);
  const [analyticsDays, setAnalyticsDays] = useState(DEFAULT_ANALYTICS_DAYS);
  const [analyticsOverview, setAnalyticsOverview] = useState(null);
  const [analyticsThroughput, setAnalyticsThroughput] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsRefreshing, setAnalyticsRefreshing] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(null);
  const [hubs, setHubs] = useState([]);
  const [hubsAvailable, setHubsAvailable] = useState(true);
  const [hubsError, setHubsError] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(null);

  const refreshReadiness = useCallback(async () => {
    setPending(true);
    setReadiness(await checkReadiness());
    setPending(false);
  }, []);

  useEffect(() => {
    refreshReadiness();
    const interval = setInterval(refreshReadiness, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [refreshReadiness]);

  const refreshCarriers = useCallback(async () => {
    const response = await listCarriers();

    if (response.ok) {
      setCarriers(response.body?.carriers ?? []);
      setCarriersError(null);
      return;
    }

    setCarriers([]);
    setCarriersError(errorMessage(response));
  }, []);

  const refreshHubs = useCallback(async () => {
    const response = await listHubs();

    if (response.ok) {
      setHubs(response.body?.hubs ?? []);
      setHubsAvailable(true);
      setHubsError(null);
      return;
    }

    // Hubs are context. A failed hub request must never take the map down.
    setHubs([]);
    setHubsAvailable(false);
    setHubsError(
      isRateLimited(response)
        ? errorMessage(response)
        : 'Hubs are unavailable. Shipments, list and detail still work.',
    );
  }, []);

  useEffect(() => {
    let cancelled = false;

    loadSession().then(async (response) => {
      if (cancelled) return;

      if (response.ok) {
        setSession(response.body);
        setSessionError(null);
        await Promise.all([refreshCarriers(), refreshHubs()]);
        return;
      }

      setSession(null);
      setSessionError(response.status === 401 ? null : errorMessage(response));
    });

    return () => {
      cancelled = true;
    };
  }, [refreshCarriers, refreshHubs]);

  const query = useMemo(() => buildShipmentQuery(filters), [filters]);
  const mapQuery = useMemo(() => addViewport(query, viewport), [query, viewport]);

  // A session without `allowedModes` is treated as permitting both, so older
  // payloads keep working. When simulation is server-disabled the filter must
  // not keep requesting it.
  useEffect(() => {
    setFilters((previous) => {
      const mode = clampMode(previous.mode, session);
      return mode === previous.mode ? previous : { ...previous, mode };
    });
    setForm((previous) => {
      const mode = clampMode(previous.mode, session);
      return mode === previous.mode ? previous : { ...previous, mode };
    });
  }, [session]);

  const activeOrganization =
    session?.organizations?.find(
      (organization) => organization.id === session.activeOrganizationId,
    ) ?? null;
  const canReadAudit = Boolean(activeOrganization && AUDIT_ROLES.has(activeOrganization.role));

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((previous) =>
        previous.search === searchDraft ? previous : { ...previous, search: searchDraft },
      );
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchDraft]);

  useEffect(() => {
    if (!session) {
      setShipments([]);
      setShipmentsError(null);
      return undefined;
    }

    let cancelled = false;

    listShipments(query).then((response) => {
      if (cancelled) return;

      const rows = response.ok ? (response.body?.shipments ?? []) : [];
      setShipments(rows);
      setShipmentsError(response.ok ? null : errorMessage(response));
      if (response.ok) setFetchedAt(Date.now());
      setSelectedId((previous) => reconcileSelection(previous, rows));
    });

    return () => {
      cancelled = true;
    };
  }, [query, session]);

  useEffect(() => {
    if (!session || !viewport) {
      setMapShipments([]);
      setMapTruncated(false);
      setMapError(null);
      return undefined;
    }

    let cancelled = false;

    listMapShipments(mapQuery).then((response) => {
      if (cancelled) return;

      setMapShipments(response.ok ? (response.body?.shipments ?? []) : []);
      setMapTruncated(Boolean(response.ok && response.body?.truncated));
      setMapError(response.ok ? null : errorMessage(response));
    });

    return () => {
      cancelled = true;
    };
  }, [mapQuery, session, viewport]);

  const readEvents = useCallback(async (shipmentId) => {
    const response = await listShipmentEvents(shipmentId);

    return {
      events: response.ok ? (response.body?.events ?? []) : [],
      error: response.ok ? null : errorMessage(response),
    };
  }, []);

  const readAudit = useCallback(async (shipmentId) => {
    const response = await listShipmentAudit(shipmentId);

    return {
      entries: response.ok ? (response.body?.entries ?? []) : [],
      error: response.ok ? null : errorMessage(response),
    };
  }, []);

  useEffect(() => {
    if (!selectedId || !session) {
      setEvents([]);
      setEventsError(null);
      setEventsLoading(false);
      return undefined;
    }

    let cancelled = false;
    setEventsLoading(true);

    readEvents(selectedId).then((result) => {
      if (cancelled) return;

      setEvents(result.events);
      setEventsError(result.error);
      setEventsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedId, session, readEvents]);

  useEffect(() => {
    if (!selectedId || !session || !canReadAudit) {
      setAuditEntries([]);
      setAuditError(null);
      setAuditLoading(false);
      return undefined;
    }

    let cancelled = false;
    setAuditLoading(true);

    readAudit(selectedId).then((result) => {
      if (cancelled) return;

      setAuditEntries(result.entries);
      setAuditError(result.error);
      setAuditLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedId, session, canReadAudit, readAudit]);

  const analyticsQuery = useMemo(
    () =>
      buildAnalyticsQuery({
        days: analyticsDays,
        mode: analyticsMode(filters.mode),
        carrierId: filters.carrierId,
        timeZone: analyticsTimeZone,
      }),
    [analyticsDays, filters.mode, filters.carrierId],
  );

  const readAnalytics = useCallback(async () => {
    const [overviewResponse, throughputResponse] = await Promise.all([
      getAnalyticsOverview(analyticsQuery),
      getAnalyticsThroughput(analyticsQuery),
    ]);
    const failed = [overviewResponse, throughputResponse].find((response) => !response.ok);

    return {
      overview: overviewResponse.ok ? (overviewResponse.body?.overview ?? null) : null,
      throughput: throughputResponse.ok ? (throughputResponse.body?.throughput ?? null) : null,
      error: failed ? errorMessage(failed) : null,
    };
  }, [analyticsQuery]);

  useEffect(() => {
    if (!session) {
      setAnalyticsOverview(null);
      setAnalyticsThroughput(null);
      setAnalyticsError(null);
      setAnalyticsLoading(false);
      return undefined;
    }

    let cancelled = false;
    setAnalyticsLoading(true);

    readAnalytics().then((result) => {
      if (cancelled) return;

      setAnalyticsOverview(result.overview);
      setAnalyticsThroughput(result.throughput);
      setAnalyticsError(result.error);
      setAnalyticsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [session, readAnalytics]);

  const refreshAnalytics = useCallback(async () => {
    if (!session) return;
    setAnalyticsRefreshing(true);

    const result = await readAnalytics();
    setAnalyticsOverview(result.overview);
    setAnalyticsThroughput(result.throughput);
    setAnalyticsError(result.error);
    setAnalyticsRefreshing(false);
  }, [session, readAnalytics]);

  // Charts carry a generated time; refetch periodically so it does not age
  // silently past the stale threshold.
  useEffect(() => {
    if (!session) return undefined;

    const timer = setInterval(refreshAnalytics, ANALYTICS_REFRESH_MS);
    return () => clearInterval(timer);
  }, [session, refreshAnalytics]);

  const handleSignIn = async (email, password) => {
    setSigningIn(true);
    setSignInError(null);

    const response = await signIn(email, password);
    setSigningIn(false);

    if (!response.ok) {
      setSignInError(errorMessage(response));
      return;
    }

    setSession(response.body);
    setSessionError(null);
    setFilters(EMPTY_FILTERS);
    setSearchDraft('');
    setViewport(null);
    setSelectedId(null);
    setFetchedAt(null);
    setDraft(EMPTY_DRAFT);
    setForm(EMPTY_FORM);
    setCreateError(null);
    setCreateNotice(null);
    await Promise.all([refreshCarriers(), refreshHubs()]);
  };

  const handleSignOut = async () => {
    setSessionError(null);
    const response = await signOut();

    if (!response.ok && response.status !== 401) {
      setSessionError(errorMessage(response));
      return;
    }

    setSession(null);
    setSessionError(null);
    setShipments([]);
    setShipmentsError(null);
    setFetchedAt(null);
    setCarriers([]);
    setCarriersError(null);
    setCarrierFormError(null);
    setCarrierCreating(false);
    setEvents([]);
    setEventsError(null);
    setEventsLoading(false);
    setAuditEntries([]);
    setAuditError(null);
    setAuditLoading(false);
    setMutationError(null);
    setMutating(false);
    setFilters(EMPTY_FILTERS);
    setSearchDraft('');
    setViewport(null);
    setMapShipments([]);
    setMapError(null);
    setSelectedId(null);
    setAnalyticsOverview(null);
    setAnalyticsThroughput(null);
    setAnalyticsError(null);
    setAnalyticsLoading(false);
    setAnalyticsRefreshing(false);
    setAnalyticsDays(DEFAULT_ANALYTICS_DAYS);
    setDraft(EMPTY_DRAFT);
    setForm(EMPTY_FORM);
    setCreateError(null);
    setCreateNotice(null);
    setSwitchError(null);
    setSwitching(false);
    setHubs([]);
    setHubsAvailable(true);
    setHubsError(null);
  };

  const handleSwitchOrganization = async (organizationId) => {
    if (!organizationId || organizationId === session?.activeOrganizationId) return;

    setSwitching(true);
    setSwitchError(null);

    const response = await switchOrganization(organizationId);
    setSwitching(false);

    if (!response.ok) {
      // 403 means "not a member", which is a refused switch, not a dead session.
      // The operator stays signed in and keeps their current organization.
      setSwitchError(
        switchErrorMessage(response, errorMessage(response)) ||
          'The organization could not be switched.',
      );
      return;
    }

    setSession(response.body);
    setSessionError(null);
    setFilters(EMPTY_FILTERS);
    setSearchDraft('');
    setViewport(null);
    setMapShipments([]);
    setMapError(null);
    setMapTruncated(false);
    setSelectedId(null);
    setEvents([]);
    setEventsError(null);
    setAuditEntries([]);
    setAuditError(null);
    setMutationError(null);
    setDraft(EMPTY_DRAFT);
    setForm(EMPTY_FORM);
    setCreateError(null);
    setCreateNotice(null);
    setAnalyticsDays(DEFAULT_ANALYTICS_DAYS);
    setAnalyticsOverview(null);
    setAnalyticsThroughput(null);
    setAnalyticsError(null);
    await Promise.all([refreshCarriers(), refreshHubs(), refreshAnalytics()]);
  };

  const handleSelect = useCallback((identity) => {
    setSelectedId(identity);
    setMutationError(null);
  }, []);

  const handleViewportChange = useCallback((bbox) => {
    setViewport(bbox);
  }, []);

  const handleFilterChange = (patch) => {
    setFilters((previous) => ({ ...previous, ...patch }));
  };

  const handleSort = useCallback((column) => {
    setSort((previous) => nextSort(previous, column));
  }, []);

  const handleClearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSearchDraft('');
  };

  const startCreate = () => {
    setDraft({ active: true, step: 'origin', origin: null, destination: null });
    setForm(EMPTY_FORM);
    setCreateError(null);
    setCreateNotice(null);
  };

  const cancelCreate = () => {
    setDraft(EMPTY_DRAFT);
    setCreateError(null);
  };

  const handleMapPick = useCallback((latlng) => {
    let point;
    try {
      point = pointFromLatLng(latlng);
    } catch (error) {
      setCreateError(error.message);
      return;
    }

    setDraft((previous) => {
      if (!previous.active) return previous;

      const place = { point, label: `Map point ${coordinateLabel(point)}` };

      if (previous.step === 'origin') {
        return { ...previous, origin: place, step: 'destination' };
      }
      if (previous.step === 'destination') {
        return { ...previous, destination: place, step: 'details' };
      }
      return previous;
    });
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setCreateError(null);
    setCreateNotice(null);

    let payload;
    try {
      payload = buildShipmentPayload({
        reference: form.reference,
        mode: form.mode,
        origin: draft.origin,
        destination: draft.destination,
        expectedDeliveryAt: form.expectedDeliveryAt,
      });
    } catch (error) {
      setCreateError(error.message);
      return;
    }

    setCreating(true);
    const response = await createShipment(payload);
    setCreating(false);

    if (!response.ok) {
      setCreateError(errorMessage(response));
      return;
    }

    const created = response.body;
    setFilters(EMPTY_FILTERS);
    setSearchDraft('');
    // The list is reset to the default filters, so the new row may not belong in
    // it: a simulation shipment must not leak into the live operational view
    // (AGENT_RULES.md §5, FR-SIM-07). Show it only when it matches; otherwise
    // the next fetch is authoritative.
    const visible = matchesShipmentFilters(EMPTY_FILTERS, created);

    if (visible) {
      setShipments((previous) => [created, ...previous.filter((row) => row.id !== created.id)]);
      setSelectedId(created.id);
      setCreateNotice(null);
    } else {
      setSelectedId(null);
      setCreateNotice(
        `Created ${created.reference} as ${created.mode}. It is not shown because the current filters exclude ${created.mode} shipments.`,
      );
    }

    setDraft(EMPTY_DRAFT);
    setForm(EMPTY_FORM);
    await refreshAnalytics();
  };

  const applyMutation = async (mutate) => {
    if (!selectedId) return;

    setMutating(true);
    setMutationError(null);

    const response = await mutate(selectedId);

    if (!response.ok) {
      setMutating(false);
      setMutationError(errorMessage(response));
      return;
    }

    const updated = response.body;
    setShipments((previous) =>
      previous.map((entry) => (entry.id === updated.id ? updated : entry)),
    );

    const [history, auditHistory] = await Promise.all([
      readEvents(updated.id),
      canReadAudit ? readAudit(updated.id) : { entries: [], error: null },
    ]);

    setEvents(history.events);
    setEventsError(history.error);
    setAuditEntries(auditHistory.entries);
    setAuditError(auditHistory.error);
    setMutating(false);
    await refreshAnalytics();
  };

  const handleStatusChange = (status, note) =>
    applyMutation((shipmentId) => changeShipmentStatus(shipmentId, status, note));

  const handleAssignCarrier = (carrierId, note) =>
    applyMutation((shipmentId) => assignShipmentCarrier(shipmentId, carrierId, note));

  const handleCreateCarrier = async (name) => {
    setCarrierCreating(true);
    setCarrierFormError(null);

    const response = await createCarrier(name);
    setCarrierCreating(false);

    if (!response.ok) {
      setCarrierFormError(errorMessage(response));
      return false;
    }

    setCarriers((previous) =>
      [...previous.filter((carrier) => carrier.id !== response.body.id), response.body].sort(
        (left, right) => left.name.localeCompare(right.name),
      ),
    );
    return true;
  };

  const updateForm = (patch) => setForm((previous) => ({ ...previous, ...patch }));

  if (session === undefined) {
    return <main className="boot">Checking your session…</main>;
  }

  if (session === null) {
    return (
      <LoginScreen
        readiness={readiness}
        signingIn={signingIn}
        error={signInError ?? sessionError}
        onSignIn={handleSignIn}
      />
    );
  }

  const canMutate = Boolean(activeOrganization && MUTATE_ROLES.has(activeOrganization.role));
  const canWriteCarriers = Boolean(
    activeOrganization && CARRIER_WRITE_ROLES.has(activeOrganization.role),
  );
  const selected = shipments.find((shipment) => shipment.id === selectedId) ?? null;
  const view = toStatusView(readiness);
  const filterCount = activeFilterCount(filters);
  const emptyNote =
    filterCount > 0
      ? 'No shipments match these filters.'
      : 'No shipments in this organization yet. Create the first one from the map.';
  const pickMode = draft.active && (draft.step === 'origin' || draft.step === 'destination');
  const fetchedLabel = describeDataFetch(fetchedAt);
  const sortedShipments = sortShipments(shipments, sort);

  const mapList = buildMapList(mapShipments, selected);

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <h1 className="title">Supply Chain Control Tower</h1>
          <p className="subtitle">Map-first shipment workspace</p>
        </div>
        <div className="topbar__status">
          <span className={`badge badge--${view.tone}`}>{view.label}</span>
          <button type="button" className="retry" onClick={refreshReadiness} disabled={pending}>
            {pending ? 'Checking…' : 'Check again'}
          </button>
        </div>
      </header>

      <SessionBar
        session={session}
        error={switchError ?? sessionError}
        switching={switching}
        onSignOut={handleSignOut}
        onSwitchOrganization={handleSwitchOrganization}
      />

      <FilterBar
        filters={filters}
        search={searchDraft}
        carriers={carriers}
        matchingCount={shipments.length}
        viewCount={mapShipments.length}
        session={session}
        onChange={handleFilterChange}
        onSearchChange={setSearchDraft}
        onClear={handleClearFilters}
      />

      {canMutate ? (
        <ShipmentCreate
          draft={draft}
          form={form}
          creating={creating}
          error={createError}
          notice={createNotice}
          session={session}
          onStart={startCreate}
          onCancel={cancelCreate}
          onFormChange={updateForm}
          onSubmit={handleSubmit}
        />
      ) : null}

      {mapError ? (
        <p className="feedback feedback--warning" role="status">
          {mapError}
        </p>
      ) : null}

      {!mapError && hubsError ? (
        <p className="feedback feedback--warning" role="status">
          {hubsError}
        </p>
      ) : null}

      {!mapError && mapTruncated ? (
        <p className="feedback feedback--notice" role="status">
          Showing the first 200 shipments in view. Zoom in to narrow the viewport.
        </p>
      ) : null}

      <div className="workspace">
        <ShipmentList
          shipments={sortedShipments}
          selectedId={selectedId}
          onSelect={handleSelect}
          emptyNote={shipmentsError ?? emptyNote}
          sort={sort}
          onSort={handleSort}
        />
        <div className="workspace__map">
          <MapView
            shipments={mapList}
            fitShipments={shipments}
            hubs={hubs}
            hubsAvailable={hubsAvailable}
            selectedId={selectedId}
            onSelect={handleSelect}
            draft={draft}
            pickMode={pickMode}
            onMapPick={handleMapPick}
            onViewportChange={handleViewportChange}
          />
        </div>
        <ShipmentDetail
          shipment={selected}
          events={events}
          eventsLoading={eventsLoading}
          eventsError={eventsError}
          audit={{ entries: auditEntries, loading: auditLoading, error: auditError }}
          canReadAudit={canReadAudit}
          carriers={carriers}
          carriersError={carriersError}
          carrierAdmin={
            canWriteCarriers
              ? {
                  creating: carrierCreating,
                  error: carrierFormError,
                  onCreate: handleCreateCarrier,
                }
              : null
          }
          canUpdate={canMutate}
          busy={mutating}
          error={mutationError}
          onStatusChange={handleStatusChange}
          onAssignCarrier={handleAssignCarrier}
        />
      </div>

      <AnalyticsPanel
        overview={analyticsOverview}
        throughput={analyticsThroughput}
        loading={analyticsLoading}
        refreshing={analyticsRefreshing}
        error={analyticsError}
        days={analyticsDays}
        mode={analyticsMode(filters.mode)}
        timeZone={analyticsTimeZone}
        onRangeChange={setAnalyticsDays}
        onRefresh={refreshAnalytics}
      />

      <footer className="footer">
        <span>{view.detail}</span>
        <span className="footer__meta">{fetchedLabel}</span>
        <span className="footer__meta">
          {activeOrganization ? `${activeOrganization.name} · ${activeOrganization.role} · ` : ''}
          Database check: {readiness?.checks?.mongodb?.status === 'ok' ? 'ok' : 'unavailable'}
        </span>
      </footer>
    </div>
  );
}
