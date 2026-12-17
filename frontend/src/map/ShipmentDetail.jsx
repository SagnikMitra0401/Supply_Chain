import { useEffect, useState } from 'react';
import {
  freshnessLabel,
  freshnessState,
  locationTypeLabel,
  modeLabel,
  statusMeta,
} from './markers.js';
import { coordinateLabel, distanceKm } from './createDraft.js';
import { formatUpdatedFull } from './listFormat.js';
import AuditTrail from './AuditTrail.jsx';
import Timeline from './Timeline.jsx';
import ExceptionPanel from './ExceptionPanel.jsx';

const EMPTY_AUDIT = { entries: [], loading: false, error: null };

function placeLine(place) {
  if (!place) return 'Not recorded';
  if (place.label) return place.label;
  if (place.point) return coordinateLabel(place.point);
  return 'Not recorded';
}

function placeCoordinates(place) {
  if (!place?.point) return null;
  return coordinateLabel(place.point);
}

export default function ShipmentDetail({
  shipment,
  events = [],
  eventsLoading = false,
  eventsError = null,
  audit = EMPTY_AUDIT,
  canReadAudit = false,
  carriers = [],
  hubs = [],
  carriersError = null,
  carrierAdmin = null,
  canUpdate = false,
  canAcknowledgeException = false,
  canResolveException = false,
  busy = false,
  error = null,
  exceptionError = null,
  onStatusChange,
  onAssignCarrier,
  onAddNote,
  onAcknowledgeException,
  onResolveException,
  onReceive,
  onClear,
}) {
  const [note, setNote] = useState('');
  const [carrierId, setCarrierId] = useState('');
  const [carrierName, setCarrierName] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [pendingCancel, setPendingCancel] = useState(false);

  const shipmentId = shipment?.id ?? null;
  const assignedCarrierId = shipment?.carrierId ?? '';

  useEffect(() => {
    setNote('');
    setNoteDraft('');
    setCarrierName('');
    setPendingCancel(false);
  }, [shipmentId]);

  useEffect(() => {
    setCarrierId(assignedCarrierId);
  }, [assignedCarrierId]);

  if (!shipment) {
    return (
      <aside className="detail" aria-label="Shipment detail">
        <div className="detail__placeholder">
          <span className="detail__placeholder-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor">
              <path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11Z" strokeWidth="1.3" />
              <circle cx="12" cy="10" r="2.4" strokeWidth="1.3" />
            </svg>
          </span>
          <h2 className="detail__placeholder-title">Shipment detail</h2>
          <p className="detail__empty">Select a shipment on the map or in the list.</p>
          <p className="detail__placeholder-hint">
            The panel shows the route, the recorded event history and the actions your role permits.
          </p>
        </div>
      </aside>
    );
  }

  const meta = statusMeta(shipment.status);
  const carrier = carriers.find((entry) => entry.id === shipment.carrierId) ?? null;
  const nextStatuses = shipment.allowedNextStatuses ?? [];
  // A hub-to-hub transfer is finished only by receiving it. Offering that here
  // saves the operator a trip to Orders (ADR 0022 §5).
  const isTransfer = shipment.kind === 'transfer';
  const openTransfer = isTransfer && shipment.status !== 'delivered';
  const toHubName =
    hubs.find((hub) => hub.id === shipment.toHubId)?.name ?? 'the destination hub';
  const fromHubName = hubs.find((hub) => hub.id === shipment.fromHubId)?.name ?? null;
  const freshness = freshnessState(shipment.currentLocation?.observedAt);
  const distance = distanceKm(shipment.origin, shipment.destination);
  const hasRouteGeometry = shipment.plannedRoute?.type === 'LineString';

  const handleCreateCarrier = async (event) => {
    event.preventDefault();
    if (!carrierAdmin) return;

    const created = await carrierAdmin.onCreate(carrierName.trim());
    if (created) setCarrierName('');
  };

  const handleAddNote = async (event) => {
    event.preventDefault();
    if (!onAddNote) return;

    const saved = await onAddNote(noteDraft.trim());
    if (saved) setNoteDraft('');
  };

  const applyStatus = (status) => {
    if (status === 'cancelled' && !pendingCancel) {
      setPendingCancel(true);
      return;
    }

    setPendingCancel(false);
    onStatusChange(status, note);
  };

  return (
    <aside className="detail" aria-label="Shipment detail">
      <header className="detail__head">
        <div className="detail__headings">
          <p className="detail__eyebrow">Shipment</p>
          <h2 className="detail__reference" title={shipment.reference}>
            {shipment.reference}
          </h2>
        </div>
        <button
          type="button"
          className="iconbtn"
          aria-label="Clear selection"
          title="Clear selection"
          onClick={() => onClear?.()}
        >
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor">
            <path d="m4 4 8 8M12 4l-8 8" strokeWidth="1.5" />
          </svg>
        </button>
      </header>

      <div className="detail__identity">
        <span className={`chip chip--${meta.tone}`}>{meta.label}</span>
        <span
          className={shipment.mode === 'simulation' ? 'mode-flag mode-flag--sim' : 'mode-flag'}
          title={
            shipment.mode === 'simulation'
              ? 'Simulated shipment: not a live carrier record'
              : 'Live shipment record'
          }
        >
          {modeLabel(shipment.mode)}
        </span>
        <span className="detail__updated" title={formatUpdatedFull(shipment.updatedAt)}>
          Updated {formatUpdatedFull(shipment.updatedAt)}
        </span>
      </div>

      <div className="detail__scroll">
        <section className="detail__block" aria-labelledby="overview-heading">
          <h3 id="overview-heading" className="detail__section">
            Overview
          </h3>

          <dl className="facts">
            <div className="facts__row">
              <dt>Carrier</dt>
              <dd>
                {carrier
                  ? carrier.name
                  : shipment.carrierId
                    ? 'Assigned carrier is unavailable'
                    : 'Not assigned'}
              </dd>
            </div>
            <div className="facts__row">
              <dt>Tracking mode</dt>
              <dd>{modeLabel(shipment.mode)}</dd>
            </div>
            <div className="facts__row">
              <dt>Expected delivery</dt>
              <dd>
                {shipment.expectedDeliveryAt
                  ? formatUpdatedFull(shipment.expectedDeliveryAt)
                  : 'Not planned'}
              </dd>
            </div>
            <div className="facts__row">
              <dt>Last known position</dt>
              <dd>
                {shipment.currentLocation?.point
                  ? coordinateLabel(shipment.currentLocation.point)
                  : 'No position reported'}
              </dd>
            </div>
            <div className="facts__row">
              <dt>Location source</dt>
              <dd>{locationTypeLabel(shipment.currentLocation?.type)}</dd>
            </div>
            <div className="facts__row">
              <dt>Data freshness</dt>
              <dd>
                <span className={`freshness freshness--${freshness}`}>
                  {freshnessLabel(shipment.currentLocation?.observedAt)}
                </span>
              </dd>
            </div>
            <div className="facts__row">
              <dt>Created</dt>
              <dd>{formatUpdatedFull(shipment.createdAt)}</dd>
            </div>
            <div className="facts__row">
              <dt>Updated</dt>
              <dd>{formatUpdatedFull(shipment.updatedAt)}</dd>
            </div>
            {shipment.deliveredAt ? (
              <div className="facts__row">
                <dt>Delivered</dt>
                <dd>{formatUpdatedFull(shipment.deliveredAt)}</dd>
              </div>
            ) : null}
          </dl>

          {!shipment.currentLocation?.point ? (
            <p className="detail__note">
              No current position has been reported. The map does not plot this shipment; only its
              origin and destination are available.
            </p>
          ) : null}
        </section>

        <section className="detail__block" aria-labelledby="route-heading">
          <h3 id="route-heading" className="detail__section">
            Route
          </h3>

          <div className="route">
            <div className="route__leg">
              <span className="route__node route__node--origin" aria-hidden="true" />
              <div>
                <p className="route__kicker">Origin</p>
                <p className="route__place">{placeLine(shipment.origin)}</p>
                {placeCoordinates(shipment.origin) ? (
                  <p className="route__coords">{placeCoordinates(shipment.origin)}</p>
                ) : null}
              </div>
            </div>
            <div className="route__leg">
              <span className="route__node route__node--destination" aria-hidden="true" />
              <div>
                <p className="route__kicker">Destination</p>
                <p className="route__place">{placeLine(shipment.destination)}</p>
                {placeCoordinates(shipment.destination) ? (
                  <p className="route__coords">{placeCoordinates(shipment.destination)}</p>
                ) : null}
              </div>
            </div>
          </div>

          {distance !== null ? (
            <p className="route__distance">
              <span className="route__distance-value">{distance.toLocaleString()} km</span>
              <span className="route__distance-label">
                direct origin–destination distance, not a routed distance
              </span>
            </p>
          ) : null}

          <p className="detail__note">
            {hasRouteGeometry
              ? 'A planned route was recorded; the map draws that geometry.'
              : 'No route geometry is recorded for this shipment. The map shows a dashed endpoint connector, not a driven route. Progress is not reported by this data source.'}
          </p>
        </section>

        <ExceptionPanel
          key={shipmentId}
          shipment={shipment}
          canAcknowledge={canAcknowledgeException}
          canResolve={canResolveException}
          busy={busy}
          error={exceptionError}
          onAcknowledge={onAcknowledgeException}
          onResolve={onResolveException}
        />

        <Timeline
          events={events}
          loading={eventsLoading}
          error={eventsError}
          emptyNote="No lifecycle events have been recorded yet."
        />

        {canReadAudit ? (
          <AuditTrail entries={audit.entries} loading={audit.loading} error={audit.error} />
        ) : null}

        {canUpdate && openTransfer ? (
          <section className="commands" aria-labelledby="receive-heading">
            <h3 id="receive-heading" className="detail__section">
              Receive transfer
            </h3>
            <p className="detail__note">
              {fromHubName ? `${fromHubName} → ${toHubName}. ` : `Arriving at ${toHubName}. `}
              Receiving books the units into the destination hub and releases the next hop when one
              is planned. It is the only way to finish a hub-to-hub transfer.
            </p>
            <div className="commands__buttons">
              <button
                type="button"
                className="btn btn--sm"
                disabled={busy || !onReceive}
                onClick={() => onReceive?.(shipment.id)}
              >
                Receive at {toHubName}
              </button>
            </div>
          </section>
        ) : null}

        {canUpdate ? (
          <section className="commands" aria-labelledby="commands-heading">
            <h3 id="commands-heading" className="detail__section">
              Advance status
            </h3>

            {nextStatuses.length === 0 ? (
              <p className="detail__empty">
                {isTransfer && shipment.status === 'delivered'
                  ? 'This transfer was received at the hub. No further status changes are available.'
                  : 'This shipment is in a final state. No further status changes are available.'}
              </p>
            ) : (
              <>
                <label className="field">
                  <span>Note for this change (optional)</span>
                  <input
                    value={note}
                    maxLength={500}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Reason, reference or instruction"
                  />
                </label>

                <div className="commands__buttons">
                  {nextStatuses.map((status) => {
                    const target = statusMeta(status);

                    return (
                      <button
                        key={status}
                        type="button"
                        className={`command command--${target.tone}`}
                        disabled={busy}
                        onClick={() => applyStatus(status)}
                      >
                        {target.label}
                      </button>
                    );
                  })}
                </div>

                {pendingCancel ? (
                  <div className="confirm" role="alert">
                    <p className="confirm__text">
                      Cancelling is final for this shipment. Record the cancellation?
                    </p>
                    <div className="confirm__actions">
                      <button
                        type="button"
                        className="command command--cancelled"
                        disabled={busy}
                        onClick={() => applyStatus('cancelled')}
                      >
                        Confirm cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setPendingCancel(false)}
                      >
                        Keep shipment
                      </button>
                    </div>
                  </div>
                ) : null}

                <p className="commands__hint">
                  {isTransfer
                    ? 'A transfer can be marked delayed here, never completed or cancelled. Receive it at the hub instead.'
                    : 'Status changes are written to the shipment timeline with the note above.'}
                </p>
              </>
            )}

            <div className="detail__subsection">
              <h4 className="detail__subheading">Carrier assignment</h4>
              {carriersError ? (
                <p className="feedback feedback--warning feedback--inline" role="status">
                  {carriersError}
                </p>
              ) : null}
              {carriers.length === 0 ? (
                <p className="detail__empty">
                  No carriers are configured for this organization. An administrator can add one
                  below.
                </p>
              ) : (
                <div className="commands__assign">
                  <label className="field">
                    <span>Carrier</span>
                    <select
                      value={carrierId}
                      onChange={(event) => setCarrierId(event.target.value)}
                    >
                      <option value="">Select a carrier</option>
                      {carriers.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="btn btn--sm"
                    disabled={busy || !carrierId || carrierId === assignedCarrierId}
                    onClick={() => onAssignCarrier(carrierId, note)}
                  >
                    Assign carrier
                  </button>
                </div>
              )}

              {carrierAdmin ? (
                <details className="disclosure">
                  <summary>Add a carrier</summary>
                  <form className="carrier-form" onSubmit={handleCreateCarrier}>
                    <label className="field">
                      <span>Carrier name</span>
                      <input
                        value={carrierName}
                        maxLength={120}
                        onChange={(event) => setCarrierName(event.target.value)}
                        placeholder="Company name"
                        required
                      />
                    </label>
                    <button
                      type="submit"
                      className="btn btn--sm"
                      disabled={busy || carrierAdmin.creating || !carrierName.trim()}
                    >
                      {carrierAdmin.creating ? 'Adding…' : 'Add carrier'}
                    </button>
                  </form>
                  {carrierAdmin.error ? (
                    <p className="feedback feedback--error feedback--inline" role="alert">
                      {carrierAdmin.error}
                    </p>
                  ) : null}
                </details>
              ) : null}
            </div>

            <div className="detail__subsection">
              <h4 className="detail__subheading">Operational note</h4>
              <form className="note-form" onSubmit={handleAddNote}>
                <label className="field">
                  <span>Note</span>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={noteDraft}
                    onChange={(event) => setNoteDraft(event.target.value)}
                    placeholder="Record a handover, a delay reason or an instruction"
                  />
                </label>
                <div className="note-form__foot">
                  <span className="note-form__count">{noteDraft.length}/500</span>
                  <button
                    type="submit"
                    className="btn btn--sm"
                    disabled={busy || noteDraft.trim().length === 0}
                  >
                    Add note
                  </button>
                </div>
              </form>
            </div>

            {error ? (
              <p className="feedback feedback--error feedback--inline" role="alert">
                {error}
              </p>
            ) : null}
          </section>
        ) : null}
      </div>
    </aside>
  );
}
