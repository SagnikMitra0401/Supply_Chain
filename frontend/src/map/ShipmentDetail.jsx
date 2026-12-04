import { useEffect, useState } from 'react';
import { freshnessLabel, locationTypeLabel, modeLabel, statusMeta } from './markers.js';
import AuditTrail from './AuditTrail.jsx';
import Timeline from './Timeline.jsx';

const EMPTY_AUDIT = { entries: [], loading: false, error: null };

export default function ShipmentDetail({
  shipment,
  events = [],
  eventsLoading = false,
  eventsError = null,
  audit = EMPTY_AUDIT,
  canReadAudit = false,
  carriers = [],
  carriersError = null,
  carrierAdmin = null,
  canUpdate = false,
  busy = false,
  error = null,
  onStatusChange,
  onAssignCarrier,
}) {
  const [note, setNote] = useState('');
  const [carrierId, setCarrierId] = useState('');
  const [carrierName, setCarrierName] = useState('');

  const shipmentId = shipment?.id ?? null;
  const assignedCarrierId = shipment?.carrierId ?? '';

  useEffect(() => {
    setNote('');
    setCarrierName('');
  }, [shipmentId]);

  useEffect(() => {
    setCarrierId(assignedCarrierId);
  }, [assignedCarrierId]);

  if (!shipment) {
    return (
      <aside className="detail" aria-label="Shipment detail">
        <h2 className="detail__title">Shipment detail</h2>
        <p className="detail__empty">Select a shipment on the map or in the list.</p>
      </aside>
    );
  }

  const meta = statusMeta(shipment.status);
  const carrier = carriers.find((entry) => entry.id === shipment.carrierId) ?? null;
  const nextStatuses = shipment.allowedNextStatuses ?? [];

  const handleCreateCarrier = async (event) => {
    event.preventDefault();
    if (!carrierAdmin) return;

    const created = await carrierAdmin.onCreate(carrierName.trim());
    if (created) setCarrierName('');
  };

  return (
    <aside className="detail" aria-label="Shipment detail">
      <h2 className="detail__title">Shipment detail</h2>
      <p className="detail__reference">{shipment.reference}</p>

      <dl className="detail__facts">
        <div>
          <dt>Status</dt>
          <dd>
            <span className={`chip chip--${meta.tone}`}>{meta.label}</span>
          </dd>
        </div>
        <div>
          <dt>Mode</dt>
          <dd>{modeLabel(shipment.mode)}</dd>
        </div>
        <div>
          <dt>Carrier</dt>
          <dd>
            {carrier
              ? carrier.name
              : shipment.carrierId
                ? 'Assigned carrier is unavailable'
                : 'Not assigned'}
          </dd>
        </div>
        <div>
          <dt>Origin</dt>
          <dd>{shipment.origin.label}</dd>
        </div>
        <div>
          <dt>Destination</dt>
          <dd>{shipment.destination.label}</dd>
        </div>
        {shipment.expectedDeliveryAt ? (
          <div>
            <dt>Expected delivery</dt>
            <dd>{new Date(shipment.expectedDeliveryAt).toLocaleString()}</dd>
          </div>
        ) : null}
        {shipment.deliveredAt ? (
          <div>
            <dt>Delivered</dt>
            <dd>{new Date(shipment.deliveredAt).toLocaleString()}</dd>
          </div>
        ) : null}
        <div>
          <dt>Last known location</dt>
          <dd>{locationTypeLabel(shipment.currentLocation?.type)}</dd>
        </div>
        <div>
          <dt>Freshness</dt>
          <dd>{freshnessLabel(shipment.currentLocation?.observedAt)}</dd>
        </div>
        {shipment.currentLocation?.point ? (
          <div>
            <dt>Coordinates</dt>
            <dd>
              {shipment.currentLocation.point[1].toFixed(4)},{' '}
              {shipment.currentLocation.point[0].toFixed(4)}
            </dd>
          </div>
        ) : null}
      </dl>

      {!shipment.currentLocation?.point ? (
        <p className="detail__note">
          No current location has been reported for this shipment, so only its origin and
          destination are plotted.
        </p>
      ) : null}

      <Timeline
        events={events}
        loading={eventsLoading}
        error={eventsError}
        emptyNote="No lifecycle events have been recorded yet."
      />

      {canReadAudit ? (
        <AuditTrail entries={audit.entries} loading={audit.loading} error={audit.error} />
      ) : null}

      {canUpdate ? (
        <section className="commands" aria-labelledby="commands-heading">
          <h3 id="commands-heading" className="detail__section">
            Advance status
          </h3>

          {nextStatuses.length === 0 ? (
            <p className="detail__empty">
              No further status changes are available for this shipment.
            </p>
          ) : (
            <div className="commands__buttons">
              {nextStatuses.map((status) => {
                const target = statusMeta(status);

                return (
                  <button
                    key={status}
                    type="button"
                    className={`command command--${target.tone}`}
                    disabled={busy}
                    onClick={() => onStatusChange(status, note)}
                  >
                    {target.label}
                  </button>
                );
              })}
            </div>
          )}

          <label className="field">
            <span>Note (optional)</span>
            <input
              value={note}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Reason recorded on the timeline"
            />
          </label>

          <h3 className="detail__section">Assign carrier</h3>

          {carriersError ? (
            <p className="feedback feedback--error feedback--inline" role="alert">
              {carriersError}
            </p>
          ) : carriers.length === 0 ? (
            <p className="detail__empty">No carriers exist in this organization yet.</p>
          ) : (
            <div className="commands__assign">
              <label className="field">
                <span>Carrier</span>
                <select
                  value={carrierId}
                  onChange={(event) => setCarrierId(event.target.value)}
                  disabled={busy}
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
                className="command"
                disabled={busy || !carrierId}
                onClick={() => onAssignCarrier(carrierId, note)}
              >
                Assign carrier
              </button>
            </div>
          )}

          {carrierAdmin ? (
            <form className="commands__assign" onSubmit={handleCreateCarrier}>
              <label className="field">
                <span>New carrier</span>
                <input
                  value={carrierName}
                  maxLength={120}
                  onChange={(event) => setCarrierName(event.target.value)}
                  placeholder="Carrier name"
                  required
                />
              </label>
              <button
                type="submit"
                className="command"
                disabled={busy || carrierAdmin.creating || !carrierName.trim()}
              >
                {carrierAdmin.creating ? 'Adding…' : 'Add carrier'}
              </button>
            </form>
          ) : null}

          {carrierAdmin?.error ? (
            <p className="feedback feedback--error feedback--inline" role="alert">
              {carrierAdmin.error}
            </p>
          ) : null}

          {error ? (
            <p className="feedback feedback--error feedback--inline" role="alert">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}
    </aside>
  );
}
