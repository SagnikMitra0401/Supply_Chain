import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  acknowledgeShipmentException,
  addShipmentNote,
  assignShipmentCarrier,
  changeShipmentStatus,
  checkReadiness,
  createCarrier,
  createShipment,
  errorMessage,
  getAnalyticsOverview,
  getAnalyticsNetwork,
  getAnalyticsThroughput,
  getShipment,
  listCarriers,
  listHubs,
  listStorageAreas,
  createStorageArea,
  updateStorageArea,
  addHubToStorageArea,
  removeHubFromStorageArea,
  listMapShipments,
  listShipmentAudit,
  listShipmentEvents,
  listShipments,
  loadSession,
  receiveTransfer,
  resolveShipmentException,
  signIn,
  signOut,
  switchOrganization,
} from './api/client.js';
import { isRateLimited } from './api/rateLimit.js';
import { clampMode } from './session/allowedModes.js';
import { switchErrorMessage } from './session/organizationSwitch.js';
import MapView from './map/MapView.jsx';
import ShipmentList from './map/ShipmentList.jsx';
import ShipmentDetail from './map/ShipmentDetail.jsx';
import ShipmentCreate from './map/ShipmentCreate.jsx';
import FilterBar from './map/FilterBar.jsx';
import Header from './shell/Header.jsx';
import LoginScreen from './session/LoginScreen.jsx';
import OrdersView from './fulfillment/OrdersView.jsx';
import NetworkWorkspace from './network/NetworkWorkspace.jsx';
import PortalApp from './portal/PortalApp.jsx';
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
import { createRealtimeClient } from './realtime/socket.js';
import { mergeTimeline, patchShipment } from './realtime/merge.js';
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
function realtimeEnabled() {
  return typeof import.meta.env !== 'undefined' && import.meta.env.VITE_REALTIME === '1';
}
const MUTATE_ROLES = new Set(['org_admin', 'ops_manager', 'dispatcher']);
const AUDIT_ROLES = new Set(['org_admin', 'ops_manager']);
const CARRIER_WRITE_ROLES = new Set(['org_admin', 'ops_manager']);
const STORAGE_AREA_MANAGE_ROLES = new Set(['org_admin', 'ops_manager']);
const EXCEPTION_ACKNOWLEDGE_ROLES = new Set(['org_admin', 'ops_manager', 'dispatcher']);
const EXCEPTION_RESOLVE_ROLES = new Set(['org_admin', 'ops_manager']);
const EMPTY_DRAFT = { active: false, step: null, origin: null, destination: null };
const analyticsTimeZone = browserTimeZone();
// An operator creates live shipments unless they deliberately choose simulation.
const EMPTY_FORM = { reference: '', mode: 'live', expectedDeliveryAt: '', carrierId: '' };

function dedupeEvents(events) {
  const seen = new Set();
  return events.filter((event) => {
    const key = event.id ?? `${event.sequence}-${event.occurredAt}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// ADR 0023: a customer membership renders the portal, never the tower. The
// tower reads would be refused, so they must not be sent either.
function isCustomerSession(session) {
  const active = session?.organizations?.find(
    (organization) => organization.id === session.activeOrganizationId,
  );
  return active?.role === 'customer';
}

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
  const [exceptionError, setExceptionError] = useState(null);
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
  const [actionNotice, setActionNotice] = useState(null);
  const [analyticsDays, setAnalyticsDays] = useState(DEFAULT_ANALYTICS_DAYS);
  const [analyticsOverview, setAnalyticsOverview] = useState(null);
  const [analyticsThroughput, setAnalyticsThroughput] = useState(null);
  const [analyticsNetwork, setAnalyticsNetwork] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsRefreshing, setAnalyticsRefreshing] = useState(false);
  const [analyticsError, setAnalyticsError] = useState(null);
  const [hubs, setHubs] = useState([]);
  const [hubsAvailable, setHubsAvailable] = useState(true);
  const [hubsError, setHubsError] = useState(null);
  const [storageAreas, setStorageAreas] = useState([]);
  const [storageAreasLoading, setStorageAreasLoading] = useState(false);
  const [storageAreasError, setStorageAreasError] = useState(null);
  const [storageAreaActionError, setStorageAreaActionError] = useState(null);
  const [storageAreaNotice, setStorageAreaNotice] = useState(null);
  const [storageAreaBusy, setStorageAreaBusy] = useState(false);
  // N6: a database that still holds the old zone collections reports it, so the
  // panel can say why it is empty instead of looking like lost data.
  const [storageAreaMigration, setStorageAreaMigration] = useState(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(null);
  const [pollTick, setPollTick] = useState(0);
  const [pushState, setPushState] = useState('poll');
  const [mobileView, setMobileView] = useState('map');
  const [activeView, setActiveView] = useState('shipments');
  const selectedIdRef = useRef(null);

  const activeOrganization =
    session?.organizations?.find(
      (organization) => organization.id === session.activeOrganizationId,
    ) ?? null;
  const canReadAudit = Boolean(activeOrganization && AUDIT_ROLES.has(activeOrganization.role));
  const canAcknowledgeException = Boolean(
    activeOrganization && EXCEPTION_ACKNOWLEDGE_ROLES.has(activeOrganization.role),
  );
  const canResolveException = Boolean(
    activeOrganization && EXCEPTION_RESOLVE_ROLES.has(activeOrganization.role),
  );
  const selected = shipments.find((shipment) => shipment.id === selectedId) ?? null;
  const selectedStamp = selected?.updatedAt ?? null;

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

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

  // The poll stays the authoritative fallback whether or not a socket is
  // connected, so the workspace never depends on push delivery for freshness.
  useEffect(() => {
    if (!session) return undefined;

    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setPollTick((previous) => previous + 1);
    }, POLL_INTERVAL_MS);

    return () => clearInterval(timer);
  }, [session]);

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

  const refreshStorageAreas = useCallback(async () => {
    setStorageAreasLoading(true);
    const response = await listStorageAreas();
    setStorageAreasLoading(false);

    if (response.ok) {
      setStorageAreas(response.body?.storageAreas ?? []);
      setStorageAreaMigration(
        response.body?.migrationRequired
          ? { required: true, hint: response.body?.migrationHint ?? null }
          : null,
      );
      setStorageAreasError(null);
      return;
    }

    setStorageAreas([]);
    setStorageAreasError(errorMessage(response));
  }, []);

  const runStorageAreaAction = async (action, successMessage) => {
    setStorageAreaBusy(true);
    setStorageAreaActionError(null);
    setStorageAreaNotice(null);

    const response = await action();
    setStorageAreaBusy(false);

    if (!response.ok) {
      setStorageAreaActionError(errorMessage(response));
      return false;
    }

    await refreshStorageAreas();
    if (successMessage) setStorageAreaNotice(successMessage);
    return true;
  };

  const handleCreateStorageArea = (input) =>
    runStorageAreaAction(() => createStorageArea(input), `Added ${input.name.trim()}.`);

  const handleUpdateStorageArea = (storageAreaId, patch) =>
    runStorageAreaAction(() => updateStorageArea(storageAreaId, patch), 'Storage area updated.');

  const handleAddHubToStorageArea = (storageAreaId, hubId) =>
    runStorageAreaAction(() => addHubToStorageArea(storageAreaId, hubId), 'Hub added to the storage area.');

  const handleRemoveHubFromStorageArea = (storageAreaId, hubId) =>
    runStorageAreaAction(() => removeHubFromStorageArea(storageAreaId, hubId), 'Hub removed from the storage area.');

  useEffect(() => {
    let cancelled = false;

    loadSession().then(async (response) => {
      if (cancelled) return;

      if (response.ok) {
        setSession(response.body);
        setSessionError(null);
        if (!isCustomerSession(response.body)) {
          await Promise.all([refreshCarriers(), refreshHubs(), refreshStorageAreas()]);
        }
        return;
      }

      setSession(null);
      setSessionError(response.status === 401 ? null : errorMessage(response));
    });

    return () => {
      cancelled = true;
    };
  }, [refreshCarriers, refreshHubs, refreshStorageAreas]);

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

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((previous) =>
        previous.search === searchDraft ? previous : { ...previous, search: searchDraft },
      );
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchDraft]);

  useEffect(() => {
    if (!session || isCustomerSession(session)) {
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
  }, [query, session, pollTick]);

  useEffect(() => {
    if (!session || !viewport || isCustomerSession(session)) {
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
  }, [mapQuery, session, viewport, pollTick]);

  const readEvents = useCallback(async (shipmentId) => {
    const response = await listShipmentEvents(shipmentId);

    return {
      events: response.ok ? dedupeEvents(response.body?.events ?? []) : [],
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

  // Realtime is opt-in until the gateway is verified. The poll above always
  // stays on, so a dropped socket only changes the header label, not freshness.
  useEffect(() => {
    if (!session || !realtimeEnabled()) {
      setPushState('poll');
      return undefined;
    }

    const client = createRealtimeClient({
      onEvent: (event, meta) => {
        const shipmentId = event?.shipmentId ?? meta?.shipmentId ?? null;
        if (!shipmentId) {
          // The frozen organization-room payload does not carry a shipment id,
          // so the client cannot route it safely. Refetch instead of guessing.
          setPollTick((previous) => previous + 1);
          const selectedNow = selectedIdRef.current;
          if (!selectedNow) return;
          readEvents(selectedNow).then((result) => {
            if (selectedIdRef.current !== selectedNow) return;
            setEvents(result.events);
            setEventsError(result.error);
          });
          return;
        }

        setShipments((previous) => {
          const index = previous.findIndex((row) => row.id === shipmentId);
          if (index === -1) return previous;
          const patched = patchShipment(previous[index], event);
          if (patched === previous[index]) return previous;
          const next = [...previous];
          next[index] = patched;
          return next;
        });
        setMapShipments((previous) => {
          const index = previous.findIndex((row) => row.id === shipmentId);
          if (index === -1) return previous;
          const patched = patchShipment(previous[index], event);
          if (patched === previous[index]) return previous;
          const next = [...previous];
          next[index] = patched;
          return next;
        });

        if (shipmentId === selectedIdRef.current) {
          setEvents((previous) => mergeTimeline(previous, event));
        }
      },
      onResync: () => {
        setPollTick((previous) => previous + 1);
        const shipmentId = selectedIdRef.current;
        if (!shipmentId) return;
        readEvents(shipmentId).then((result) => {
          if (selectedIdRef.current !== shipmentId) return;
          setEvents(result.events);
          setEventsError(result.error);
        });
      },
      onStateChange: setPushState,
    });

    client.connect();
    return () => client.close();
  }, [session, readEvents]);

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
  }, [selectedId, selectedStamp, session, readEvents]);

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
  }, [selectedId, selectedStamp, session, canReadAudit, readAudit]);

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
    const [overviewResponse, throughputResponse, networkResponse] = await Promise.all([
      getAnalyticsOverview(analyticsQuery),
      getAnalyticsThroughput(analyticsQuery),
      getAnalyticsNetwork(analyticsQuery),
    ]);
    const failed = [overviewResponse, throughputResponse, networkResponse].find(
      (response) => !response.ok,
    );

    return {
      overview: overviewResponse.ok ? (overviewResponse.body?.overview ?? null) : null,
      throughput: throughputResponse.ok ? (throughputResponse.body?.throughput ?? null) : null,
      network: networkResponse.ok ? (networkResponse.body?.network ?? null) : null,
      error: failed ? errorMessage(failed) : null,
    };
  }, [analyticsQuery]);

  useEffect(() => {
    if (!session || isCustomerSession(session)) {
      setAnalyticsOverview(null);
      setAnalyticsThroughput(null);
      setAnalyticsNetwork(null);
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
      setAnalyticsNetwork(result.network);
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
    setAnalyticsNetwork(result.network);
    setAnalyticsError(result.error);
    setAnalyticsRefreshing(false);
  }, [session, readAnalytics]);

  // Charts carry a generated time; refetch periodically so it does not age
  // silently past the stale threshold.
  useEffect(() => {
    if (!session || isCustomerSession(session)) return undefined;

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
    setActionNotice(null);
    setMobileView('map');
    if (!isCustomerSession(response.body)) {
      await Promise.all([refreshCarriers(), refreshHubs(), refreshStorageAreas()]);
    }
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
    setExceptionError(null);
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
    setActionNotice(null);
    setSwitchError(null);
    setSwitching(false);
    setHubs([]);
    setHubsAvailable(true);
    setHubsError(null);
    setMobileView('map');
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
    setSwitchError(null);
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
    setExceptionError(null);
    setDraft(EMPTY_DRAFT);
    setForm(EMPTY_FORM);
    setCreateError(null);
    setCreateNotice(null);
    setActionNotice(null);
    setAnalyticsDays(DEFAULT_ANALYTICS_DAYS);
    setAnalyticsOverview(null);
    setAnalyticsThroughput(null);
    setAnalyticsError(null);
    await Promise.all([refreshCarriers(), refreshHubs(), refreshStorageAreas(), refreshAnalytics()]);
  };

  const handleSelect = useCallback((identity) => {
    setSelectedId(identity);
    setMutationError(null);
    setExceptionError(null);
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

  const handleShowExceptions = () => {
    setFilters((previous) => ({
      ...previous,
      status: previous.status === 'exception' ? '' : 'exception',
    }));
  };

  const startCreate = () => {
    setDraft({ active: true, step: 'origin', origin: null, destination: null });
    setForm(EMPTY_FORM);
    setCreateError(null);
    setCreateNotice(null);
    setMobileView('detail');
  };

  const cancelCreate = () => {
    setDraft(EMPTY_DRAFT);
    setCreateError(null);
    // The rail is a tab below the three-pane breakpoint; cancelling should hand
    // the workspace back to the map rather than leave an empty details tab.
    setMobileView('map');
  };

  const handlePickStep = (step) => {
    setDraft((previous) => (previous.active ? { ...previous, step } : previous));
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
        carrierId: form.carrierId,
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
      setCreateNotice(`Created ${created.reference} as ${created.mode}.`);
    } else {
      setSelectedId(null);
      setCreateNotice(
        `Created ${created.reference} as ${created.mode}. It is not shown because the current filters exclude ${created.mode} shipments.`,
      );
    }

    setDraft(EMPTY_DRAFT);
    setForm(EMPTY_FORM);
    setMobileView('map');
    // The created row is already inserted above. Refetching the list now would
    // race the optimistic row and can clear the selection before the server's
    // list includes it; the next poll reconciles instead.
    await refreshAnalytics();
  };

  const applyMutation = async (mutate, successMessage, errorSetter = setMutationError) => {
    if (!selectedId) return false;

    setMutating(true);
    setMutationError(null);
    if (errorSetter !== setMutationError) errorSetter(null);

    const response = await mutate(selectedId);

    if (!response.ok) {
      setMutating(false);
      errorSetter(errorMessage(response));
      // A 409 EXCEPTION_NOT_OPEN means the server moved on (already
      // acknowledged or resolved, possibly by another operator). Refetch so the
      // panel re-renders from the authoritative state instead of guessing.
      if (response.status === 409 && response.body?.error?.code === 'EXCEPTION_NOT_OPEN') {
        const fresh = await getShipment(selectedId);
        if (fresh.ok) {
          setShipments((previous) =>
            previous.map((entry) => (entry.id === fresh.body.id ? fresh.body : entry)),
          );
        }
      }
      return false;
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
    if (successMessage) setActionNotice(successMessage);
    await refreshAnalytics();
    return true;
  };

  const handleStatusChange = (status, note) =>
    applyMutation(
      (shipmentId) => changeShipmentStatus(shipmentId, status, note),
      'Status updated.',
    );

  const handleAssignCarrier = (carrierId, note) =>
    applyMutation(
      (shipmentId) => assignShipmentCarrier(shipmentId, carrierId, note),
      'Carrier assignment updated.',
    );

  const handleAddNote = (note) =>
    applyMutation((shipmentId) => addShipmentNote(shipmentId, note), 'Operational note added.');

  const handleAcknowledgeException = (note) =>
    applyMutation(
      (shipmentId) => acknowledgeShipmentException(shipmentId, note),
      'Exception acknowledged.',
      setExceptionError,
    );

  const handleResolveException = (reason) =>
    applyMutation(
      (shipmentId) => resolveShipmentException(shipmentId, reason),
      'Exception resolved.',
      setExceptionError,
    );
  // ADR 0022 §5: the Shipments panel receives a hub-to-hub transfer itself, so
  // the operator does not have to switch views. The receipt books the stock in
  // and releases the next leg; the notice says which of the two happened.
  const handleReceive = async (shipmentId) => {
    if (!shipmentId) return false;

    setMutating(true);
    setMutationError(null);

    const response = await receiveTransfer(shipmentId);

    if (!response.ok) {
      setMutating(false);
      setMutationError(errorMessage(response));
      return false;
    }

    const updated = response.body.shipment;
    setShipments((previous) =>
      previous.map((entry) => (entry.id === updated.id ? updated : entry)),
    );

    const history = await readEvents(updated.id);
    setEvents(history.events);
    setEventsError(history.error);
    setMutating(false);

    const hub = hubs.find((entry) => entry.id === updated.toHubId)?.name ?? 'the destination hub';
    const remaining = Number(response.body.remainingParts ?? 0);
    const isStockTransfer = Boolean(response.body.stockTransferId);
    setActionNotice(
      response.body.hopComplete === false && remaining > 0
        ? `Received ${updated.reference} at ${hub}. ${remaining} part(s) of this hop are still in transit, so the next leg waits.`
        : isStockTransfer
          ? `Received ${updated.reference} at ${hub}. Every part has arrived and the stock is booked in.`
          : `Received ${updated.reference} at ${hub}. Every part has arrived and the next leg is released.`,
    );
    await refreshAnalytics();
    return true;
  };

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

  // ADR 0023: the portal is a second shell over the same order queue. A
  // customer membership never renders the tower, so no tower control is shown
  // to a role the server would refuse.
  if (activeOrganization?.role === 'customer') {
    return (
      <PortalApp
        session={session}
        activeOrganization={activeOrganization}
        readiness={readiness}
        onSignOut={handleSignOut}
        onSwitchOrganization={handleSwitchOrganization}
        switching={switching}
      />
    );
  }

  const canMutate = Boolean(activeOrganization && MUTATE_ROLES.has(activeOrganization.role));
  const canWriteCarriers = Boolean(
    activeOrganization && CARRIER_WRITE_ROLES.has(activeOrganization.role),
  );
  const canManageStorageAreas = Boolean(
    activeOrganization && STORAGE_AREA_MANAGE_ROLES.has(activeOrganization.role),
  );
  const filterCount = activeFilterCount(filters);
  const emptyNote =
    filterCount > 0
      ? 'No shipments match these filters. Clear them to widen the view.'
      : 'No shipments in this organization yet. Create the first one from the map.';
  const pickMode = draft.active && (draft.step === 'origin' || draft.step === 'destination');
  const fetchedLabel = describeDataFetch(fetchedAt, Date.now(), { pushState });
  const sortedShipments = sortShipments(shipments, sort);
  const mapList = buildMapList(mapShipments, selected);
  const exceptionCount = shipments.filter((shipment) => shipment.status === 'exception').length;

  return (
    <div className={filters.mode === 'simulation' ? 'app app--simulation' : 'app'}>
      <Header
        session={session}
        activeOrganization={activeOrganization}
        readiness={readiness}
        pending={pending}
        fetchedAt={fetchedAt}
        syncError={shipmentsError}
        exceptionCount={exceptionCount}
        mode={filters.mode}
        pushState={pushState}
        activeView={activeView}
        onSelectView={setActiveView}
        canCreate={canMutate}
        switching={switching}
        switchError={switchError ?? sessionError}
        onCreate={startCreate}
        onSignOut={handleSignOut}
        onSwitchOrganization={handleSwitchOrganization}
        onRefresh={refreshReadiness}
        onShowExceptions={handleShowExceptions}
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

      <div className="mobilebar" role="group" aria-label="Workspace view">
        {[
          { id: 'map', label: 'Map' },
          { id: 'list', label: 'Shipments' },
          { id: 'detail', label: draft.active ? 'New shipment' : 'Details' },
        ].map((option) => (
          <button
            key={option.id}
            type="button"
            className="mobilebar__tab"
            aria-pressed={mobileView === option.id}
            onClick={() => setMobileView(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {mapError || mapTruncated || (!mapError && hubsError) ? (
        <div className="banners">
          {mapError ? (
            <p className="banner banner--warning" role="status">
              {mapError}
            </p>
          ) : null}
          {!mapError && hubsError ? (
            <p className="banner banner--warning" role="status">
              {hubsError}
            </p>
          ) : null}
          {!mapError && mapTruncated ? (
            <p className="banner" role="status">
              Showing the first 200 shipments in view. Zoom in to narrow the viewport.
            </p>
          ) : null}
        </div>
      ) : null}

      {createNotice || actionNotice ? (
        <div className="toasts">
          {createNotice ? (
            <div className="toast toast--notice" role="status">
              <span>{createNotice}</span>
              <button
                type="button"
                className="toast__close"
                aria-label="Dismiss creation notice"
                onClick={() => setCreateNotice(null)}
              >
                ×
              </button>
            </div>
          ) : null}
          {actionNotice ? (
            <div className="toast toast--success" role="status">
              <span>{actionNotice}</span>
              <button
                type="button"
                className="toast__close"
                aria-label="Dismiss update notice"
                onClick={() => setActionNotice(null)}
              >
                ×
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <main className="workspace" data-view={mobileView}>
        {activeView === 'orders' ? (
          <OrdersView
            hubs={hubs}
            canWrite={canMutate}
            allowedModes={session?.allowedModes ?? ['live']}
          />
        ) : activeView === 'network' ? (
          <NetworkWorkspace
            canWrite={canMutate}
            hubs={hubs}
            storageAreas={storageAreas}
            canManageStorageAreas={canManageStorageAreas}
            storageAreaState={{
              loading: storageAreasLoading,
              error: storageAreasError,
              busy: storageAreaBusy,
              actionError: storageAreaActionError,
              notice: storageAreaNotice,
              migration: storageAreaMigration,
            }}
            onCreateStorageArea={handleCreateStorageArea}
            onUpdateStorageArea={handleUpdateStorageArea}
            onAddHubToStorageArea={handleAddHubToStorageArea}
            onRemoveHubFromStorageArea={handleRemoveHubFromStorageArea}
            onRefreshStorageAreas={refreshStorageAreas}
          />
        ) : (
          <>
            <ShipmentList
              shipments={sortedShipments}
              selectedId={selectedId}
              onSelect={handleSelect}
              emptyNote={shipmentsError ?? emptyNote}
              sort={sort}
              onSort={handleSort}
              carriers={carriers}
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
            <div className="rail">
              {canMutate && draft.active ? (
                <ShipmentCreate
                  draft={draft}
                  form={form}
                  creating={creating}
                  error={createError}
                  notice={createNotice}
                  session={session}
                  carriers={carriers}
                  onCancel={cancelCreate}
                  onFormChange={updateForm}
                  onPickStep={handlePickStep}
                  onSubmit={handleSubmit}
                />
              ) : (
                <ShipmentDetail
                  shipment={selected}
                  events={events}
                  eventsLoading={eventsLoading}
                  eventsError={eventsError}
                  audit={{ entries: auditEntries, loading: auditLoading, error: auditError }}
                  canReadAudit={canReadAudit}
                  carriers={carriers}
                  hubs={hubs}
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
                  canAcknowledgeException={canAcknowledgeException}
                  canResolveException={canResolveException}
                  busy={mutating}
                  error={mutationError}
                  exceptionError={exceptionError}
                  onStatusChange={handleStatusChange}
                  onAssignCarrier={handleAssignCarrier}
                  onAddNote={handleAddNote}
                  onAcknowledgeException={handleAcknowledgeException}
                  onResolveException={handleResolveException}
                  onReceive={handleReceive}
                  onClear={() => handleSelect(null)}
                />
              )}
            </div>
          </>
        )}
      </main>

      <AnalyticsPanel
        overview={analyticsOverview}
        throughput={analyticsThroughput}
        network={analyticsNetwork}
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
        <span className="footer__signal">
          <span className={`footer__dot footer__dot--${shipmentsError ? 'bad' : 'good'}`} />
          {fetchedLabel}
        </span>
        <span className="footer__meta">
          {activeOrganization ? `${activeOrganization.name} · ${activeOrganization.role}` : '—'}
        </span>
        <span className="footer__meta">
          API {readiness?.reachable ? 'reachable' : 'not reachable'} · DB{' '}
          {readiness?.checks?.mongodb?.status === 'ok' ? 'ready' : 'unavailable'}
          {filters.mode === 'simulation' ? ' · simulated view' : ''}
        </span>
      </footer>
    </div>
  );
}
