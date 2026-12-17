import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createProduct,
  createStockTransfer,
  errorMessage,
  getHubMovements,
  getHubStock,
  getInventoryOverview,
  getReplenishmentSuggestions,
  listProducts,
  listStockTransfers,
  receiveStock,
  receiveTransfer,
  writeOffStock,
} from '../api/client.js';

// C7: the unit is the measure a customer buys, not a free-text field.
const UNITS = ['each', 'kg', 'litre', 'case', 'metre', 'square_metre'];
const EMPTY_PRODUCT = {
  sku: '',
  name: '',
  unit: 'each',
  defaultStorageAreaId: '',
  shelfLifeDays: '',
  reorderPointUnits: '',
  serialised: false,
};
const EMPTY_RECEIPT = {
  productId: '',
  storageAreaId: '',
  quantity: '1',
  lotCode: '',
  serialCode: '',
  expiryAt: '',
};
const EMPTY_WRITE_OFF = { batchId: '', quantity: '1', reason: 'damaged' };
const ROLE_LABELS = { major: 'Major', minor: 'Minor', satellite: 'Satellite' };
// I2: transfer status labels and tones reuse the shipment status chips.
const TRANSFER_STATUS_LABELS = {
  planned: 'Planned',
  in_transit: 'In transit',
  received: 'Received',
  cancelled: 'Cancelled',
};
const TRANSFER_STATUS_TONES = {
  planned: 'created',
  in_transit: 'in-transit',
  received: 'delivered',
  cancelled: 'cancelled',
};
// I1: plain words for the ledger rows, so the stock view reads without a glossary.
const MOVEMENT_LABELS = {
  receipt: 'Receipt',
  reservation: 'Reserved',
  reservation_release: 'Reservation released',
  allocation: 'Allocated',
  transfer_out: 'Transfer out',
  transfer_in: 'Transfer in',
  dispatch: 'Dispatched',
  return_quarantine: 'Return quarantine',
  return_restock: 'Return restock',
  write_off: 'Write-off',
};

function movementLabel(movement) {
  const base = MOVEMENT_LABELS[movement.type] ?? movement.type;
  return movement.type === 'write_off' && movement.reason ? `${base} (${movement.reason})` : base;
}

function formatWhen(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

export default function InventoryView({ hubs, storageAreas, canWrite, migration = null }) {
  const [products, setProducts] = useState([]);
  const [selectedHubId, setSelectedHubId] = useState(hubs[0]?.id ?? '');
  const [stock, setStock] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT);
  const [receiptForm, setReceiptForm] = useState(EMPTY_RECEIPT);
  const [writeOffForm, setWriteOffForm] = useState(EMPTY_WRITE_OFF);
  const [busy, setBusy] = useState(false);
  // N7b: replenishment is read, never created here. The list names its source.
  const [replenishment, setReplenishment] = useState(null);
  const [replenishmentLoading, setReplenishmentLoading] = useState(false);
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState(null);
  const [movements, setMovements] = useState([]);
  const [movementsLoading, setMovementsLoading] = useState(false);
  const [movementsError, setMovementsError] = useState(null);
  // I2: stock transfers for the selected hub and the send form.
  const [transfers, setTransfers] = useState([]);
  const [transfersLoading, setTransfersLoading] = useState(false);
  const [transfersError, setTransfersError] = useState(null);
  const [transferForm, setTransferForm] = useState(null);
  const [transferBusy, setTransferBusy] = useState(false);

  const selectedHub = hubs.find((hub) => hub.id === selectedHubId) ?? null;
  const storageAreaOptions = useMemo(
    () =>
      storageAreas.filter((storageArea) =>
        storageArea.hubs?.some((member) => member.id === selectedHubId),
      ),
    [storageAreas, selectedHubId],
  );
  const batches = useMemo(() => {
    const seen = new Map();
    for (const row of stock) {
      if (!seen.has(row.batchId)) seen.set(row.batchId, row);
    }
    return [...seen.values()];
  }, [stock]);
  const overviewHubs = useMemo(() => {
    if (!overview) return [];
    return [
      ...(overview.zones ?? []).flatMap((zone) => zone.hubs ?? []),
      ...(overview.unassigned ?? []),
    ];
  }, [overview]);

  const refreshProducts = useCallback(async () => {
    const response = await listProducts();
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }
    setProducts(response.body?.products ?? []);
    setError(null);
  }, []);

  const refreshStock = useCallback(async (hubId) => {
    if (!hubId) {
      setStock([]);
      return;
    }
    setLoading(true);
    const response = await getHubStock(hubId);
    setLoading(false);
    if (!response.ok) {
      setStock([]);
      setError(errorMessage(response));
      return;
    }
    setStock(response.body?.stock ?? []);
    setError(null);
  }, []);

  useEffect(() => {
    refreshProducts();
  }, [refreshProducts]);

  useEffect(() => {
    if (!selectedHubId && hubs[0]) setSelectedHubId(hubs[0].id);
  }, [hubs, selectedHubId]);

  const refreshReplenishment = useCallback(async (hubId) => {
    if (!hubId) {
      setReplenishment(null);
      return;
    }
    setReplenishmentLoading(true);
    const response = await getReplenishmentSuggestions(hubId);
    setReplenishmentLoading(false);
    if (!response.ok) {
      // Stock already reports the read failure; do not overwrite it here.
      setReplenishment(null);
      return;
    }
    setReplenishment(response.body);
  }, []);

  const refreshOverview = useCallback(async () => {
    setOverviewLoading(true);
    const response = await getInventoryOverview();
    setOverviewLoading(false);
    if (!response.ok) {
      setOverviewError(errorMessage(response));
      return;
    }
    setOverview(response.body ?? null);
    setOverviewError(null);
  }, []);

  const refreshMovements = useCallback(async (hubId) => {
    if (!hubId) {
      setMovements([]);
      return;
    }
    setMovementsLoading(true);
    const response = await getHubMovements(hubId);
    setMovementsLoading(false);
    if (!response.ok) {
      setMovements([]);
      setMovementsError(errorMessage(response));
      return;
    }
    setMovements(response.body?.movements ?? []);
    setMovementsError(null);
  }, []);

  const refreshTransfers = useCallback(async (hubId) => {
    if (!hubId) {
      setTransfers([]);
      return;
    }
    setTransfersLoading(true);
    const response = await listStockTransfers(hubId);
    setTransfersLoading(false);
    if (!response.ok) {
      setTransfers([]);
      setTransfersError(errorMessage(response));
      return;
    }
    setTransfers(response.body?.transfers ?? []);
    setTransfersError(null);
  }, []);

  useEffect(() => {
    refreshOverview();
  }, [refreshOverview]);

  useEffect(() => {
    refreshStock(selectedHubId);
    refreshReplenishment(selectedHubId);
    refreshMovements(selectedHubId);
    refreshTransfers(selectedHubId);
  }, [selectedHubId, refreshStock, refreshReplenishment, refreshMovements, refreshTransfers]);

  const refreshAfterTransfer = useCallback(async () => {
    await Promise.all([
      refreshStock(selectedHubId),
      refreshReplenishment(selectedHubId),
      refreshOverview(),
      refreshMovements(selectedHubId),
      refreshTransfers(selectedHubId),
    ]);
  }, [
    selectedHubId,
    refreshStock,
    refreshReplenishment,
    refreshOverview,
    refreshMovements,
    refreshTransfers,
  ]);

  const openTransferFromSuggestion = (suggestion) => {
    setError(null);
    setNotice(null);
    setTransferForm({
      productId: suggestion.productId,
      fromHubId: suggestion.fromHubId ?? replenishment?.sourceHubId ?? '',
      toHubId: suggestion.toHubId ?? selectedHubId,
      quantity: String(suggestion.quantity ?? 1),
      suggestionBasis: suggestion.reason ?? 'BELOW_REORDER_POINT',
    });
  };

  const openManualTransfer = () => {
    setError(null);
    setNotice(null);
    setTransferForm({
      productId: '',
      fromHubId: replenishment?.sourceHubId ?? '',
      toHubId: selectedHubId,
      quantity: '1',
      suggestionBasis: '',
    });
  };

  const submitTransfer = async (event) => {
    event.preventDefault();
    if (!transferForm) return;
    setTransferBusy(true);
    setError(null);
    setNotice(null);

    const response = await createStockTransfer({
      productId: transferForm.productId,
      fromHubId: transferForm.fromHubId,
      toHubId: transferForm.toHubId,
      quantity: Number(transferForm.quantity),
      mode: 'live',
      suggestionBasis: transferForm.suggestionBasis || null,
    });
    setTransferBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    const transfer = response.body;
    setTransferForm(null);
    setNotice(
      `Transfer ${transfer.reference} created: ${transfer.quantity} units left ${
        transfer.fromHubName ?? 'the source hub'
      } for ${transfer.toHubName ?? 'the destination hub'}.`,
    );
    await refreshAfterTransfer();
  };

  const receiveTransferLeg = async (leg) => {
    setTransferBusy(true);
    setError(null);
    setNotice(null);

    const response = await receiveTransfer(leg.id);
    setTransferBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    const remaining = Number(response.body?.remainingParts ?? 0);
    const hubName = selectedHub?.name ?? 'the hub';
    setNotice(
      response.body?.hopComplete === false && remaining > 0
        ? `Received ${leg.reference} at ${hubName}. ${remaining} part(s) of this hop are still in transit.`
        : `Received ${leg.reference} at ${hubName}. Every part of this hop has arrived.`,
    );
    await refreshAfterTransfer();
  };

  const submitProduct = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await createProduct({
      sku: productForm.sku,
      name: productForm.name,
      unit: productForm.unit,
      defaultStorageAreaId: productForm.defaultStorageAreaId || null,
      shelfLifeDays: productForm.shelfLifeDays ? Number(productForm.shelfLifeDays) : null,
      reorderPointUnits: productForm.reorderPointUnits
        ? Number(productForm.reorderPointUnits)
        : null,
      serialised: productForm.serialised,
    });
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setProductForm(EMPTY_PRODUCT);
    setNotice(`Product ${response.body.sku} added.`);
    await refreshProducts();
  };

  const submitReceipt = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await receiveStock({
      hubId: selectedHubId,
      productId: receiptForm.productId,
      storageAreaId: receiptForm.storageAreaId,
      quantity: Number(receiptForm.quantity),
      lotCode: receiptForm.lotCode || null,
      serialCode: receiptForm.serialCode || null,
      expiryAt: receiptForm.expiryAt || null,
      mode: 'live',
    });
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setNotice('Receipt recorded. Stock was derived from the ledger.');
    setReceiptForm(EMPTY_RECEIPT);
    await Promise.all([
      refreshStock(selectedHubId),
      refreshReplenishment(selectedHubId),
      refreshOverview(),
      refreshMovements(selectedHubId),
      refreshTransfers(selectedHubId),
    ]);
  };

  const submitWriteOff = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await writeOffStock({
      batchId: writeOffForm.batchId,
      quantity: Number(writeOffForm.quantity),
      reason: writeOffForm.reason,
      mode: 'live',
    });
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setNotice('Write-off recorded as a movement.');
    setWriteOffForm(EMPTY_WRITE_OFF);
    await Promise.all([
      refreshStock(selectedHubId),
      refreshReplenishment(selectedHubId),
      refreshOverview(),
      refreshMovements(selectedHubId),
      refreshTransfers(selectedHubId),
    ]);
  };

  return (
    <section className="fulfillment" aria-label="Inventory">
      <header className="fulfillment__head">
        <div>
          <h2 className="fulfillment__title">Inventory</h2>
          <p className="fulfillment__hint">
            Stock is folded from immutable movements. A receipt creates or extends a batch; a
            write-off records loss rather than deleting stock.
          </p>
        </div>
        <label className="field fulfillment__hub">
          <span>Hub</span>
          <select
            value={selectedHubId}
            onChange={(event) => setSelectedHubId(event.target.value)}
          >
            {hubs.map((hub) => (
              <option key={hub.id} value={hub.id}>
                {hub.name} · {hub.tier}
              </option>
            ))}
          </select>
        </label>
      </header>

      {error ? (
        <p className="feedback feedback--error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="feedback feedback--notice" role="status">
          {notice}
        </p>
      ) : null}

      {!hubs.length ? (
        <p className="detail__empty">No hubs exist yet. Create a hub before receiving stock.</p>
      ) : null}

      <div className="fulfillment__panel" role="region" aria-label="Stock across the network">
        <div className="fulfillment__subhead-row">
          <h3 className="fulfillment__subhead">Stock across the network</h3>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={refreshOverview}
            disabled={overviewLoading}
          >
            {overviewLoading ? 'Refreshing…' : 'Refresh network stock'}
          </button>
        </div>
        {overviewError ? (
          <p className="feedback feedback--error" role="alert">
            {overviewError}
          </p>
        ) : null}
        {!overview && !overviewError ? (
          <p className="detail__empty">Reading stock across the network…</p>
        ) : null}
        {overview ? (
          <>
            <p className="fulfillment__muted">
              {overview.totals.onHand} units on hand · {overview.totals.available} available ·{' '}
              {overview.totals.lowStock} low {overview.totals.lowStock === 1 ? 'line' : 'lines'} ·{' '}
              {overview.totals.inTransitUnits} units in transit between hubs
            </p>

            {overviewHubs.length === 0 ? (
              <p className="detail__empty">No hubs exist yet.</p>
            ) : (
              <div className="fulfillment__table-wrap">
                <table className="fulfillment__table">
                  <caption className="visually-hidden">
                    Stock totals for every hub, by network zone
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Hub</th>
                      <th scope="col">Role</th>
                      <th scope="col">Zone</th>
                      <th scope="col">On hand</th>
                      <th scope="col">Available</th>
                      <th scope="col">In transit</th>
                      <th scope="col">Low lines</th>
                      <th scope="col">
                        <span className="visually-hidden">Select hub</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {overviewHubs.map((hub) => (
                      <tr key={hub.id}>
                        <td>{hub.name}</td>
                        <td>{ROLE_LABELS[hub.role] ?? hub.role}</td>
                        <td>{hub.zoneName ?? 'Unassigned'}</td>
                        <td>{hub.onHand}</td>
                        <td>{hub.available}</td>
                        <td>{hub.inTransitUnits > 0 ? `+${hub.inTransitUnits}` : '—'}</td>
                        <td>
                          {hub.lowStockCount > 0 ? (
                            <span className="chip chip--low">{hub.lowStockCount} low</span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            aria-label={`Show stock at ${hub.name}`}
                            onClick={() => setSelectedHubId(hub.id)}
                          >
                            Show stock
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {overview.products.length === 0 || overviewHubs.length === 0 ? null : (
              <div className="fulfillment__table-wrap">
                <table className="fulfillment__table">
                  <caption className="visually-hidden">
                    Available stock of each product by hub. A low line is below the product
                    reorder point.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col">Reorder point</th>
                      {overviewHubs.map((hub) => (
                        <th scope="col" key={hub.id}>
                          {hub.name}
                          <span className="fulfillment__muted">
                            {' '}
                            · {ROLE_LABELS[hub.role] ?? hub.role}
                            {hub.zoneName ? ` · ${hub.zoneName}` : ''}
                          </span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {overview.products.map((product) => (
                      <tr key={product.id}>
                        <td>
                          <span className="fulfillment__mono">{product.sku ?? '—'}</span>{' '}
                          {product.name ?? ''}
                        </td>
                        <td>{product.reorderPointUnits ?? '—'}</td>
                        {overviewHubs.map((hub) => {
                          const cell = product.hubs.find((entry) => entry.hubId === hub.id);
                          if (!cell) {
                            return (
                              <td key={hub.id}>
                                <span className="fulfillment__muted">—</span>
                              </td>
                            );
                          }
                          return (
                            <td key={hub.id}>
                              {cell.stocked ? (
                                cell.available
                              ) : (
                                <span className="fulfillment__muted">No stock</span>
                              )}
                              {cell.low ? (
                                <>
                                  {' '}
                                  <span className="chip chip--low">low</span>
                                </>
                              ) : null}
                              {cell.inTransitUnits > 0 ? (
                                <span className="fulfillment__muted">
                                  {' '}
                                  +{cell.inTransitUnits} in transit
                                </span>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
      </div>

      <div className="fulfillment__grid">
        <div className="fulfillment__panel">
          <h3 className="fulfillment__subhead">Catalogue</h3>
          {canWrite ? (
            <form className="fulfillment__form" onSubmit={submitProduct}>
              <label className="field">
                <span>SKU</span>
                <input
                  value={productForm.sku}
                  onChange={(event) =>
                    setProductForm((previous) => ({ ...previous, sku: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="field">
                <span>Name</span>
                <input
                  value={productForm.name}
                  onChange={(event) =>
                    setProductForm((previous) => ({ ...previous, name: event.target.value }))
                  }
                  required
                />
              </label>
              <label className="field">
                <span>Unit</span>
                <select
                  value={productForm.unit}
                  onChange={(event) =>
                    setProductForm((previous) => ({ ...previous, unit: event.target.value }))
                  }
                >
                  {UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Default storage area</span>
                <select
                  value={productForm.defaultStorageAreaId}
                  onChange={(event) =>
                    setProductForm((previous) => ({
                      ...previous,
                      defaultStorageAreaId: event.target.value,
                    }))
                  }
                >
                  <option value="">No default</option>
                  {storageAreas.map((storageArea) => (
                    <option key={storageArea.id} value={storageArea.id}>
                      {storageArea.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Shelf life days</span>
                <input
                  value={productForm.shelfLifeDays}
                  inputMode="numeric"
                  onChange={(event) =>
                    setProductForm((previous) => ({
                      ...previous,
                      shelfLifeDays: event.target.value,
                    }))
                  }
                  placeholder="Blank = non-perishable"
                />
              </label>
              <label className="field">
                <span>Reorder point (units)</span>
                <input
                  value={productForm.reorderPointUnits}
                  inputMode="numeric"
                  onChange={(event) =>
                    setProductForm((previous) => ({
                      ...previous,
                      reorderPointUnits: event.target.value,
                    }))
                  }
                  placeholder="Blank = no suggestion"
                />
              </label>
              <label className="field field--check">
                <input
                  type="checkbox"
                  checked={productForm.serialised}
                  onChange={(event) =>
                    setProductForm((previous) => ({
                      ...previous,
                      serialised: event.target.checked,
                    }))
                  }
                />
                <span>Serialised</span>
              </label>
              <button type="submit" className="btn btn--sm" disabled={busy}>
                Add product
              </button>
            </form>
          ) : null}

          {products.length === 0 ? (
            <p className="detail__empty">No products in the catalogue yet.</p>
          ) : (
            <ul className="fulfillment__list">
              {products.map((product) => (
                <li key={product.id} className="fulfillment__list-row">
                  <span className="fulfillment__mono">{product.sku}</span>
                  <span>{product.name}</span>
                  <span className="fulfillment__muted">
                    {product.unit}
                    {product.serialised ? ' · serialised' : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="fulfillment__panel">
          <h3 className="fulfillment__subhead">Record a receipt</h3>
          {canWrite ? (
            <form className="fulfillment__form" onSubmit={submitReceipt}>
              <label className="field">
                <span>Product</span>
                <select
                  value={receiptForm.productId}
                  onChange={(event) =>
                    setReceiptForm((previous) => ({
                      ...previous,
                      productId: event.target.value,
                    }))
                  }
                  required
                >
                  <option value="">Select a product…</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.sku} · {product.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Storage area</span>
                <select
                  value={receiptForm.storageAreaId}
                  onChange={(event) =>
                    setReceiptForm((previous) => ({ ...previous, storageAreaId: event.target.value }))
                  }
                  required
                >
                  <option value="">Select a storage area…</option>
                  {storageAreaOptions.map((storageArea) => (
                    <option key={storageArea.id} value={storageArea.id}>
                      {storageArea.name}
                      {storageArea.uncapped ? ' · uncapped' : ` · ${storageArea.capacityUnits} units`}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Quantity</span>
                <input
                  value={receiptForm.quantity}
                  inputMode="numeric"
                  onChange={(event) =>
                    setReceiptForm((previous) => ({
                      ...previous,
                      quantity: event.target.value,
                    }))
                  }
                  required
                />
              </label>
              <label className="field">
                <span>Lot code (optional)</span>
                <input
                  value={receiptForm.lotCode}
                  onChange={(event) =>
                    setReceiptForm((previous) => ({ ...previous, lotCode: event.target.value }))
                  }
                />
              </label>
              <label className="field">
                <span>Serial code (optional)</span>
                <input
                  value={receiptForm.serialCode}
                  onChange={(event) =>
                    setReceiptForm((previous) => ({
                      ...previous,
                      serialCode: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="field">
                <span>Expiry (optional)</span>
                <input
                  type="date"
                  value={receiptForm.expiryAt}
                  onChange={(event) =>
                    setReceiptForm((previous) => ({
                      ...previous,
                      expiryAt: event.target.value,
                    }))
                  }
                />
              </label>
              <button
                type="submit"
                className="btn btn--sm"
                disabled={busy || !selectedHub || storageAreaOptions.length === 0}
              >
                Receive stock
              </button>
              {selectedHub && storageAreaOptions.length === 0 ? (
                <p className="fulfillment__muted">
                  {migration?.required
                    ? 'Storage areas cannot be read until the database migration runs, so stock cannot be received here yet.'
                    : 'This hub has not joined a storage area. Add the membership in Storage areas first.'}
                </p>
              ) : null}
            </form>
          ) : (
            <p className="detail__empty">Your role can read stock but not record movements.</p>
          )}
        </div>

        <div className="fulfillment__panel fulfillment__panel--wide">
          <div className="fulfillment__subhead-row">
            <h3 className="fulfillment__subhead">
              Stock at {selectedHub?.name ?? 'the selected hub'}
            </h3>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => refreshStock(selectedHubId)}
              disabled={loading}
            >
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>

          {stock.length === 0 ? (
            <p className="detail__empty">
              No stock recorded for this hub. Every stock figure is folded from movements.
            </p>
          ) : (
            <div className="fulfillment__table-wrap">
              <table className="fulfillment__table">
                <caption className="visually-hidden">
                  Stock levels for the selected hub, folded from inventory movements
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Storage area</th>
                    <th scope="col">Batch</th>
                    <th scope="col">On hand</th>
                    <th scope="col">Reserved</th>
                    <th scope="col">Available</th>
                    <th scope="col">Expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {stock.map((level) => (
                    <tr key={`${level.batchId}-${level.storageAreaId}`}>
                      <td>
                        <span className="fulfillment__mono">{level.sku ?? '—'}</span>{' '}
                        {level.productName ?? ''}
                      </td>
                      <td>{level.storageAreaName ?? level.storageAreaId}</td>
                      <td>
                        {level.lotCode ?? level.serialCode ?? level.batchId.slice(-6)}
                        {level.batchStatus !== 'available' ? ` · ${level.batchStatus}` : ''}
                      </td>
                      <td>{level.onHand}</td>
                      <td>{level.reserved}</td>
                      <td>{level.available}</td>
                      <td>{level.expiryAt ? level.expiryAt.slice(0, 10) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canWrite && batches.length ? (
            <form className="fulfillment__form fulfillment__form--inline" onSubmit={submitWriteOff}>
              <label className="field">
                <span>Write off batch</span>
                <select
                  value={writeOffForm.batchId}
                  onChange={(event) =>
                    setWriteOffForm((previous) => ({
                      ...previous,
                      batchId: event.target.value,
                    }))
                  }
                  required
                >
                  <option value="">Select a batch…</option>
                  {batches.map((batch) => (
                    <option key={batch.batchId} value={batch.batchId}>
                      {batch.sku ?? batch.batchId} · {batch.onHand} on hand
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Quantity</span>
                <input
                  value={writeOffForm.quantity}
                  inputMode="numeric"
                  onChange={(event) =>
                    setWriteOffForm((previous) => ({
                      ...previous,
                      quantity: event.target.value,
                    }))
                  }
                  required
                />
              </label>
              <label className="field">
                <span>Reason</span>
                <select
                  value={writeOffForm.reason}
                  onChange={(event) =>
                    setWriteOffForm((previous) => ({
                      ...previous,
                      reason: event.target.value,
                    }))
                  }
                >
                  <option value="expired">Expired</option>
                  <option value="damaged">Damaged</option>
                  <option value="obsolete">Obsolete</option>
                </select>
              </label>
              <button type="submit" className="btn btn--sm" disabled={busy}>
                Record write-off
              </button>
            </form>
          ) : null}
        </div>

        <div className="fulfillment__panel fulfillment__panel--wide">
          <div className="fulfillment__subhead-row">
            <h3 className="fulfillment__subhead">
              Replenishment from {replenishment?.sourceHubName ?? 'the hierarchy'}
            </h3>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => refreshReplenishment(selectedHubId)}
              disabled={replenishmentLoading}
            >
              {replenishmentLoading ? 'Reading…' : 'Refresh'}
            </button>
          </div>

          {replenishment?.reason ? (
            <p className="detail__empty">{replenishment.reasonMessage}</p>
          ) : null}
          {!replenishment?.reason && (replenishment?.suggestions ?? []).length === 0 ? (
            <p className="detail__empty">
              No product is below its reorder point at this hub, or none has a reorder point
              set.
            </p>
          ) : null}

          {(replenishment?.suggestions ?? []).length > 0 ? (
            <ul className="fulfillment__list">
              {replenishment.suggestions.map((suggestion) => (
                <li key={suggestion.productId} className="fulfillment__list-row">
                  <span className="fulfillment__mono">{suggestion.sku ?? '—'}</span>
                  <span>{suggestion.productName ?? 'Product'}</span>
                  <span className="fulfillment__muted">{suggestion.basis}</span>
                  <span className="chip chip--placed">move {suggestion.quantity} units</span>
                  {canWrite ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      aria-label={`Send transfer for ${suggestion.sku ?? suggestion.productName ?? 'product'}`}
                      onClick={() => openTransferFromSuggestion(suggestion)}
                    >
                      Send transfer
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div
          className="fulfillment__panel fulfillment__panel--wide"
          role="region"
          aria-label="Stock transfers"
        >
          <div className="fulfillment__subhead-row">
            <h3 className="fulfillment__subhead">Stock transfers</h3>
            {canWrite ? (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={openManualTransfer}
              >
                New transfer
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => refreshTransfers(selectedHubId)}
              disabled={transfersLoading || !selectedHubId}
            >
              {transfersLoading ? 'Refreshing…' : 'Refresh transfers'}
            </button>
          </div>

          {transferForm ? (
            <form
              className="fulfillment__form"
              aria-label="Send stock transfer"
              onSubmit={submitTransfer}
            >
              <p className="fulfillment__muted">
                Stock leaves the source hub at once and travels the legal hub route.
              </p>
              <label className="field">
                <span>Product</span>
                <select
                  value={transferForm.productId}
                  onChange={(event) =>
                    setTransferForm((previous) => ({
                      ...previous,
                      productId: event.target.value,
                    }))
                  }
                  required
                >
                  <option value="">Select a product…</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.sku} · {product.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>From hub</span>
                <select
                  value={transferForm.fromHubId}
                  onChange={(event) =>
                    setTransferForm((previous) => ({
                      ...previous,
                      fromHubId: event.target.value,
                    }))
                  }
                  required
                >
                  <option value="">Select the source hub…</option>
                  {hubs.map((hub) => (
                    <option key={hub.id} value={hub.id}>
                      {hub.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>To hub</span>
                <select
                  value={transferForm.toHubId}
                  onChange={(event) =>
                    setTransferForm((previous) => ({
                      ...previous,
                      toHubId: event.target.value,
                    }))
                  }
                  required
                >
                  <option value="">Select the destination hub…</option>
                  {hubs.map((hub) => (
                    <option key={hub.id} value={hub.id}>
                      {hub.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Quantity</span>
                <input
                  value={transferForm.quantity}
                  inputMode="numeric"
                  onChange={(event) =>
                    setTransferForm((previous) => ({
                      ...previous,
                      quantity: event.target.value,
                    }))
                  }
                  required
                />
              </label>
              <div>
                <button type="submit" className="btn btn--sm" disabled={transferBusy}>
                  {transferBusy ? 'Sending…' : 'Send stock transfer'}
                </button>{' '}
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setTransferForm(null)}
                  disabled={transferBusy}
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          {transfersError ? (
            <p className="feedback feedback--error" role="alert">
              {transfersError}
            </p>
          ) : null}
          {!selectedHubId ? (
            <p className="detail__empty">Select a hub to see its stock transfers.</p>
          ) : null}
          {selectedHubId && !transfersError && transfers.length === 0 ? (
            <p className="detail__empty">No stock transfers touch this hub yet.</p>
          ) : null}

          {transfers.length > 0 ? (
            <div className="fulfillment__table-wrap">
              <table className="fulfillment__table">
                <caption className="visually-hidden">
                  Stock transfers that start or end at the selected hub
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Reference</th>
                    <th scope="col">Product</th>
                    <th scope="col">Quantity</th>
                    <th scope="col">Route</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {transfers.map((transfer) => {
                    const openLegs = (transfer.legs ?? []).filter(
                      (leg) =>
                        leg.toHubId === selectedHubId &&
                        leg.status !== 'delivered' &&
                        leg.status !== 'cancelled',
                    );
                    return (
                      <tr key={transfer.id}>
                        <td>
                          <span className="fulfillment__mono">{transfer.reference}</span>
                        </td>
                        <td>
                          <span className="fulfillment__mono">{transfer.sku ?? '—'}</span>{' '}
                          {transfer.productName ?? ''}
                        </td>
                        <td>{transfer.quantity}</td>
                        <td>
                          {transfer.fromHubName ?? '—'} → {transfer.toHubName ?? '—'}
                          {transfer.hops?.length > 1 ? (
                            <span className="fulfillment__muted">
                              {' '}
                              · hop{' '}
                              {Math.min((transfer.currentHopIndex ?? 0) + 1, transfer.hops.length)} of{' '}
                              {transfer.hops.length}
                            </span>
                          ) : null}
                        </td>
                        <td>
                          <span
                            className={`chip chip--${
                              TRANSFER_STATUS_TONES[transfer.status] ?? 'created'
                            }`}
                          >
                            {TRANSFER_STATUS_LABELS[transfer.status] ?? transfer.status}
                          </span>
                        </td>
                        <td>
                          {openLegs.length > 0 && canWrite ? (
                            openLegs.map((leg) => (
                              <button
                                key={leg.id}
                                type="button"
                                className="btn btn--ghost btn--sm"
                                disabled={transferBusy}
                                aria-label={`Receive ${leg.reference} at ${
                                  selectedHub?.name ?? 'the hub'
                                }`}
                                onClick={() => receiveTransferLeg(leg)}
                              >
                                Receive
                              </button>
                            ))
                          ) : (
                            <span className="fulfillment__muted">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </div>

      <div className="fulfillment__panel" role="region" aria-label="Recent stock movements">
        <div className="fulfillment__subhead-row">
          <h3 className="fulfillment__subhead">
            Recent movements at {selectedHub?.name ?? 'the selected hub'}
          </h3>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => refreshMovements(selectedHubId)}
            disabled={movementsLoading || !selectedHubId}
          >
            {movementsLoading ? 'Refreshing…' : 'Refresh movements'}
          </button>
        </div>
        {movementsError ? (
          <p className="feedback feedback--error" role="alert">
            {movementsError}
          </p>
        ) : null}
        {!selectedHubId ? (
          <p className="detail__empty">Select a hub to read its ledger.</p>
        ) : null}
        {selectedHubId && !movementsError && !movementsLoading && movements.length === 0 ? (
          <p className="detail__empty">
            No movements are recorded for this hub in live mode.
          </p>
        ) : null}
        {movements.length > 0 ? (
          <div className="fulfillment__table-wrap">
            <table className="fulfillment__table">
              <caption className="visually-hidden">
                Recent inventory movements for the selected hub, newest first
              </caption>
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Movement</th>
                  <th scope="col">Product</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Storage area</th>
                  <th scope="col">Batch</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id}>
                    <td>{formatWhen(movement.occurredAt)}</td>
                    <td>{movementLabel(movement)}</td>
                    <td>
                      <span className="fulfillment__mono">{movement.sku ?? '—'}</span>{' '}
                      {movement.productName ?? ''}
                    </td>
                    <td>{movement.direction === 1 ? `+${movement.quantity}` : `-${movement.quantity}`}</td>
                    <td>{movement.storageAreaName ?? '—'}</td>
                    <td>{movement.lotCode ?? movement.serialCode ?? movement.batchId.slice(-6)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  );
}
