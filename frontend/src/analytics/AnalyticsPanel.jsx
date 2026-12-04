import {
  ANALYTICS_RANGES,
  barHeight,
  dayLabel,
  isStale,
  modeLabel,
  shareLabel,
  statusCount,
  statusRows,
  throughputPeak,
  updatedLabel,
  windowLabel,
} from './analytics.js';

export default function AnalyticsPanel({
  overview,
  throughput,
  loading,
  refreshing,
  error,
  days,
  mode,
  timeZone,
  onRangeChange,
  onRefresh,
}) {
  const rows = statusRows(overview);
  const total = overview?.total ?? 0;
  const peak = throughputPeak(throughput);
  const generatedAt = overview?.generatedAt ?? null;
  const stale = generatedAt ? isStale(generatedAt) : false;
  const empty = !loading && !error && total === 0;

  return (
    <section className="analytics" aria-labelledby="analytics-heading">
      <header className="analytics__head">
        <div>
          <h2 id="analytics-heading" className="analytics__title">
            Analytics
          </h2>
          <p className="analytics__meta">
            {days} days · {timeZone} · {modeLabel(mode)}
            {overview?.window ? ` · ${windowLabel(overview.window, timeZone)}` : ''}
            {generatedAt ? ` · ${updatedLabel(generatedAt)}` : ''}
            {stale ? ' · stale' : ''}
          </p>
        </div>

        <div className="analytics__controls">
          {ANALYTICS_RANGES.map((option) => (
            <button
              key={option.days}
              type="button"
              className="analytics__range"
              aria-pressed={option.days === days}
              disabled={loading}
              onClick={() => onRangeChange(option.days)}
            >
              {option.label}
            </button>
          ))}

          <button
            type="button"
            className="analytics__refresh"
            disabled={loading || refreshing}
            onClick={onRefresh}
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {loading ? <p className="analytics__empty">Loading charts…</p> : null}
      {error ? <p className="form-error">{error}</p> : null}

      {!loading && !error ? (
        <>
          <dl className="analytics__kpis">
            <div>
              <dt>Total</dt>
              <dd>{total}</dd>
            </div>
            <div>
              <dt>Delivered</dt>
              <dd>{statusCount(overview, 'delivered')}</dd>
            </div>
            <div>
              <dt>Delayed</dt>
              <dd>{statusCount(overview, 'delayed')}</dd>
            </div>
            <div>
              <dt>Exceptions</dt>
              <dd>{statusCount(overview, 'exception')}</dd>
            </div>
          </dl>

          <div className="analytics__charts">
            <figure className="analytics__chart">
              <figcaption className="analytics__caption">
                Status distribution
                <span className="analytics__pipeline">{overview?.pipeline}</span>
              </figcaption>

              {rows.length === 0 ? (
                <p className="analytics__empty">No live shipments in this range.</p>
              ) : (
                <ul className="analytics__status-list">
                  {rows.map((row) => (
                    <li key={row.status} className="analytics__status-row">
                      <span className={`dot tone-${row.tone}`} aria-hidden="true" />
                      <span className="analytics__status-label">{row.label}</span>
                      <span className="analytics__status-count">{row.count}</span>
                      <span className="analytics__status-track" aria-hidden="true">
                        <span
                          className={`analytics__status-fill tone-${row.tone}`}
                          style={{ width: shareLabel(row.share) }}
                        />
                      </span>
                      <span className="analytics__status-share">{shareLabel(row.share)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </figure>

            <figure className="analytics__chart">
              <figcaption className="analytics__caption">
                Shipments created per day
                <span className="analytics__pipeline">{throughput?.pipeline}</span>
              </figcaption>

              {total === 0 ? (
                <p className="analytics__empty">No live shipments in this range.</p>
              ) : (
                <>
                  <ol className="analytics__days" aria-label="Shipments created per day">
                    {(throughput?.days ?? []).map((day) => (
                      <li
                        key={day.date}
                        className="analytics__day"
                        title={`${dayLabel(day.date)} · ${day.count} shipments`}
                        aria-label={`${dayLabel(day.date)}: ${day.count} shipments`}
                      >
                        <span
                          className="analytics__bar"
                          style={{ height: `${barHeight(day.count, peak)}%` }}
                        />
                      </li>
                    ))}
                  </ol>
                  <p className="analytics__axis">
                    {throughput?.days?.length
                      ? `${dayLabel(throughput.days[0].date)} – ${dayLabel(
                          throughput.days[throughput.days.length - 1].date,
                        )} · peak ${peak} per day`
                      : 'No days in range'}
                  </p>
                </>
              )}
            </figure>
          </div>

          {empty ? (
            <p className="analytics__empty">
              No live shipments in this range. Charts exclude simulation unless you filter for it.
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
