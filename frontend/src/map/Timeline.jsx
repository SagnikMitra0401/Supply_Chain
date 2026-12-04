import { actorLabel, eventSummary } from './timeline.js';

export default function Timeline({ events, loading, error, emptyNote }) {
  return (
    <section className="timeline" aria-labelledby="timeline-heading">
      <h3 id="timeline-heading" className="detail__section">
        Lifecycle timeline
      </h3>

      {loading ? <p className="detail__empty">Loading timeline…</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
      {!loading && !error && events.length === 0 ? (
        <p className="detail__empty">{emptyNote}</p>
      ) : null}

      <ol className="timeline__items">
        {events.map((event) => (
          <li key={event.id} className="timeline__item">
            <p className="timeline__summary">{eventSummary(event)}</p>
            <p className="timeline__meta">
              {formatTime(event.occurredAt)} · {actorLabel(event)}
            </p>
            {event.note ? <p className="timeline__note">{event.note}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function formatTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Time unknown' : date.toLocaleString();
}
