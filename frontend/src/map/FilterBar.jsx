import { statusMeta } from './markers.js';
import { TIME_WINDOWS, FRESHNESS_OPTIONS, activeFilterCount, DEFAULT_MODE } from './filterQuery.js';
import { SIMULATION_DISABLED_HINT, modeOptions } from '../session/allowedModes.js';

const STATUSES = ['created', 'in_transit', 'delayed', 'exception', 'delivered', 'cancelled'];

export default function FilterBar({
  filters,
  search,
  carriers,
  matchingCount,
  viewCount,
  session,
  onChange,
  onSearchChange,
  onClear,
}) {
  const count = activeFilterCount(filters);
  const modes = modeOptions(session);
  const simulationAvailable = modes.some((option) => option.value === 'simulation');

  return (
    <section className="filters" aria-label="Shipment filters">
      <div className="search">
        <svg
          className="search__icon"
          viewBox="0 0 16 16"
          width="13"
          height="13"
          fill="none"
          stroke="currentColor"
          aria-hidden="true"
        >
          <circle cx="7" cy="7" r="4.2" strokeWidth="1.4" />
          <path d="m10.2 10.2 3.3 3.3" strokeWidth="1.4" />
        </svg>
        <input
          type="search"
          aria-label="Reference search"
          value={search}
          maxLength={64}
          placeholder="Search shipment reference"
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </div>

      <div className="filters__group">
        <label className="ctl" data-active={Boolean(filters.status)}>
          <span className="ctl__label">Status</span>
          <select
            value={filters.status}
            onChange={(event) => onChange({ status: event.target.value })}
          >
            <option value="">All statuses</option>
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusMeta(status).label}
              </option>
            ))}
          </select>
        </label>

        <label className="ctl" data-active={Boolean(filters.carrierId)}>
          <span className="ctl__label">Carrier</span>
          <select
            value={filters.carrierId}
            onChange={(event) => onChange({ carrierId: event.target.value })}
          >
            <option value="">All carriers</option>
            {carriers.map((carrier) => (
              <option key={carrier.id} value={carrier.id}>
                {carrier.name}
              </option>
            ))}
          </select>
        </label>

        <label className="ctl" data-active={filters.mode !== DEFAULT_MODE}>
          <span className="ctl__label">Mode</span>
          <select value={filters.mode} onChange={(event) => onChange({ mode: event.target.value })}>
            {modes.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="ctl" data-active={filters.window !== 'all'}>
          <span className="ctl__label">Updated</span>
          <select
            value={filters.window}
            onChange={(event) => onChange({ window: event.target.value })}
          >
            {TIME_WINDOWS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="ctl" data-active={Boolean(filters.freshness)}>
          <span className="ctl__label">Freshness</span>
          <select
            value={filters.freshness}
            onChange={(event) => onChange({ freshness: event.target.value })}
          >
            {FRESHNESS_OPTIONS.map((option) => (
              <option key={option.value || 'any'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="filters__result">
        <p className="filters__counts">
          <strong>{matchingCount}</strong> matched
          <span className="filters__sep" aria-hidden="true">
            ·
          </span>
          <strong>{viewCount}</strong> in view
        </p>
        {count > 0 ? <span className="filters__active">{count} active</span> : null}
      </div>

      <button
        type="button"
        className="btn btn--ghost btn--sm filters__clear"
        onClick={onClear}
        disabled={count === 0}
      >
        Clear filters
      </button>

      {!simulationAvailable ? <p className="filters__hint">{SIMULATION_DISABLED_HINT}</p> : null}
    </section>
  );
}
