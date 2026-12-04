import { coordinateLabel } from './createDraft.js';

export default function ShipmentCreate({
  draft,
  form,
  creating,
  error,
  notice = null,
  onStart,
  onCancel,
  onFormChange,
  onSubmit,
}) {
  if (!draft.active) {
    return (
      <section className="create">
        <button type="button" className="create__start" onClick={onStart}>
          New shipment — pick origin and destination on the map
        </button>
        {notice ? (
          <p className="banner banner--notice" role="status">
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
                <option value="simulation">Simulation</option>
                <option value="live">Live</option>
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

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {!error && notice ? (
        <p className="banner banner--notice" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
