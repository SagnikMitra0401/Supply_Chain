import { useEffect, useState } from 'react';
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

const SKELETON_HEIGHTS = [38, 62, 45, 80, 54, 70, 33];

export default function AnalyticsPanel({
  overview,
  throughput,
  network = null,
  loading,
  refreshing,
  error,
  days,
  mode,
  timeZone,
  onRangeChange,
  onRefresh,
}) {
  const [open, setOpen] = useState(false);
  const rows = statusRows(overview);
  const total = overview?.total ?? 0;
  const peak = throughputPeak(throughput);
  const generatedAt = overview?.generatedAt ?? null;
  const stale = generatedAt ? isStale(generatedAt) : false;
  const empty = !loading && !error && total === 0;
  const hasData = Boolean(overview || throughput);
  const overviewPipeline = overview?.pipeline ?? 'shipmentCountsByStatus';
  const throughputPipeline = throughput?.pipeline ?? 'shipmentThroughputByDay';
  const networkPipeline = network?.pipeline ?? 'hubToHubVolumeByPair';
  const pairs = network?.pairs ?? [];

  useEffect(() => {
    if (!open) return undefined;

    const handleKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKey);

    return () => window.removeEventListener('keydown', handleKey);
  }, [open]);

  return (
    <section
      className={stale ? 'analytics analytics--stale' : 'analytics'}
      aria-labelledby="analytics-heading"
    >
      <div className="analytics__strip">
        <div className="analytics__ident">
          <h2 id="analytics-heading" className="analytics__title">
            Analytics
          </h2>
          <span className="analytics__mode">{modeLabel(mode)}</span>
        </div>

        <dl className="analytics__kpis">
          <div>
            <dt>Total</dt>
            <dd>{loading && !hasData ? '—' : total}</dd>
          </div>
          <div>
            <dt>Delivered</dt>
            <dd>{loading && !hasData ? '—' : statusCount(overview, 'delivered')}</dd>
          </div>
          <div>
            <dt>Delayed</dt>
            <dd>{loading && !hasData ? '—' : statusCount(overview, 'delayed')}</dd>
          </div>
          <div>
            <dt>Exceptions</dt>
            <dd>{loading && !hasData ? '—' : statusCount(overview, 'exception')}</dd>
          </div>
        </dl>

        <p className="analytics__meta">
          <span>
            {days} days · {timeZone}
            {overview?.window ? ` · ${windowLabel(overview.window, timeZone)}` : ''}
          </span>
          <span className="analytics__updated">
            {generatedAt ? updatedLabel(generatedAt) : 'Not loaded yet'}
            {stale ? ' · stale' : ''}
          </span>
          <span className="analytics__pipelines" title="Aggregation pipelines behind these numbers">
            {overviewPipeline} · {throughputPipeline} · {networkPipeline}
          </span>
        </p>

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

          <button
            type="button"
            className="analytics__collapse"
            aria-expanded={open}
            aria-controls="analytics-body"
            onClick={() => setOpen((previous) => !previous)}
          >
            {open ? 'Hide charts' : 'Show charts'}
          </button>
        </div>
      </div>

      {error ? (
        <span className="analytics__flag analytics__flag--error" role="status">
          {error}
          {hasData ? ' Showing last known values.' : ''}
        </span>
      ) : null}

      {stale && hasData ? (
        <span className="analytics__flag analytics__flag--stale">
          Numbers are from an earlier fetch.
        </span>
      ) : null}

      {open ? (
        <div id="analytics-body" className="analytics__body analytics__body--drawer">
          {loading ? (
            <div className="analytics__skeleton" aria-label="Loading charts">
              {SKELETON_HEIGHTS.map((height, index) => (
                <span key={index} style={{ height: `${height}%` }} />
              ))}
            </div>
          ) : null}

          {!loading && !hasData ? (
            <p className="analytics__empty">Charts load after the first shipment fetch.</p>
          ) : null}

          {!loading && hasData ? (
            <>
              <div className="analytics__drawer-head">
                <p className="analytics__drawer-title">Operational insight</p>
                <p className="analytics__drawer-meta">
                  {modeLabel(mode)} data · {days}-day window · {timeZone}
                  {stale ? ' · stale' : ''}
                </p>
              </div>

              <div className="analytics__charts">
                <figure className="analytics__chart">
                  <figcaption className="analytics__caption">
                    <span>Where are shipments sitting?</span>
                    <span className="analytics__pipeline">{overviewPipeline}</span>
                  </figcaption>

                  {rows.length === 0 ? (
                    <p className="analytics__empty">No shipments in this range.</p>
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
                  <table className="visually-hidden">
                    <caption>Status distribution counts</caption>
                    <thead>
                      <tr>
                        <th scope="col">Status</th>
                        <th scope="col">Count</th>
                        <th scope="col">Share</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.status}>
                          <td>{row.label}</td>
                          <td>{row.count}</td>
                          <td>{shareLabel(row.share)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </figure>

                <figure className="analytics__chart">
                  <figcaption className="analytics__caption">
                    <span>How much work entered the network?</span>
                    <span className="analytics__pipeline">{throughputPipeline}</span>
                  </figcaption>

                  {total === 0 ? (
                    <p className="analytics__empty">No shipments in this range.</p>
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
                      <table className="visually-hidden">
                        <caption>Shipments created per day</caption>
                        <thead>
                          <tr>
                            <th scope="col">Day</th>
                            <th scope="col">Shipments</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(throughput?.days ?? []).map((day) => (
                            <tr key={day.date}>
                              <td>{dayLabel(day.date)}</td>
                              <td>{day.count}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </>
                  )}
                </figure>

                <figure className="analytics__chart">
                  <figcaption className="analytics__caption">
                    <span>How much stock moves between hubs?</span>
                    <span className="analytics__pipeline">{networkPipeline}</span>
                  </figcaption>

                  {pairs.length === 0 ? (
                    <p className="analytics__empty">No hub-to-hub transfers in this range.</p>
                  ) : (
                    <ul className="analytics__status-list">
                      {pairs.map((pair) => (
                        <li
                          key={`${pair.fromHubId}-${pair.toHubId}`}
                          className="analytics__status-row"
                        >
                          <span className="analytics__status-label">
                            {pair.fromHubName ?? 'Unknown hub'} →{' '}
                            {pair.toHubName ?? 'Unknown hub'}
                          </span>
                          <span className="analytics__status-count">{pair.count}</span>
                          <span className="analytics__status-share">{pair.units} units</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className="analytics__axis">
                    Coverage: {network?.coverage?.hubsWithoutZone ?? 0} hub(s) without a zone ·{' '}
                    {network?.coverage?.zonesWithoutMajor ?? 0} zone(s) without a major
                  </p>
                </figure>
              </div>

              {empty ? (
                <p className="analytics__empty">
                  No shipments in this range. Charts exclude simulation unless the mode filter
                  selects it.
                </p>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
