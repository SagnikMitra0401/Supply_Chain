import { actorLabel, auditSummary } from './timeline.js';

export default function AuditTrail({ entries, loading, error }) {
  return (
    <section className="timeline" aria-labelledby="audit-heading">
      <h3 id="audit-heading" className="detail__section">
        Audit trail
      </h3>

      {loading ? <p className="detail__empty">Loading audit records…</p> : null}
      {error ? (
        <p className="feedback feedback--error feedback--inline" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && !error && entries.length === 0 ? (
        <p className="detail__empty">No audit records for this shipment.</p>
      ) : null}

      <ol className="timeline__items">
        {entries.map((entry) => (
          <li key={entry.id} className="timeline__item">
            <p className="timeline__summary">{auditSummary(entry)}</p>
            <p className="timeline__meta">
              {formatTime(entry.occurredAt)} · {actorLabel(entry)}
            </p>
            {entry.reason ? <p className="timeline__note">{entry.reason}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function formatTime(value) {
  if (!value) return 'Time not recorded';

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Time not recorded' : date.toLocaleString();
}
