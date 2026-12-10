import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  allocateOrder,
  cancelOrder,
  createOrder,
  createTransportService,
  dispatchOrder,
  errorMessage,
  getOrderJourney,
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
  routeSources,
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
  const [selectedId, setSelectedId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [serviceForm, setServiceForm] = useState(EMPTY_SERVICE);
  const [destination, setDestination] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const selected = orders.find((order) => order.id === selectedId) ?? null;
  const legs = selected?.shipments ?? [];
  // ADR 0022 §3: a hub is read with its zone, in the queue as well as in the
  // order detail, so a cross-zone order is recognisable without opening it.
  // The labels come from the network overview, which is the geographic network
  // and not the storage zone list the rest of the app loads.
  const hubById = useMemo(() => networkHubIndex(network, hubs), [network, hubs]);

  const refresh = useCallback(async () => {
    const [productResponse, orderResponse, serviceResponse, networkResponse] =
      await Promise.all([
        listProducts(),
        listOrders(),
        listTransportServices(),
        listNetwork(),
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
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const response = await getOrderJourney(selectedId);
      if (cancelled) return;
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

          {orders.length === 0 ? (
            <p className="detail__empty">No orders yet.</p>
          ) : (
            <ul className="fulfillment__orders-list">
              {orders.map((order) => (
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
                      <span className="fulfillment__order-ref">{order.reference}</span>
                      <OrderStateChip order={order} />
                      {order.progress ? (
                        <span className="fulfillment__muted">{order.progress.percent}%</span>
                      ) : null}
                      <span className="fulfillment__muted">{order.lines.length} lines</span>
                    </span>
                    <span className="fulfillment__order-route">
                      {queueRoute(order, hubById)}
                    </span>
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
                    <dd>{destinationZoneLabel(journey.route.destinationZone)}</dd>
                  </div>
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
