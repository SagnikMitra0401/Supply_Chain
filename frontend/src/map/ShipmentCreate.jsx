import { coordinateLabel, distanceKm, generateReference } from './createDraft.js';
import { SIMULATION_DISABLED_HINT, modeOptions } from '../session/allowedModes.js';

function placeValue(place) {
  if (!place?.point) return 'Not picked';
  return coordinateLabel(place.point);
}

export default function ShipmentCreate({
  draft,
  form,
  creating,
  error,
  notice = null,
  session,
  carriers = [],
  onCancel,
  onFormChange,
  onPickStep,
  onSubmit,
}) {
  const modes = modeOptions(session);
  const simulationAvailable = modes.some((option) => option.value === 'simulation');
  // "All modes" applies to filtering, not to creating one shipment.
  const createModes = modes.filter((option) => option.value !== '');
  const ready = Boolean(draft.origin && draft.destination);
  const routeKm = distanceKm(draft.origin?.point, draft.destination?.point);
  const carrier = carriers.find((entry) => entry.id === form.carrierId) ?? null;

  return (
    <section className="create" aria-label="Create shipment">
      <header className="create__head">
        <div>
          <p className="create__eyebrow">New shipment</p>
          <h2 className="create__title">Plan a route</h2>
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onCancel}
          disabled={creating}
        >
          Cancel
        </button>
      </header>

      <ol className="create__steps" aria-label="Creation progress">
        <li className={draft.origin && draft.destination ? 'step step--done' : 'step step--active'}>
          <span className="step__index" aria-hidden="true">
            1
          </span>
          <span className="step__label">Route</span>
        </li>
        <li className={ready ? 'step step--active' : 'step'}>
          <span className="step__index" aria-hidden="true">
            2
          </span>
          <span className="step__label">Details</span>
        </li>
        <li className="step">
          <span className="step__index" aria-hidden="true">
            3
          </span>
          <span className="step__label">Confirm</span>
        </li>
      </ol>

      <div className="create__scroll">
        <div className="create__route">
          <button
            type="button"
            className={draft.origin ? 'pick pick--set' : 'pick'}
            onClick={() => onPickStep?.('origin')}
          >
            <span className="pick__kicker">Origin</span>
            <span className="pick__value">{placeValue(draft.origin)}</span>
            <span className="pick__action">{draft.origin ? 'Change' : 'Pick on map'}</span>
          </button>
          <span className="create__route-line" aria-hidden="true" />
          <button
            type="button"
            className={draft.destination ? 'pick pick--set' : 'pick'}
            onClick={() => onPickStep?.('destination')}
          >
            <span className="pick__kicker">Destination</span>
            <span className="pick__value">{placeValue(draft.destination)}</span>
            <span className="pick__action">{draft.destination ? 'Change' : 'Pick on map'}</span>
          </button>
        </div>

        <p className="create__hint" role="status">
          {draft.step === 'origin'
            ? 'Click the map to place the origin.'
            : draft.step === 'destination'
              ? 'Origin set. Click the map to place the destination.'
              : 'Both points set. Click either point card to re-pick it.'}
        </p>

        {ready ? (
          <div className="create__preview" aria-label="Route preview">
            <div className="create__preview-head">
              <span className="create__preview-node" aria-hidden="true" />
              <span className="create__preview-line" aria-hidden="true" />
              <span className="create__preview-node create__preview-node--end" aria-hidden="true" />
            </div>
            <p className="create__preview-meta">
              {routeKm !== null ? `${routeKm.toLocaleString()} km direct` : 'Distance unavailable'}
              <span> · no routing service configured; a straight connector is shown</span>
            </p>
          </div>
        ) : null}

        {ready ? (
          <form className="create__form" onSubmit={onSubmit}>
            <div className="create__grid">
              <label className="field field--wide">
                <span>Reference</span>
                <span className="field__inline">
                  <input
                    value={form.reference}
                    maxLength={64}
                    onChange={(event) => onFormChange({ reference: event.target.value })}
                    placeholder="SHIP-2026-001"
                    required
                  />
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => onFormChange({ reference: generateReference() })}
                  >
                    Generate
                  </button>
                </span>
              </label>

              <label className="field">
                <span>Mode</span>
                <select
                  value={form.mode}
                  onChange={(event) => onFormChange({ mode: event.target.value })}
                >
                  {createModes.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.value === 'simulation' ? 'Simulation' : option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Carrier (optional)</span>
                <select
                  value={form.carrierId ?? ''}
                  onChange={(event) => onFormChange({ carrierId: event.target.value })}
                >
                  <option value="">Unassigned</option>
                  {carriers.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field field--wide">
                <span>Expected delivery (optional)</span>
                <input
                  type="datetime-local"
                  value={form.expectedDeliveryAt}
                  onChange={(event) => onFormChange({ expectedDeliveryAt: event.target.value })}
                />
              </label>
            </div>

            <dl className="create__review" aria-label="Review">
              <div>
                <dt>Reference</dt>
                <dd>{form.reference || 'Not set'}</dd>
              </div>
              <div>
                <dt>Mode</dt>
                <dd>{form.mode === 'simulation' ? 'Simulation' : 'Live'}</dd>
              </div>
              <div>
                <dt>Carrier</dt>
                <dd>{carrier ? carrier.name : 'Unassigned'}</dd>
              </div>
              <div>
                <dt>Route</dt>
                <dd>
                  {placeValue(draft.origin)} → {placeValue(draft.destination)}
                </dd>
              </div>
            </dl>

            {form.mode === 'simulation' ? (
              <p className="create__sim" role="status">
                Simulation is isolated: this record is excluded from live lists and live analytics
                unless the mode filter asks for simulation.
              </p>
            ) : null}

            {!simulationAvailable ? (
              <p className="create__hint">{SIMULATION_DISABLED_HINT}</p>
            ) : null}

            <button type="submit" className="btn btn--primary create__submit" disabled={creating}>
              {creating ? 'Creating…' : 'Create shipment'}
            </button>
          </form>
        ) : null}

        {error ? (
          <p className="feedback feedback--error" role="alert">
            {error}
          </p>
        ) : null}

        {!error && notice ? (
          <p className="feedback feedback--notice" role="status">
            {notice}
          </p>
        ) : null}

        <p className="create__foot">
          Origin and destination are picked on the map. Coordinates are stored exactly as picked;
          the backend validates the reference, mode and carrier.
        </p>
      </div>
    </section>
  );
}
