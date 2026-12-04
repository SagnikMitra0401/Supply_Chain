import { freshnessLabel, locationTypeLabel, statusMeta } from './markers.js';

export default function ShipmentList({ shipments, selectedId, onSelect, emptyNote = null }) {
  return (
    <section className="list" aria-labelledby="shipments-heading">
      <h2 id="shipments-heading" className="list__heading">
        Shipments <span className="list__count">{shipments.length}</span>
      </h2>

      <ul className="list__items">
        {shipments.map((shipment) => {
          const meta = statusMeta(shipment.status);
          const selected = shipment.id === selectedId;

          return (
            <li key={shipment.id}>
              <button
                type="button"
                className={selected ? 'list__item list__item--selected' : 'list__item'}
                aria-pressed={selected}
                onClick={() => onSelect(shipment.id)}
              >
                <span className="list__row">
                  <span className="list__reference">{shipment.reference}</span>
                  <span className={`chip chip--${meta.tone}`}>{meta.label}</span>
                </span>
                <span className="list__meta">
                  {locationTypeLabel(shipment.currentLocation?.type)} ·{' '}
                  {freshnessLabel(shipment.currentLocation?.observedAt)}
                </span>
                {shipment.mode === 'simulation' ? (
                  <span className="chip chip--simulated">Simulated</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>

      {shipments.length === 0 && emptyNote ? <p className="detail__empty">{emptyNote}</p> : null}
    </section>
  );
}
