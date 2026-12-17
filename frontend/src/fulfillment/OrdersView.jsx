import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  acceptOrder,
  allocateOrder,
  cancelOrder,
  createCustomerAccount,
  createOrder,
  createTransportService,
  declineOrder,
  dispatchOrder,
  errorMessage,
  getOrderJourney,
  getOrderRoutePlan,
  listCustomerAccounts,
  listOrders,
  listNetwork,
  listProducts,
  listTransportServices,
  receiveTransfer,
} from '../api/client.js';
import MapView from '../map/MapView.jsx';
import { coordinateLabel, pointFromLatLng } from '../map/createDraft.js';
import { orderState, orderStatusNote } from './orderState.js';
import {
  destinationZoneLabel,
  legRoute,
  networkHubIndex,
  placeLabel,
  queueRoute,
  routePlanChain,
  routePlanNextHop,
  routeSources,
  zoneBasisLabel,
} from './orderRoute.js';

// Re-allocating is only meaningful while something is still unallocated;
// otherwise the API would answer 409 and the operator learns nothing.
const ALLOCATABLE = new Set(['placed', 'partially_allocated']);
const EMPTY_LINE = { productId: '', quantity: '1' };
const EMPTY_FORM = {
  reference: '',
  mode: 'live',
  serviceLevel: 'standard',
  transportServiceId: '',
  lines: [{ ...EMPTY_LINE }],
};
const EMPTY_SERVICE = {
  code: '',
  name: '',
  mode: 'road',
  serviceLevel: 'standard',
  transitHours: '24',
  capacityUnits: '',
};

// The order queue is labelled by journey stage, never by the stored dispatch
// status, so a dispatched-but-still-travelling order cannot read "fulfilled".
function OrderStateChip({ order }) {
  const state = orderState(order.status, order.progress?.stage);
  return <span className={`chip chip--${state.tone}`}>{state.label}</span>;
}

// C14: a cancelled order states why in the queue and in the detail, so support
// does not need the audit log. A declined portal order uses its decline reason.
function cancellationLine(order) {
  if (order.cancellation?.reasonLabel) {
    return `Cancelled: ${order.cancellation.reasonLabel}${
      order.cancellation.note ? ` — ${order.cancellation.note}` : ''
    }`;
  }
  if (order.status === 'cancelled' && order.acceptance?.state === 'declined') {
    return `Cancelled: Declined — ${order.acceptance.reason ?? 'no reason given'}`;
  }
  return null;
}

// A hop can leave as several legs when the service's capacity is smaller than
// the quantity (workstream N4); the part is what the operator actually handles.
function position(leg) {
  if (leg.hopIndex == null || !leg.hopCount) return '—';
  return `${leg.hopIndex + 1}/${leg.hopCount}`;
}

function partPosition(leg) {
  if (!(leg.partCount > 1)) return '—';
  return `${leg.partIndex}/${leg.partCount}`;
}

function dueLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

// Tracing reads in one direction: one leg per row, destination first, then its
// position in the hop, its units and whether it has arrived. The journey and the
// order legs use the same table so a package reads the same way in both places.
function LegTable({ legs, hubById, canWrite, busy, onReceive = null }) {
  return (
    <div className="fulfillment__table-wrap fulfillment__legs">
      <table className="fulfillment__table">
        <thead>
          <tr>
            <th scope="col">Leg</th>
            <th scope="col">Route</th>
            <th scope="col">Hop</th>
            <th scope="col">Part</th>
            <th scope="col">Units</th>
            <th scope="col">Status</th>
            <th scope="col">Due</th>
            {onReceive ? (
              <th scope="col">
                <span className="visually-hidden">Action</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {legs.map((leg) => (
            <tr key={leg.id}>
              <td>
                <span className="fulfillment__mono">{leg.reference}</span>
                <span className="fulfillment__leg-sub">
                  {leg.kind}
                  {leg.serviceLevel ? ` · ${leg.serviceLevel}` : ''}
                </span>
              </td>
              <td>{legRoute(leg, hubById)}</td>
              <td>{position(leg)}</td>
              <td>{partPosition(leg)}</td>
              <td>{leg.quantity != null ? leg.quantity : '—'}</td>
              <td>{leg.status}</td>
              <td>{dueLabel(leg.expectedDeliveryAt)}</td>
              {onReceive ? (
                <td>
                  {leg.kind === 'transfer' && leg.status !== 'delivered' && canWrite ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      disabled={busy}
                      onClick={() => onReceive(leg)}
                    >
                      Receive
                    </button>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function OrdersView({
  hubs,
  canWrite,
  allowedModes = ['live', 'simulation'],
}) {
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [services, setServices] = useState([]);
  const [network, setNetwork] = useState({ zones: [], unassigned: [] });
  const [networkError, setNetworkError] = useState(null);
  const [journey, setJourney] = useState(null);
  const [journeyError, setJourneyError] = useState(null);
  // N8: the planned hub chain, read before anything moves.
  const [routePlan, setRoutePlan] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  // C3: the queue answers "what needs a decision", "everything" and "who are
  // these orders from" without a second top-level tab.
  const [queueTab, setQueueTab] = useState('all');
  const [customers, setCustomers] = useState([]);
  const [customerForm, setCustomerForm] = useState({
    code: '',
    name: '',
    address: '',
    latitude: '',
    longitude: '',
  });
  const [customerBusy, setCustomerBusy] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [serviceForm, setServiceForm] = useState(EMPTY_SERVICE);
  const [destination, setDestination] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const selected = orders.find((order) => order.id === selectedId) ?? null;
  const legs = selected?.shipments ?? [];
  const pendingOrders = orders.filter((order) => order.acceptance?.state === 'pending');
  const visibleOrders = queueTab === 'incoming' ? pendingOrders : orders;
  // ADR 0022 §3: a hub is read with its zone, in the queue as well as in the
  // order detail, so a cross-zone order is recognisable without opening it.
  // The labels come from the network overview, which is the geographic network
  // and not the storage zone list the rest of the app loads.
  const hubById = useMemo(() => networkHubIndex(network, hubs), [network, hubs]);

  const refresh = useCallback(async () => {
    const [productResponse, orderResponse, serviceResponse, networkResponse, customerResponse] =
      await Promise.all([
        listProducts(),
        listOrders(),
        listTransportServices(),
        listNetwork(),
        listCustomerAccounts(),
      ]);
    if (!productResponse.ok) {
      setError(errorMessage(productResponse));
      return;
    }
    if (!orderResponse.ok) {
      setError(errorMessage(orderResponse));
      return;
    }

    setProducts(productResponse.body?.products ?? []);
    setOrders(orderResponse.body?.orders ?? []);
    setCustomers(customerResponse.ok ? (customerResponse.body?.customerAccounts ?? []) : []);
    setServices(serviceResponse.ok ? (serviceResponse.body?.services ?? []) : []);
    setNetwork(
      networkResponse.ok
        ? (networkResponse.body ?? { zones: [], unassigned: [] })
        : { zones: [], unassigned: [] },
    );
    // A failed network read must not hide the queue. Say that the zones are
    // missing instead of showing hub names that look complete.
    setNetworkError(
      networkResponse.ok
        ? null
        : 'The network could not be loaded, so hub zones are missing from these labels.',
    );
    setError(null);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // ADR 0022: the journey is fetched per selected order; it is a read model,
  // so a refresh of the order is enough to refresh the progress.
  useEffect(() => {
    if (!selectedId) {
      setJourney(null);
      setJourneyError(null);
      setRoutePlan(null);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const [response, planResponse] = await Promise.all([
        getOrderJourney(selectedId),
        getOrderRoutePlan(selectedId),
      ]);
      if (cancelled) return;
      setRoutePlan(planResponse.ok ? (planResponse.body?.routePlan ?? null) : null);
      if (!response.ok) {
        setJourneyError(errorMessage(response));
        return;
      }
      setJourney(response.body);
      setJourneyError(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId, orders]);

  useEffect(() => {
    if (form.lines.some((line) => line.productId)) return;
    const first = products.find((product) => product.status === 'active');
    if (!first) return;
    setForm((previous) => ({
      ...previous,
      lines: [{ productId: first.id, quantity: '1' }],
    }));
  }, [products, form.lines]);

  const draft = useMemo(
    () => ({
      active: true,
      step: 'destination',
      origin: null,
      destination,
    }),
    [destination],
  );

  const handleMapPick = useCallback((latlng) => {
    try {
      const point = pointFromLatLng(latlng);
      setDestination({ point, label: `Map point ${coordinateLabel(point)}` });
    } catch (pickError) {
      setError(pickError.message);
    }
  }, []);

  const updateLine = (index, patch) => {
    setForm((previous) => ({
      ...previous,
      lines: previous.lines.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...patch } : line,
      ),
    }));
  };

  const addLine = () => {
    setForm((previous) => ({ ...previous, lines: [...previous.lines, { ...EMPTY_LINE }] }));
  };

  const removeLine = (index) => {
    setForm((previous) => ({
      ...previous,
      lines: previous.lines.filter((_, lineIndex) => lineIndex !== index),
    }));
  };

  const submitOrder = async (event) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (!destination) {
      setError('Pick the delivery destination on the map.');
      return;
    }

    const lines = form.lines
      .filter((line) => line.productId)
      .map((line) => ({ productId: line.productId, quantity: Number(line.quantity) }));
    if (lines.length === 0) {
      setError('Add at least one product line.');
      return;
    }

    setBusy(true);
    const response = await createOrder({
      reference: form.reference,
      mode: form.mode,
      serviceLevel: form.serviceLevel,
      transportServiceId: form.transportServiceId || null,
      destination,
      lines,
    });
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setOrders((previous) => [response.body, ...previous]);
    setSelectedId(response.body.id);
    setNotice(`Order ${response.body.reference} placed. Allocate it to see the hub split.`);
    setForm(EMPTY_FORM);
    setDestination(null);
  };

  const submitService = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const response = await createTransportService({
      code: serviceForm.code,
      name: serviceForm.name,
      mode: serviceForm.mode,
      serviceLevel: serviceForm.serviceLevel,
      transitHours: Number(serviceForm.transitHours),
      capacityUnits: serviceForm.capacityUnits ? Number(serviceForm.capacityUnits) : null,
    });
    setBusy(false);
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }
    setNotice(`Transport service ${response.body.code} added to the catalogue.`);
    setServiceForm(EMPTY_SERVICE);
    refresh();
  };

  const runAllocation = async (orderId) => {
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await allocateOrder(orderId);
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setOrders((previous) =>
      previous.map((order) => (order.id === response.body.id ? response.body : order)),
    );
    setNotice(
      response.body.status === 'partially_allocated'
        ? `Allocated ${response.body.allocations.length} hub/batch combination(s); the rest of the order is still unallocated.`
        : `Allocated from ${response.body.allocations.length} hub/batch combination(s).`,
    );
  };

  const runCancel = async (orderId) => {
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await cancelOrder(orderId);
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setOrders((previous) =>
      previous.map((order) => (order.id === response.body.id ? response.body : order)),
    );
    setNotice('Order cancelled and every reserved unit released.');
  };

  const runDispatch = async (orderId) => {
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await dispatchOrder(orderId);
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setOrders((previous) =>
      previous.map((order) => (order.id === response.body.id ? response.body : order)),
    );
    const transfers = response.body.shipments.filter((leg) => leg.kind === 'transfer').length;
    setNotice(
      transfers > 0
        ? `Dispatched ${response.body.shipments.length} leg(s); ${transfers} hub-to-hub transfer(s) must be received before the customer leg starts.`
        : `Dispatched ${response.body.shipments.length} delivery leg(s); stock is now in transit.`,
    );
  };

  // ADR 0022 / N5: receiving a transfer books the stock in and releases the
  // next planned leg; a second receive is refused by the API.
  const runReceive = async (leg) => {
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const response = await receiveTransfer(leg.id);

      if (!response.ok) {
        setError(errorMessage(response));
        return;
      }

      await refresh();
      // Workstream N4: a hop can be several parts, and only the last one
      // releases the next leg. The API says which of the two just happened.
      const hub = leg.toHub?.name ?? 'the hub';
      const remaining = Number(response.body?.remainingParts ?? 0);
      setNotice(
        response.body?.hopComplete === false && remaining > 0
          ? `Received ${leg.reference} at ${hub}; ${remaining} part(s) of this hop are still in transit, so the next leg waits.`
          : `Received ${leg.reference} at ${hub}; every part has arrived and the next leg is released.`,
      );
    } finally {
      setBusy(false);
    }
  };

  // C1: a customer account must exist before a portal user can order. The form is
  // small on purpose; contacts and the saved address stay on the account.
  const submitCustomer = async (event) => {
    event.preventDefault();
    setCustomerBusy(true);
    setError(null);
    setNotice(null);

    // The API needs a GeoJSON point, not just a label. Latitude and longitude
    // are entered as numbers and converted once here.
    const latitude = customerForm.latitude.trim();
    const longitude = customerForm.longitude.trim();
    let defaultDestination = null;

    if (latitude || longitude) {
      const lat = Number(latitude);
      const lon = Number(longitude);
      if (!latitude || !longitude || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        setCustomerBusy(false);
        setError('Set both latitude and longitude, or leave both empty.');
        return;
      }
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
        setCustomerBusy(false);
        setError('Latitude must be between -90 and 90 and longitude between -180 and 180.');
        return;
      }
      defaultDestination = {
        point: pointFromLatLng({ lat, lng: lon }),
        label: customerForm.address.trim() || null,
      };
    }

    const response = await createCustomerAccount({
      code: customerForm.code,
      name: customerForm.name,
      defaultDestination,
    });
    setCustomerBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setNotice(`Customer ${response.body.name} (${response.body.code}) added.`);
    setCustomerForm({ code: '', name: '', address: '', latitude: '', longitude: '' });
    await refresh();
  };

  // ADR 0023: a portal order is a request. Accept runs the same allocation the
  // operator would run; decline records the reason and cancels the request.
  const decide = async (orderId, decision) => {
    setBusy(true);
    setError(null);
    setNotice(null);

    try {
      const response =
        decision === 'accept'
          ? await acceptOrder(orderId)
          : await declineOrder(orderId, declineReason);

      if (!response.ok) {
        setError(errorMessage(response));
        return;
      }

      setNotice(
        decision === 'accept'
          ? `Accepted ${response.body.reference}; allocation ran with the recorded hub reason.`
          : `Declined ${response.body.reference}. The customer sees the order as cancelled.`,
      );
      setDeclineReason('');
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="fulfillment" aria-label="Orders">
      <header className="fulfillment__head">
        <div>
          <h2 className="fulfillment__title">Orders</h2>
          <p className="fulfillment__hint">
            One order, one destination. Allocation ranks hubs by distance, available stock,
            pooled storage-area capacity and batch freshness, and records why each hub was chosen.
          </p>
        </div>
      </header>

      <div className="fulfillment__subtabs" role="tablist" aria-label="Order queue">
        {[
          { id: 'incoming', label: `Incoming${pendingOrders.length > 0 ? ` ${pendingOrders.length}` : ''}` },
          { id: 'all', label: 'All orders' },
          { id: 'customers', label: 'Customers' },
        ].map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={queueTab === entry.id}
            className="fulfillment__subtab"
            onClick={() => setQueueTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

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

      <div className="fulfillment__orders">
        <div className="fulfillment__panel">
          <h3 className="fulfillment__subhead">Place an order</h3>
          {canWrite ? (
            <form className="fulfillment__form" onSubmit={submitOrder}>
              <label className="field">
                <span>Reference</span>
                <input
                  value={form.reference}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, reference: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="field">
                <span>Mode</span>
                <select
                  value={form.mode}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, mode: event.target.value }))
                  }
                >
                  {(allowedModes ?? ['live']).map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Service level</span>
                <select
                  value={form.serviceLevel}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      serviceLevel: event.target.value,
                      transportServiceId: '',
                    }))
                  }
                >
                  {['standard', 'express', 'scheduled'].map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Transport service</span>
                <select
                  value={form.transportServiceId}
                  onChange={(event) => {
                    const serviceId = event.target.value;
                    const service = services.find((entry) => entry.id === serviceId);
                    setForm((previous) => ({
                      ...previous,
                      transportServiceId: serviceId,
                      serviceLevel: service?.serviceLevel ?? previous.serviceLevel,
                    }));
                  }}
                >
                  <option value="">Service level only</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.code} · {service.mode} · {service.transitHours}h
                    </option>
                  ))}
                </select>
              </label>

              <div className="fulfillment__lines">
                {form.lines.map((line, index) => (
                  <div className="fulfillment__line" key={`line-${index}`}>
                    <label className="field">
                      <span>Product</span>
                      <select
                        value={line.productId}
                        onChange={(event) =>
                          updateLine(index, { productId: event.target.value })
                        }
                        required
                      >
                        <option value="">Select a product…</option>
                        {products
                          .filter((product) => product.status === 'active')
                          .map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.sku} · {product.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="field fulfillment__qty">
                      <span>Qty</span>
                      <input
                        value={line.quantity}
                        inputMode="numeric"
                        onChange={(event) =>
                          updateLine(index, { quantity: event.target.value })
                        }
                        required
                      />
                    </label>
                    {form.lines.length > 1 ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => removeLine(index)}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                ))}
                <button type="button" className="btn btn--ghost btn--sm" onClick={addLine}>
                  Add line
                </button>
              </div>

              <p className="fulfillment__muted">
                {destination
                  ? `Destination: ${destination.label}`
                  : 'Click the map to set the delivery destination.'}
              </p>

              <button type="submit" className="btn btn--sm" disabled={busy || !products.length}>
                Place order
              </button>
            </form>
          ) : (
            <p className="detail__empty">Your role can read orders but not place them.</p>
          )}
        </div>

        <div className="fulfillment__map">
          <MapView
            shipments={legs}
            hubs={hubs}
            hubsAvailable={hubs.length > 0}
            selectedId={null}
            onSelect={() => {}}
            draft={draft}
            pickMode
            onMapPick={handleMapPick}
            onViewportChange={() => {}}
            drawRoutes
          />
        </div>

        <div className="fulfillment__panel">
          <div className="fulfillment__subhead-row">
            <h3 className="fulfillment__subhead">Order queue</h3>
            <button type="button" className="btn btn--ghost btn--sm" onClick={refresh}>
              Refresh
            </button>
          </div>

          {networkError ? (
            <p className="fulfillment__muted" role="status">
              {networkError}
            </p>
          ) : null}

          {queueTab === 'customers' ? (
            <>
              <form
                className="fulfillment__form"
                aria-label="Add a customer account"
                onSubmit={submitCustomer}
              >
                <label className="field">
                  <span>Code</span>
                  <input
                    value={customerForm.code}
                    onChange={(event) =>
                      setCustomerForm((previous) => ({ ...previous, code: event.target.value }))
                    }
                    placeholder="ACME"
                    maxLength={32}
                    required
                  />
                </label>
                <label className="field">
                  <span>Customer name</span>
                  <input
                    value={customerForm.name}
                    onChange={(event) =>
                      setCustomerForm((previous) => ({ ...previous, name: event.target.value }))
                    }
                    placeholder="Acme Retail"
                    maxLength={120}
                    required
                  />
                </label>
                <label className="field">
                  <span>Delivery address label</span>
                  <input
                    value={customerForm.address}
                    onChange={(event) =>
                      setCustomerForm((previous) => ({ ...previous, address: event.target.value }))
                    }
                    placeholder="Acme Kolkata store"
                  />
                </label>
                <label className="field fulfillment__qty">
                  <span>Latitude</span>
                  <input
                    value={customerForm.latitude}
                    inputMode="decimal"
                    onChange={(event) =>
                      setCustomerForm((previous) => ({ ...previous, latitude: event.target.value }))
                    }
                    placeholder="22.5726"
                  />
                </label>
                <label className="field fulfillment__qty">
                  <span>Longitude</span>
                  <input
                    value={customerForm.longitude}
                    inputMode="decimal"
                    onChange={(event) =>
                      setCustomerForm((previous) => ({ ...previous, longitude: event.target.value }))
                    }
                    placeholder="88.3639"
                  />
                </label>
                <button type="submit" className="btn btn--sm" disabled={customerBusy}>
                  Add customer
                </button>
              </form>

              {customers.length === 0 ? (
              <p className="detail__empty">
                No customer accounts yet. An operations manager creates one before a portal user
                can order.
              </p>
            ) : (
              <ul className="fulfillment__allocations">
                {customers.map((customer) => (
                  <li key={customer.id} className="fulfillment__allocation">
                    <div>
                      <strong>{customer.name}</strong>
                      <span className="fulfillment__muted">
                        {' '}
                        · {customer.code} · {customer.status} · {customer.contacts.length} contact(s)
                      </span>
                    </div>
                    <p className="fulfillment__reason">
                      {customer.defaultDestination?.label ?? 'No delivery address saved'}
                    </p>
                  </li>
                ))}
              </ul>
              )}
            </>
          ) : visibleOrders.length === 0 ? (
            <p className="detail__empty">
              {queueTab === 'incoming'
                ? 'No portal order is waiting for a decision.'
                : 'No orders yet.'}
            </p>
          ) : (
            <ul className="fulfillment__orders-list">
              {visibleOrders.map((order) => (
                <li key={order.id}>
                  <button
                    type="button"
                    className={
                      order.id === selectedId
                        ? 'fulfillment__order fulfillment__order--active'
                        : 'fulfillment__order'
                    }
                    onClick={() => setSelectedId(order.id)}
                  >
                    <span className="fulfillment__order-line">
                      <span className="fulfillment__order-ref">
                        {order.orderNumber ?? order.reference}
                      </span>
                      {order.orderNumber ? (
                        <span className="fulfillment__muted">{order.reference}</span>
                      ) : null}
                      <OrderStateChip order={order} />
                      {order.progress ? (
                        <span className="fulfillment__muted">{order.progress.percent}%</span>
                      ) : null}
                      <span className="fulfillment__muted">{order.lines.length} lines</span>
                    </span>
                    <span className="fulfillment__order-route">
                      {queueRoute(order, hubById)}
                    </span>
                    {cancellationLine(order) ? (
                      <span className="fulfillment__order-reason">
                        {cancellationLine(order)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h3 className="fulfillment__subhead">Transport services</h3>
          {services.length === 0 ? (
            <p className="fulfillment__muted">
              No services yet. Orders still carry a service level; add a service to pin a
              transit time and per-leg capacity.
            </p>
          ) : (
            <ul className="fulfillment__allocations">
              {services.map((service) => (
                <li key={service.id} className="fulfillment__allocation">
                  <strong>{service.code}</strong>{' '}
                  <span className="fulfillment__muted">
                    {service.name} · {service.mode} · {service.serviceLevel} ·{' '}
                    {service.transitHours}h
                    {service.capacityUnits ? ` · ${service.capacityUnits} units` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {canWrite ? (
            <form className="fulfillment__service-form" onSubmit={submitService}>
              <div className="fulfillment__line">
                <label className="field">
                  <span>Code</span>
                  <input
                    value={serviceForm.code}
                    onChange={(event) =>
                      setServiceForm((previous) => ({ ...previous, code: event.target.value }))
                    }
                    placeholder="ROAD-24"
                    required
                  />
                </label>
                <label className="field">
                  <span>Name</span>
                  <input
                    value={serviceForm.name}
                    onChange={(event) =>
                      setServiceForm((previous) => ({ ...previous, name: event.target.value }))
                    }
                    placeholder="Road 24h"
                    required
                  />
                </label>
              </div>
              <div className="fulfillment__line">
                <label className="field">
                  <span>Mode</span>
                  <select
                    value={serviceForm.mode}
                    onChange={(event) =>
                      setServiceForm((previous) => ({ ...previous, mode: event.target.value }))
                    }
                  >
                    {['road', 'rail', 'air', 'sea'].map((mode) => (
                      <option key={mode} value={mode}>
                        {mode}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Level</span>
                  <select
                    value={serviceForm.serviceLevel}
                    onChange={(event) =>
                      setServiceForm((previous) => ({
                        ...previous,
                        serviceLevel: event.target.value,
                      }))
                    }
                  >
                    {['standard', 'express', 'scheduled'].map((level) => (
                      <option key={level} value={level}>
                        {level}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="fulfillment__line">
                <label className="field">
                  <span>Transit (h)</span>
                  <input
                    value={serviceForm.transitHours}
                    inputMode="numeric"
                    onChange={(event) =>
                      setServiceForm((previous) => ({
                        ...previous,
                        transitHours: event.target.value,
                      }))
                    }
                    required
                  />
                </label>
                <label className="field">
                  <span>Capacity (units)</span>
                  <input
                    value={serviceForm.capacityUnits}
                    inputMode="numeric"
                    onChange={(event) =>
                      setServiceForm((previous) => ({
                        ...previous,
                        capacityUnits: event.target.value,
                      }))
                    }
                    placeholder="optional"
                  />
                </label>
              </div>
              <button type="submit" className="btn btn--ghost btn--sm" disabled={busy}>
                Add service
              </button>
            </form>
          ) : null}
        </div>
      </div>

      {selected ? (
        <div className="fulfillment__panel fulfillment__panel--wide" aria-label="Selected order">
          <div className="fulfillment__subhead-row">
            <h3 className="fulfillment__subhead">{selected.reference}</h3>
            <div className="fulfillment__actions">
              {selected.acceptance?.state === 'pending' && canWrite ? (
                <>
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={busy}
                    onClick={() => decide(selected.id, 'accept')}
                  >
                    Accept order
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={busy || declineReason.trim().length === 0}
                    onClick={() => decide(selected.id, 'decline')}
                  >
                    Decline order
                  </button>
                </>
              ) : null}
              <button
                type="button"
                className="btn btn--sm"
                disabled={busy || !canWrite || !ALLOCATABLE.has(selected.status)}
                onClick={() => runAllocation(selected.id)}
              >
                Allocate
              </button>
              <button
                type="button"
                className="btn btn--sm"
                disabled={
                  busy ||
                  !canWrite ||
                  selected.allocations.every((allocation) => allocation.status !== 'reserved')
                }
                onClick={() => runDispatch(selected.id)}
              >
                Dispatch
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={busy || !canWrite || selected.status === 'cancelled'}
                onClick={() => runCancel(selected.id)}
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="facts">
            <div className="facts__row">
              <dt>Journey</dt>
              <dd>
                {orderState(selected.status, selected.progress?.stage).label}{' '}
                <span className="fulfillment__muted">
                  (dispatch: {orderStatusNote(selected.status)})
                </span>
              </dd>
            </div>
            <div className="facts__row">
              <dt>Destination</dt>
              <dd>{selected.destination?.label ?? '—'}</dd>
            </div>
            {cancellationLine(selected) ? (
              <div className="facts__row">
                <dt>Cancellation</dt>
                <dd>
                  {cancellationLine(selected)}
                  {selected.cancellation?.at ? (
                    <span className="fulfillment__muted">
                      {' '}
                      · {dueLabel(selected.cancellation.at)}
                    </span>
                  ) : null}
                </dd>
              </div>
            ) : null}
            <div className="facts__row">
              <dt>Mode</dt>
              <dd>{selected.mode}</dd>
            </div>
            <div className="facts__row">
              <dt>Service</dt>
              <dd>
                {selected.serviceLevel}
                {services.find((service) => service.id === selected.transportServiceId)
                  ? ` · ${
                      services.find((service) => service.id === selected.transportServiceId).code
                    }`
                  : ''}
              </dd>
            </div>
          </div>

          {selected.acceptance?.state === 'pending' ? (
            <div className="fulfillment__decision">
              <p className="fulfillment__muted">
                Placed by{' '}
                {customers.find((customer) => customer.id === selected.customerAccountId)?.name ??
                  'a customer'}{' '}
                in the portal. Accept runs allocation; decline needs a reason and cancels the
                request.
              </p>
              <label className="field">
                <span>Decline reason</span>
                <input
                  value={declineReason}
                  onChange={(event) => setDeclineReason(event.target.value)}
                  maxLength={500}
                />
              </label>
            </div>
          ) : null}

          <h4 className="fulfillment__subhead">Journey</h4>
          {journeyError ? (
            <p className="feedback feedback--error" role="alert">
              {journeyError}
            </p>
          ) : null}
          {journey ? (
            <div className="journey">
              <div
                className="journey__progress"
                role="img"
                aria-label={`Journey ${journey.progressPercent}% complete`}
              >
                <span style={{ width: `${journey.progressPercent}%` }} />
              </div>
              <p className="fulfillment__muted">
                {journey.stage} · {journey.progressPercent}% ·{' '}
                {journey.eta?.expectedAt
                  ? `ETA ${new Date(journey.eta.expectedAt).toLocaleString()} (${journey.eta.basis})`
                  : 'no ETA yet'}
              </p>

              <ol className="journey__stages">
                {journey.stages.map((stage) => (
                  <li key={stage.key} className={`journey__stage journey__stage--${stage.status}`}>
                    <span className="journey__dot" aria-hidden="true" />
                    {stage.label}
                    {stage.at ? (
                      <span className="journey__at">
                        {' '}
                        {new Date(stage.at).toLocaleTimeString()}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>

              {journey.route ? (
                <div className="facts">
                  <div className="facts__row">
                    <dt>Source hubs</dt>
                    <dd>
                      {routeSources(journey.route).join(' + ') || 'No source hub recorded'}
                    </dd>
                  </div>
                  <div className="facts__row">
                    <dt>Destination zone</dt>
                    <dd>
                      {destinationZoneLabel(journey.route.destinationZone)}
                      {zoneBasisLabel(journey.route.zoneBasis)
                        ? ` · ${zoneBasisLabel(journey.route.zoneBasis)}`
                        : ''}
                    </dd>
                  </div>
                </div>
              ) : null}

              {routePlan ? (
                <div className="facts">
                  <div className="facts__row">
                    <dt>Route plan</dt>
                    <dd>
                      {routePlan.hops.length > 0
                        ? routePlanChain(routePlan.hops).join(' → ')
                        : (routePlan.message ?? 'No route to plan yet.')}
                    </dd>
                  </div>
                  {routePlan.hops.length > 0 ? (
                    <div className="facts__row">
                      <dt>Next hop</dt>
                      <dd>{routePlanNextHop(routePlan.hops)}</dd>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {journey.legs.length ? (
                <LegTable
                  legs={journey.legs}
                  hubById={hubById}
                  canWrite={canWrite}
                  busy={busy}
                  onReceive={runReceive}
                />
              ) : (
                <p className="detail__empty">No legs yet. Dispatch creates the first leg.</p>
              )}
            </div>
          ) : (
            <p className="detail__empty">Select an order to see its journey.</p>
          )}

          <h4 className="fulfillment__subhead">Lines</h4>
          <table className="fulfillment__table">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Requested</th>
                <th scope="col">Allocated</th>
              </tr>
            </thead>
            <tbody>
              {selected.lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    {line.sku ?? '—'} {line.productName ?? ''}
                  </td>
                  <td>{line.quantity}</td>
                  <td>{line.allocatedQuantity}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* The journey table already lists every leg with its hop and part, so
              the order's own legs are only a fallback when that read fails. */}
          {!journey && selected.shipments?.length ? (
            <>
              <h4 className="fulfillment__subhead">Order legs</h4>
              <p className="fulfillment__muted">
                The journey could not be read, so these are the order's legs without their
                hop position.
              </p>
              <LegTable
                legs={selected.shipments}
                hubById={hubById}
                canWrite={canWrite}
                busy={busy}
              />
            </>
          ) : null}

          <h4 className="fulfillment__subhead">Allocation split</h4>
          {selected.allocations.length === 0 ? (
            <p className="detail__empty">
              Not allocated yet. Allocate to see the ranked hub/batch split and its reason.
            </p>
          ) : (
            <ul className="fulfillment__allocations">
              {selected.allocations.map((allocation) => (
                <li key={allocation.id} className="fulfillment__allocation">
                  <div>
                    <strong>
                      {placeLabel(hubById.get(allocation.hubId)) ?? 'Hub no longer listed'}
                    </strong>
                    <span className="fulfillment__muted">
                      {' '}
                      · {allocation.quantity} units · {allocation.status}
                    </span>
                  </div>
                  <p className="fulfillment__reason">{allocation.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </section>
  );
}
