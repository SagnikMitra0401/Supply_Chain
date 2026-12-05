import { actorLabel, eventSummary, receivedLabel, sourceLabel } from './timeline.js';
import { locationTypeLabel } from './markers.js';

export default function Timeline({ events, loading, error, emptyNote }) {
  return (
    <section className="timeline" aria-labelledby="timeline-heading">
      <h3 id="timeline-heading" className="detail__section">
        Lifecycle timeline
        <span className="detail__section-count">{events.length}</span>
      </h3>

      {loading ? <p className="detail__empty">Loading timeline…</p> : null}
      {error ? (
        <p className="feedback feedback--error feedback--inline" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && !error && events.length === 0 ? (
        <p className="detail__empty">{emptyNote}</p>
      ) : null}

      <ol className="timeline__items">
        {events.map((event) => (
          <li key={event.id} className="timeline__item">
            <span className="timeline__marker" aria-hidden="true" />
            <div className="timeline__content">
              <p className="timeline__summary">{eventSummary(event)}</p>
              <p className="timeline__meta">
                <time dateTime={event.occurredAt ?? undefined}>{formatTime(event.occurredAt)}</time>
                {' · '}
                {actorLabel(event)}
                {sourceLabel(event) !== actorLabel(event) ? ` · ${sourceLabel(event)}` : ''}
              </p>
              {receivedLabel(event) ? (
                <p className="timeline__meta timeline__meta--received">{receivedLabel(event)}</p>
              ) : null}
              {event.location?.point ? (
                <p className="timeline__meta">
                  {event.location.type
                    ? `${locationTypeLabel(event.location.type)} location`
                    : 'Location recorded'}
                </p>
              ) : null}
              {event.note ? <p className="timeline__note">{event.note}</p> : null}
            </div>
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
