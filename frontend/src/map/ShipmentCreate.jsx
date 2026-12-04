import { coordinateLabel } from './createDraft.js';
import { SIMULATION_DISABLED_HINT, modeOptions } from '../session/allowedModes.js';

export default function ShipmentCreate({
  draft,
  form,
  creating,
  error,
  notice = null,
  session,
  onStart,
  onCancel,
  onFormChange,
  onSubmit,
}) {
  const modes = modeOptions(session);
  const simulationAvailable = modes.some((option) => option.value === 'simulation');
  // "All modes" applies to filtering, not to creating one shipment.
  const createModes = modes.filter((option) => option.value !== '');

  if (!draft.active) {
    return (
      <section className="create">
        <button type="button" className="create__start" onClick={onStart}>
          New shipment — pick origin and destination on the map
        </button>
        {!simulationAvailable ? <p className="create__hint">{SIMULATION_DISABLED_HINT}</p> : null}
        {notice ? (
          <p className="feedback feedback--notice" role="status">
            {notice}
          </p>
        ) : null}
      </section>
    );
  }

  const ready = Boolean(draft.origin && draft.destination);

  return (
    <section className="create" aria-label="Create shipment">
      <div className="create__head">
        <p className="create__title">Create shipment</p>
        <button type="button" className="create__cancel" onClick={onCancel} disabled={creating}>
          Cancel
        </button>
      </div>

      {!ready ? (
        <div className="create__steps">
          <p className="create__hint">
            {draft.step === 'origin'
              ? 'Click the map to place the origin.'
              : 'Origin picked. Click the map to place the destination.'}
          </p>
          <div className="create__picked">
            <span className={draft.origin ? 'create__done' : 'create__pending'}>
              Origin: {draft.origin ? coordinateLabel(draft.origin.point) : 'not picked'}
            </span>
            <span className={draft.destination ? 'create__done' : 'create__pending'}>
              Destination:{' '}
              {draft.destination ? coordinateLabel(draft.destination.point) : 'not picked'}
            </span>
          </div>
        </div>
      ) : (
        <form className="create__form" onSubmit={onSubmit}>
          <p className="create__hint">
            Origin {coordinateLabel(draft.origin.point)} → destination{' '}
            {coordinateLabel(draft.destination.point)}. Route preview needs a routing provider,
            which is not configured.
          </p>
          <div className="create__fields">
            <label className="field">
              <span>Reference</span>
              <input
                value={form.reference}
                maxLength={64}
                onChange={(event) => onFormChange({ reference: event.target.value })}
                required
              />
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
              <span>Expected delivery (optional)</span>
              <input
                type="datetime-local"
                value={form.expectedDeliveryAt}
                onChange={(event) => onFormChange({ expectedDeliveryAt: event.target.value })}
              />
            </label>
          </div>
          <button type="submit" className="retry" disabled={creating}>
            {creating ? 'Creating…' : 'Create shipment'}
          </button>
        </form>
      )}

      {!simulationAvailable ? <p className="create__hint">{SIMULATION_DISABLED_HINT}</p> : null}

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
    </section>
  );
}
