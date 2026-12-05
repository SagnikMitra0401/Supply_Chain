import { useEffect, useRef, useState } from 'react';
import {
  freshnessLabel,
  freshnessState,
  locationTypeLabel,
  locationTypeShort,
  modeLabel,
  statusGlyph,
  statusMeta,
} from './markers.js';
import { ariaSortFor } from './sort.js';
import { formatFreshnessCompact, formatUpdatedCompact, formatUpdatedFull } from './listFormat.js';

// Column plan. Reference is deliberately the widest: it is the value an
// operator scans by. Widths are per state and always sum to 100%
// (MAP_UX.md §6.4.1). Columns are rendered, not CSS-hidden: `display:none` on a
// cell shifts the column -> <col> mapping, so the rendered columns and <col>s
// must always match.
const COLUMNS = [
  {
    key: 'reference',
    label: 'Reference',
    narrow: '34%',
    medium: '30%',
    wide: '27%',
  },
  {
    key: 'status',
    label: 'Status',
    sortable: true,
    narrow: '26%',
    medium: '22%',
    wide: '19%',
  },
  {
    key: 'freshness',
    label: 'Freshness',
    medium: '26%',
    wide: '20%',
    minPanel: 316,
  },
  {
    key: 'carrier',
    label: 'Carrier',
    wide: '16%',
    minPanel: 470,
  },
  {
    key: 'updated',
    label: 'Updated',
    sortable: true,
    narrow: '40%',
    medium: '22%',
    wide: '18%',
  },
];

// Breakpoints are measured panel widths, not guesses: four headers need ~300px
// of content and five need ~430px. The panel adds ~26px of chrome.
const MEDIUM_AT = 316;
const WIDE_AT = 470;

// The list panel is a grid column, not the viewport, so a ResizeObserver on the
// panel decides which columns fit. Measuring on mount as well keeps the plan
// correct when callbacks are not delivered (background tab, jsdom fallback).
function useListWidth(ref) {
  const [width, setWidth] = useState(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;

    const measure = () => setWidth(node.clientWidth);
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(node);
    window.addEventListener('resize', measure);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [ref]);

  return width;
}

function placeLabel(place) {
  if (!place) return 'Not set';
  if (place.label) return place.label;

  const point = place.point;
  if (Array.isArray(point) && point.length === 2) {
    return `${point[1].toFixed(2)}, ${point[0].toFixed(2)}`;
  }
  return 'Not set';
}

function carrierLabel(shipment, carriers) {
  if (!shipment.carrierId) return null;
  const carrier = carriers.find((entry) => entry.id === shipment.carrierId);
  return carrier ? carrier.name : 'Carrier unavailable';
}

export default function ShipmentList({
  shipments,
  selectedId,
  onSelect,
  emptyNote = null,
  sort = { column: 'updated', direction: 'desc' },
  onSort = () => {},
  carriers = [],
}) {
  const listRef = useRef(null);
  const listWidth = useListWidth(listRef);
  const columns = COLUMNS.filter(
    (column) => listWidth === null || listWidth >= (column.minPanel ?? 0),
  );
  const hasFreshness = columns.some((column) => column.key === 'freshness');
  const hasCarrier = columns.some((column) => column.key === 'carrier');

  const widthFor = (column) => {
    if (listWidth === null || listWidth >= WIDE_AT) return column.wide ?? column.medium;
    if (listWidth >= MEDIUM_AT) return column.medium ?? column.narrow;
    return column.narrow ?? '0';
  };

  return (
    <section className="list" aria-labelledby="shipments-heading" ref={listRef}>
      <header className="list__head">
        <h2 id="shipments-heading" className="list__heading">
          Shipments <span className="list__count">{shipments.length}</span>
        </h2>
      </header>

      {shipments.length > 0 ? (
        <table className="list__table">
          <caption className="visually-hidden">
            Matched shipments with reference, status, freshness, carrier and last update. Status and
            Updated columns are sortable. Select a row to open it on the map.
          </caption>
          <colgroup>
            {columns.map((column) => (
              <col
                key={column.key}
                className={`list__col list__col--${column.key}`}
                style={{ width: widthFor(column) }}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`list__th list__th--${column.key}`}
                  aria-sort={column.sortable ? ariaSortFor(sort, column.key) : undefined}
                >
                  {column.sortable ? (
                    <button
                      type="button"
                      className="list__sort"
                      aria-label={`Sort by ${column.label}`}
                      onClick={() => onSort(column.key)}
                    >
                      {column.label}
                      <span className="list__sort-glyph" aria-hidden="true" />
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shipments.map((shipment) => {
              const meta = statusMeta(shipment.status);
              const selected = shipment.id === selectedId;
              const freshness = freshnessState(shipment.currentLocation?.observedAt);
              const updated = formatUpdatedCompact(shipment.updatedAt);
              const carrier = carrierLabel(shipment, carriers);
              const route = `${placeLabel(shipment.origin)} → ${placeLabel(shipment.destination)}`;
              const alert = shipment.status === 'exception';

              const rowClass = [
                'list__row',
                selected ? 'list__row--selected' : '',
                alert ? 'list__row--alert' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <tr
                  key={shipment.id}
                  className={rowClass}
                  aria-selected={selected}
                  data-status={shipment.status}
                  onClick={() => onSelect(shipment.id)}
                >
                  <td className="list__td list__td--reference">
                    <button
                      type="button"
                      className="list__reference"
                      title={shipment.reference}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelect(shipment.id);
                      }}
                    >
                      <span
                        className={dotClass(meta.tone, statusGlyph(shipment.status))}
                        aria-hidden="true"
                      />
                      <span className="list__reference-text">{shipment.reference}</span>
                    </button>
                    <p className="list__route" title={route}>
                      {route}
                    </p>
                  </td>
                  <td className="list__td list__td--status">
                    <span className={`chip tone-${meta.tone}`}>{meta.label}</span>
                    {shipment.mode === 'simulation' ? (
                      <span className="chip chip--simulated" title="Simulated shipment">
                        Sim
                      </span>
                    ) : null}
                  </td>
                  {hasFreshness ? (
                    <td className="list__td list__td--freshness">
                      <span
                        className={`list__freshness list__freshness--${freshness}`}
                        title={`${locationTypeLabel(shipment.currentLocation?.type)} · ${freshnessLabel(
                          shipment.currentLocation?.observedAt,
                        )}`}
                      >
                        <span className="visually-hidden">
                          {modeLabel(shipment.mode)}.{' '}
                          {locationTypeLabel(shipment.currentLocation?.type)}.{' '}
                        </span>
                        <span className="list__loc">
                          {locationTypeShort(shipment.currentLocation?.type)}
                        </span>
                        {freshness === 'unknown' ? null : (
                          <span className="list__age">
                            {formatFreshnessCompact(shipment.currentLocation?.observedAt)}
                          </span>
                        )}
                      </span>
                    </td>
                  ) : null}
                  {hasCarrier ? (
                    <td className="list__td list__td--carrier">
                      <span
                        className={carrier ? 'list__carrier' : 'list__carrier list__carrier--none'}
                      >
                        {carrier ?? 'Unassigned'}
                      </span>
                    </td>
                  ) : null}
                  <td className="list__td list__td--updated">
                    <span className="list__meta" title={formatUpdatedFull(shipment.updatedAt)}>
                      {updated}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}

      {shipments.length === 0 && emptyNote ? (
        <div className="list__empty">
          <p className="list__empty-title">No shipments to show</p>
          <p>{emptyNote}</p>
        </div>
      ) : null}
    </section>
  );
}

function dotClass(tone, glyph) {
  return `dot tone-${tone}${glyph === 'hollow' ? ' dot--hollow' : ''}${
    glyph === 'dashed' ? ' dot--dashed' : ''
  }`;
}
