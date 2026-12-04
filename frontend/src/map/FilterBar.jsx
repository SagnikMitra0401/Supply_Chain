import { statusMeta } from './markers.js';
import { TIME_WINDOWS, activeFilterCount } from './filterQuery.js';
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
      <div className="filters__row">
        <label className="field">
          <span>Status</span>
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

        <label className="field">
          <span>Carrier</span>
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

        <label className="field">
          <span>Mode</span>
          <select value={filters.mode} onChange={(event) => onChange({ mode: event.target.value })}>
            {modes.map((option) => (
              <option key={option.value || 'all'} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Updated</span>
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

        <label className="field filters__search">
          <span>Reference search</span>
          <input
            value={search}
            maxLength={64}
            placeholder="AB-12"
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>

        <button type="button" className="retry" onClick={onClear} disabled={count === 0}>
          Clear filters
        </button>
      </div>

      {!simulationAvailable ? <p className="filters__hint">{SIMULATION_DISABLED_HINT}</p> : null}

      <p className="filters__summary">
        {matchingCount} matching · {viewCount} in view
        {count > 0 ? ` · ${count} filter${count === 1 ? '' : 's'} active` : ''}
      </p>
    </section>
  );
}
