import { useEffect, useRef, useState } from 'react';
import { formatUpdatedFull } from './listFormat.js';
import { freshnessLabel, locationTypeLabel, statusMeta } from './markers.js';
import { coordinateLabel } from './createDraft.js';
import { exceptionAgeLabel, exceptionStateLabel, exceptionTone } from './exceptions.js';

// The API exposes actor ids, not names, and there is no client-side user
// directory. Print the operator/system vocabulary the timeline already uses
// rather than an unreadable ObjectId (DESIGN_SYSTEM §9.1).
function actorLabel(id) {
  return id ? 'Operator' : 'Not recorded';
}

function contextLine(shipment) {
  const status = statusMeta(shipment.status).label;
  const location = shipment.currentLocation?.point;
  const position = location ? coordinateLabel(location) : 'No position reported';
  const source = locationTypeLabel(shipment.currentLocation?.type);
  const freshness = freshnessLabel(shipment.currentLocation?.observedAt);

  return `${status} · ${position} · ${source} · ${freshness}`;
}

export default function ExceptionPanel({
  shipment,
  canAcknowledge = false,
  canResolve = false,
  busy = false,
  onAcknowledge,
  onResolve,
  error = null,
}) {
  const [ackNote, setAckNote] = useState('');
  const [resolveReason, setResolveReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const reasonRef = useRef(null);

  // The confirmation is a deliberate second step. Move focus to the required
  // reason when it opens (never on mount) and let Escape cancel. Focus goes to
  // the reason, not the confirm button, because the button starts disabled —
  // a disabled control cannot receive focus, so focusing it would strand the
  // keyboard user at the top of the panel.
  useEffect(() => {
    if (confirming) reasonRef.current?.focus();
  }, [confirming]);

  const exception = shipment?.exception ?? null;
  if (!exception) return null;

  const state = exception.state;
  const tone = exceptionTone(state);
  const stateLabel = exceptionStateLabel(state);
  const showAcknowledge = canAcknowledge && state === 'open';
  const showResolve = canResolve && (state === 'open' || state === 'acknowledged');
  const hasActions = showAcknowledge || showResolve;
  const reasonReady = resolveReason.trim().length > 0;

  const permissionNote =
    !showAcknowledge && !showResolve && state !== 'resolved'
      ? canAcknowledge
        ? 'Your role can acknowledge this exception; resolution requires an operations manager.'
        : 'Your role can inspect this exception but not acknowledge or resolve it.'
      : null;

  const handleAcknowledge = async (event) => {
    event.preventDefault();
    if (!onAcknowledge || busy) return;

    const saved = await onAcknowledge(ackNote.trim());
    if (saved) setAckNote('');
  };

  const cancelResolve = () => {
    setConfirming(false);
    setResolveReason('');
  };

  const handleResolve = async (event) => {
    event.preventDefault();
    if (!onResolve || busy || !reasonReady) return;

    const saved = await onResolve(resolveReason.trim());
    if (saved) {
      setResolveReason('');
      setConfirming(false);
    }
  };

  return (
    <section className="detail__block exception" aria-labelledby="exception-heading">
      <h3 id="exception-heading" className="detail__section">
        Exception
        <span className={`chip chip--${tone}`}>{stateLabel}</span>
      </h3>

      <p className="exception__context">{contextLine(shipment)}</p>

      <dl className="facts">
        <div className="facts__row">
          <dt>State</dt>
          <dd>{stateLabel}</dd>
        </div>
        <div className="facts__row">
          <dt>Opened</dt>
          <dd>
            {formatUpdatedFull(exception.openedAt)}
            <span className="exception__age">
              {' · '}
              {exceptionAgeLabel(exception.openedAt, exception.resolvedAt)}
            </span>
          </dd>
        </div>
        <div className="facts__row">
          <dt>Opened by</dt>
          <dd>{actorLabel(exception.openedBy)}</dd>
        </div>
        <div className="facts__row">
          <dt>Acknowledged</dt>
          <dd>
            {exception.acknowledgedAt
              ? formatUpdatedFull(exception.acknowledgedAt)
              : 'Not acknowledged'}
          </dd>
        </div>
        <div className="facts__row">
          <dt>Acknowledged by</dt>
          <dd>
            {exception.acknowledgedBy ? actorLabel(exception.acknowledgedBy) : 'Not recorded'}
          </dd>
        </div>
        <div className="facts__row">
          <dt>Resolved</dt>
          <dd>{exception.resolvedAt ? formatUpdatedFull(exception.resolvedAt) : 'Not resolved'}</dd>
        </div>
        <div className="facts__row">
          <dt>Resolved by</dt>
          <dd>{exception.resolvedBy ? actorLabel(exception.resolvedBy) : 'Not recorded'}</dd>
        </div>
      </dl>

      {state === 'resolved' ? (
        <p className="exception__resolution">
          <span className="exception__resolution-label">Resolution note</span>
          {exception.resolutionNote || 'No resolution note was recorded.'}
        </p>
      ) : null}

      {showAcknowledge ? (
        <form className="exception__form" onSubmit={handleAcknowledge}>
          <label className="field">
            <span>Acknowledgement note (optional)</span>
            <input
              value={ackNote}
              maxLength={500}
              disabled={busy}
              onChange={(event) => setAckNote(event.target.value)}
              placeholder="Who is handling it and what happens next"
            />
          </label>
          <button type="submit" className="btn btn--sm" disabled={busy}>
            Acknowledge exception
          </button>
        </form>
      ) : null}

      {showResolve && !confirming ? (
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          Resolve exception
        </button>
      ) : null}

      {showResolve && confirming ? (
        <form
          className="exception__form exception__form--resolve"
          onSubmit={handleResolve}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              cancelResolve();
            }
          }}
        >
          <p className="exception__confirm-text">
            Resolve this exception? The resolution reason is recorded permanently. The shipment
            status is unchanged.
          </p>
          <label className="field">
            <span>Resolution reason (required)</span>
            <textarea
              ref={reasonRef}
              rows={3}
              maxLength={500}
              required
              disabled={busy}
              value={resolveReason}
              onChange={(event) => setResolveReason(event.target.value)}
              placeholder="What was wrong and what fixed it"
            />
          </label>
          <div className="exception__foot">
            <span className="exception__count">{resolveReason.length}/500</span>
            <div className="exception__confirm-actions">
              <button type="submit" className="command" disabled={busy || !reasonReady}>
                Confirm resolve
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={busy}
                onClick={cancelResolve}
              >
                Keep exception open
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {permissionNote ? <p className="commands__hint">{permissionNote}</p> : null}

      {hasActions ? (
        <p className="commands__hint">
          Acknowledge and resolve are recorded in the shipment audit trail. Resolving closes this
          exception record; it does not change the shipment status.
        </p>
      ) : null}

      {error ? (
        <p className="feedback feedback--error feedback--inline" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
