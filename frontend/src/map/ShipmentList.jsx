import { useEffect, useRef, useState } from 'react';
import {
  freshnessLabel,
  freshnessState,
  locationTypeLabel,
  modeLabel,
  statusGlyph,
  statusMeta,
} from './markers.js';
import { ariaSortFor } from './sort.js';
import { formatFreshnessCompact, formatUpdatedCompact, formatUpdatedFull } from './listFormat.js';

// Column plan. Reference is deliberately the widest: it is the value an
// operator scans by. Widths are per state and sum to 100% (MAP_UX.md §6.4.1).
// Columns are rendered, not CSS-hidden: `display:none` on a cell shifts the
// column -> <col> mapping and silently collapsed the last column during
// verification, so the rendered columns and <col>s must always match.
//
// Five headers cannot fit the original 300px panel, so the workspace grid gives
// the list more room at large viewports and the column set follows the panel.
const COLUMNS = [
  { key: 'reference', label: 'Reference', narrow: '34%', medium: '30%', wide: '28%' },
  { key: 'status', label: 'Status', sortable: true, narrow: '26%', medium: '22%', wide: '18%' },
  { key: 'freshness', label: 'Freshness', medium: '26%', wide: '22%', minPanel: 326 },
  { key: 'carrier', label: 'Carrier', wide: '13%', minPanel: 470 },
  { key: 'updated', label: 'Updated', sortable: true, narrow: '40%', medium: '22%', wide: '19%' },
];

// Breakpoints are panel widths, measured, not guesses: the table needs ~285px
// for four headers and ~385px for five, and the panel adds ~26px of chrome.
const MEDIUM_AT = 326;
const WIDE_AT = 470;

// The list panel is a grid column, not the viewport, so a ResizeObserver on the
// panel decides which columns fit. Without one (jsdom) the full set renders.
function useListWidth(ref) {
  const [width, setWidth] = useState(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return undefined;

    const observer = new ResizeObserver(() => {
      // clientWidth includes the panel's padding, which is the "panel width"
      // the breakpoints and MAP_UX §6.4.1 refer to.
      setWidth(node.clientWidth);
    });
    observer.observe(node);

    return () => observer.disconnect();
  }, [ref]);

  return width;
}

export default function ShipmentList({
  shipments,
  selectedId,
  onSelect,
  emptyNote = null,
  sort = { column: 'updated', direction: 'desc' },
  onSort = () => {},
}) {
  const listRef = useRef(null);
  const listWidth = useListWidth(listRef);
  const columns = COLUMNS.filter(
    (column) => listWidth === null || listWidth >= (column.minPanel ?? 0),
  );
  const hasCarrier = columns.some((column) => column.key === 'carrier');

  const widthFor = (column) => {
    if (listWidth === null || listWidth >= WIDE_AT) return column.wide ?? column.medium;
    if (listWidth >= MEDIUM_AT) return column.medium ?? column.narrow;
    return column.narrow ?? '0';
  };

  return (
    <section className="list" aria-labelledby="shipments-heading" ref={listRef}>
      <h2 id="shipments-heading" className="list__heading">
        Shipments <span className="list__count">{shipments.length}</span>
      </h2>

      {shipments.length > 0 ? (
        <table className="list__table">
          <caption className="visually-hidden">
            Matched shipments with reference, status, freshness, carrier and last update. Select a
            row to open it on the map.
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
                    <button type="button" className="list__sort" onClick={() => onSort(column.key)}>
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

              return (
                <tr
                  key={shipment.id}
                  className={selected ? 'list__row list__row--selected' : 'list__row'}
                  aria-selected={selected}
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
                  </td>
                  <td className="list__td list__td--status">
                    <span className={`chip tone-${meta.tone}`}>{meta.label}</span>
                    {shipment.mode === 'simulation' ? (
                      <span className="chip chip--simulated">Sim</span>
                    ) : null}
                  </td>
                  <td className="list__td list__td--freshness">
                    <span
                      className={`list__freshness list__freshness--${freshness}`}
                      title={`${locationTypeLabel(shipment.currentLocation?.type)} · ${freshnessLabel(
                        shipment.currentLocation?.observedAt,
                      )}`}
                    >
                      <span className="visually-hidden">{modeLabel(shipment.mode)}. </span>
                      {/* The full "No location reported · Observed 2 h ago" sentence
                          cannot fit a list column at any width we ship, so the row
                          carries a compact age token. The full sentence is in the
                          title and in the detail panel (MAP_UX §6.4.1). */}
                      {formatFreshnessCompact(shipment.currentLocation?.observedAt)}
                    </span>
                  </td>
                  {hasCarrier ? (
                    <td className="list__td list__td--carrier">
                      <span className="list__carrier">
                        {shipment.carrierId ? 'Carrier assigned' : 'Not assigned'}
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

      {shipments.length === 0 && emptyNote ? <p className="list__empty">{emptyNote}</p> : null}
    </section>
  );
}

function dotClass(tone, glyph) {
  return `dot tone-${tone}${glyph === 'hollow' ? ' dot--hollow' : ''}${
    glyph === 'dashed' ? ' dot--dashed' : ''
  }`;
}
