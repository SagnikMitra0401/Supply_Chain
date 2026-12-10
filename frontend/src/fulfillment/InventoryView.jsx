import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createProduct,
  errorMessage,
  getHubStock,
  listProducts,
  receiveStock,
  writeOffStock,
} from '../api/client.js';

const UNITS = ['each', 'kg', 'litre', 'case'];
const EMPTY_PRODUCT = {
  sku: '',
  name: '',
  unit: 'each',
  defaultStorageAreaId: '',
  shelfLifeDays: '',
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

  useEffect(() => {
    refreshStock(selectedHubId);
  }, [selectedHubId, refreshStock]);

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
    await refreshStock(selectedHubId);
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
    await refreshStock(selectedHubId);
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
      </div>
    </section>
  );
}
