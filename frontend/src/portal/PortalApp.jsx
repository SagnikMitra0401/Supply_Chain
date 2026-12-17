import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addPortalAddress,
  cancelPortalOrder,
  createPortalOrder,
  errorMessage,
  getPortalAddresses,
  getPortalCart,
  getPortalCatalogue,
  getPortalOrder,
  listPortalOrders,
  postPortalPreview,
  savePortalCart,
  setDefaultPortalAddress,
} from '../api/client.js';
import {
  addressLabel,
  bandLabel,
  BAND_TONES,
  CANCEL_REASONS,
  canCancelOrder,
  chosenAddress,
  estimateNote,
  filterProducts,
  formatDateTime,
  initialsFor,
  previewSummary,
  progressPercent,
  promiseLabel,
  reorderLines,
  stageTone,
  validateAddressDraft,
} from './portalState.js';
import PortalIcon from './PortalIcon.jsx';
import ProductArt from './ProductArt.jsx';

// C12: an open order refreshes on this interval while the tab is visible.
const TRACK_REFRESH_MS = 30_000;

const NAV_ITEMS = [
  { id: 'shop', label: 'Shop', icon: 'shop' },
  { id: 'cart', label: 'Cart', icon: 'cart' },
  { id: 'orders', label: 'Orders', icon: 'orders' },
  { id: 'account', label: 'Account', icon: 'user' },
];

// C15: the customer storefront. A light, spacious shop: catalogue cards with
// product artwork, a cart with a summary, orders with a tracker, and an account
// with saved sites. The logic is the same cart, order, reorder and cancel flow
// as before; only the surface changed. No hub, stock figure or internal name
// reaches this shell.
export default function PortalApp({
  session,
  activeOrganization,
  readiness,
  onSignOut,
  onSwitchOrganization,
  switching = false,
}) {
  const [section, setSection] = useState('shop');
  const [query, setQuery] = useState('');
  const [customer, setCustomer] = useState(null);
  const [products, setProducts] = useState([]);
  const [destination, setDestination] = useState(null);
  const [orders, setOrders] = useState([]);
  const [detail, setDetail] = useState(null);
  const [cart, setCart] = useState({ version: 0, lines: [], totalUnits: 0 });
  const [draft, setDraft] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [customerReference, setCustomerReference] = useState('');
  const [preview, setPreview] = useState(null);
  // C9: the saved sites and the one the basket is priced for.
  const [addresses, setAddresses] = useState([]);
  const [addressId, setAddressId] = useState('');
  const [addressForm, setAddressForm] = useState({ label: '', latitude: '', longitude: '' });
  const [addressBusy, setAddressBusy] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelNote, setCancelNote] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [reorderBusy, setReorderBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  // A read request that is still in flight when the customer starts editing must
  // not overwrite the edits. The ref is the value refresh reads, not a stale one.
  const dirtyRef = useRef(false);
  const addressIdRef = useRef('');
  const markDirtyState = (value) => {
    dirtyRef.current = value;
    setDirty(value);
  };

  const organizations = session?.organizations ?? [];
  const switchable = organizations.length > 1;

  const refresh = useCallback(async ({ keepDraft = false } = {}) => {
    setLoading(true);
    const [catalogueResponse, ordersResponse, cartResponse, addressesResponse] = await Promise.all([
      getPortalCatalogue(addressIdRef.current || null),
      listPortalOrders(),
      getPortalCart(),
      getPortalAddresses(),
    ]);
    setLoading(false);

    if (!catalogueResponse.ok) {
      setError(errorMessage(catalogueResponse));
      return;
    }

    setCustomer(catalogueResponse.body?.customer ?? null);
    setDestination(catalogueResponse.body?.destination ?? null);
    setProducts(catalogueResponse.body?.products ?? []);
    setOrders(ordersResponse.ok ? (ordersResponse.body?.orders ?? []) : []);
    if (!ordersResponse.ok) setError(errorMessage(ordersResponse));

    const savedAddresses = addressesResponse.ok ? (addressesResponse.body?.addresses ?? []) : [];
    setAddresses(savedAddresses);
    if (!addressIdRef.current) {
      const next =
        addressesResponse.body?.defaultAddressId ??
        savedAddresses.find((address) => address.isDefault)?.id ??
        savedAddresses[0]?.id ??
        '';
      addressIdRef.current = next;
      setAddressId(next);
    }

    if (cartResponse.ok) {
      const next = cartResponse.body?.cart ?? { version: 0, lines: [] };
      setCart(next);
      // A background refresh must not throw away unsaved edits (C7), even when
      // the first read finishes after the customer has started editing.
      if (!keepDraft && !dirtyRef.current) {
        setDraft(next.lines ?? []);
        markDirtyState(false);
      }
    }
    if (catalogueResponse.ok && ordersResponse.ok) setError(null);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const validLines = useMemo(
    () =>
      draft
        .filter((line) => line.productId && Number(line.quantity) > 0)
        .map((line) => ({ productId: line.productId, quantity: Number(line.quantity) })),
    [draft],
  );

  // C12: an open order refreshes every 30 s while the tab is visible. The read
  // is silent: a failed refresh keeps the last good view, with no banner.
  const detailId = detail?.id ?? null;
  useEffect(() => {
    if (!detailId) return undefined;
    const timer = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      const response = await getPortalOrder(detailId);
      if (!response.ok || !response.body?.order) return;
      setDetail((current) => (current?.id === detailId ? response.body.order : current));
    }, TRACK_REFRESH_MS);
    return () => clearInterval(timer);
  }, [detailId]);

  const markDirty = (next) => {
    setDraft(next);
    markDirtyState(true);
    setPreview(null);
  };

  const applyQuantity = (productId, quantity) => {
    const value = Math.max(1, Math.min(10_000, Number(quantity) || 1));
    markDirty(
      draft.map((line) => (line.productId === productId ? { ...line, quantity: value } : line)),
    );
  };

  const addProduct = (product) => {
    const existing = draft.find((line) => line.productId === product.id);
    if (existing) {
      applyQuantity(product.id, existing.quantity + 1);
      return;
    }
    markDirty([
      ...draft,
      {
        productId: product.id,
        sku: product.sku,
        name: product.name,
        unit: product.unit,
        quantity: 1,
      },
    ]);
  };

  const removeLine = (productId) => {
    markDirty(draft.filter((line) => line.productId !== productId));
  };

  const saveCart = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);

    const response = await savePortalCart(cart.version, validLines);
    setBusy(false);

    if (response.status === 409) {
      // Another tab saved first. Keep the local edits, adopt the new version, and
      // say so; the next save is an explicit decision, not a silent overwrite.
      setCart(response.body?.cart ?? cart);
      setError(errorMessage(response));
      markDirtyState(true);
      return false;
    }
    if (!response.ok) {
      setError(errorMessage(response));
      return false;
    }

    setCart(response.body?.cart ?? cart);
    setDraft(response.body?.cart?.lines ?? []);
    markDirtyState(false);
    setNotice('Cart saved.');
    return true;
  };

  // The bands and the preview follow the chosen site. The browser never sends a
  // point: it sends the saved address id.
  const selectAddress = async (nextId) => {
    addressIdRef.current = nextId;
    setAddressId(nextId);
    setPreview(null);
    setError(null);
    const response = await getPortalCatalogue(nextId || null);
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }
    setDestination(response.body?.destination ?? null);
    setProducts(response.body?.products ?? []);
  };

  const saveAddress = async (event) => {
    event.preventDefault();
    const check = validateAddressDraft(addressForm);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setAddressBusy(true);
    setError(null);
    setNotice(null);
    const response = await addPortalAddress(check.input);
    setAddressBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setAddressForm({ label: '', latitude: '', longitude: '' });
    setNotice(`Delivery address ${response.body?.address?.label ?? ''} added.`);
    await refresh({ keepDraft: true });
    await selectAddress(response.body?.address?.id ?? '');
  };

  const makeDefaultAddress = async (id) => {
    setAddressBusy(true);
    setError(null);
    setNotice(null);
    const response = await setDefaultPortalAddress(id);
    setAddressBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setAddresses(response.body?.addresses ?? addresses);
    setNotice('Default delivery address changed.');
    await refresh({ keepDraft: true });
  };

  const checkDelivery = async () => {
    setError(null);
    setNotice(null);
    if (validLines.length === 0) {
      setError('Add at least one item to the cart.');
      return;
    }

    setBusy(true);
    const response = await postPortalPreview({
      ...(addressId ? { addressId } : {}),
      lines: validLines,
    });
    setBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }
    setPreview(response.body?.sourcing ?? null);
  };

  const submitOrder = async (event) => {
    event.preventDefault();
    if (dirty || cart.lines.length === 0 || !preview?.fullyCovered) return;

    setBusy(true);
    setError(null);
    setNotice(null);

    const payload = { version: cart.version };
    if (addressId) payload.addressId = addressId;
    if (customerReference) payload.customerReference = customerReference;
    const response = await createPortalOrder(payload);
    setBusy(false);

    if (response.status === 409) {
      setCart(response.body?.cart ?? cart);
      setError(errorMessage(response));
      return;
    }
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    const created = response.body?.order;
    // The server cleared the cart with this order, so the shell adopts the
    // cleared cart now instead of showing the placed lines until the read ends.
    const cleared = response.body?.cart;
    if (cleared) {
      setCart(cleared);
      setDraft(cleared.lines ?? []);
      markDirtyState(false);
    }
    setNotice(
      `Order ${created?.orderNumber ?? created?.reference ?? ''} is confirmed. We will start preparing it.`,
    );
    setCustomerReference('');
    setPreview(null);
    setSection('orders');
    setDetail(null);
    await refresh();
  };

  const openOrder = async (orderId) => {
    setBusy(true);
    setError(null);
    const response = await getPortalOrder(orderId);
    setBusy(false);
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }
    setCancelReason('');
    setCancelNote('');
    setDetail(response.body?.order ?? null);
  };

  // C10: fill the cart from a past order. The cart is written at the version it
  // read, so a second tab cannot lose its edit. Nothing is placed here.
  const reorderSelectedOrder = async () => {
    if (!detail) return;
    const { lines, dropped } = reorderLines(detail.lines, products);
    if (lines.length === 0) {
      setError('None of these items is listed any more.');
      return;
    }

    setReorderBusy(true);
    setError(null);
    setNotice(null);
    const response = await savePortalCart(
      cart.version,
      lines.map((line) => ({ productId: line.productId, quantity: line.quantity })),
    );
    setReorderBusy(false);

    if (response.status === 409) {
      setCart(response.body?.cart ?? cart);
      markDirty(lines);
      setError(errorMessage(response));
      return;
    }
    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    const orderNumber = detail.orderNumber ?? detail.reference;
    setCart(response.body?.cart ?? cart);
    setDraft(response.body?.cart?.lines ?? lines);
    markDirtyState(false);
    setPreview(null);
    setSection('shop');
    setDetail(null);

    // Keep the site the past order used, when it is still saved.
    if (detail.deliveryAddress?.id && addresses.some((entry) => entry.id === detail.deliveryAddress.id)) {
      await selectAddress(detail.deliveryAddress.id);
    }

    setNotice(
      dropped.length > 0
        ? `Cart filled from ${orderNumber}. Not listed any more: ${dropped.join(', ')}.`
        : `Cart filled from ${orderNumber}. Review it before you place the order.`,
    );
  };

  // C8: cancel is allowed until a leg is moving. The API is the gate; this
  // handler only reports its answer.
  const cancelSelectedOrder = async () => {
    if (!detail || !cancelReason) return;
    setCancelBusy(true);
    setError(null);
    setNotice(null);

    const response = await cancelPortalOrder(detail.id, cancelReason, cancelNote.trim());
    setCancelBusy(false);

    if (!response.ok) {
      setError(errorMessage(response));
      return;
    }

    setDetail(response.body?.order ?? null);
    setCancelReason('');
    setCancelNote('');
    // C14: say what the cancel does, not only that it happened.
    setNotice(
      `Order ${response.body?.order?.orderNumber ?? response.body?.order?.reference ?? ''} is cancelled. The stock held for it is released and nothing is charged.`,
    );
    await refresh({ keepDraft: true });
  };

  const go = (next) => {
    setSection(next);
    setDetail(null);
  };

  const selectedAddress = chosenAddress(addresses, addressId);
  const placeDisabled =
    busy || dirty || cart.lines.length === 0 || !preview?.fullyCovered || !destination;
  const units = draft.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0);
  const visibleProducts = filterProducts(products, query);
  const shopName = customer?.name ?? activeOrganization?.name ?? 'Supply store';
  const email = session?.user?.email ?? '';
  const addressOptions =
    addresses.length === 0 ? (
      <option value="">
        {destination?.label ?? 'No delivery address saved on this account.'}
      </option>
    ) : (
      addresses.map((address) => (
        <option key={address.id} value={address.id}>
          {addressLabel(address)}
          {address.isDefault ? ' (default)' : ''}
        </option>
      ))
    );

  const addressSelect = (
    <select
      aria-label="Delivery address"
      value={addressId}
      disabled={busy || addresses.length === 0}
      onChange={(event) => selectAddress(event.target.value)}
    >
      {addressOptions}
    </select>
  );

  const quantityStepper = (line, label) => (
    <div className="stepper">
      <button
        type="button"
        className="stepper__btn"
        aria-label={`Decrease ${label} quantity`}
        disabled={Number(line.quantity) <= 1}
        onClick={() => applyQuantity(line.productId, Number(line.quantity) - 1)}
      >
        <PortalIcon name="minus" size={16} />
      </button>
      <input
        className="stepper__input"
        aria-label={`Quantity for ${label}`}
        value={line.quantity}
        inputMode="numeric"
        onChange={(event) => applyQuantity(line.productId, event.target.value)}
      />
      <button
        type="button"
        className="stepper__btn"
        aria-label={`Increase ${label} quantity`}
        onClick={() => applyQuantity(line.productId, Number(line.quantity) + 1)}
      >
        <PortalIcon name="plus" size={16} />
      </button>
    </div>
  );

  const orderNumber = detail ? (detail.orderNumber ?? detail.reference) : '';
  const cancelledEntry =
    detail?.timeline?.find((entry) => entry.label.startsWith('Cancelled')) ?? null;

  return (
    <div className={`portal${units > 0 && section !== 'cart' ? ' portal--with-cartbar' : ''}`}>
      <header className="portal__topbar">
        <div className="portal__topbar-in">
          <button type="button" className="portal__brand" onClick={() => go('shop')}>
            <span className="portal__mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor">
                <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7Z" strokeWidth="1.6" />
                <path d="M12 7.5v9M7.6 10v4M16.4 10v4" strokeWidth="1.6" />
              </svg>
            </span>
            <span>
              <span className="portal__brandname">{shopName}</span>
              <span className="portal__brandsub">Supply store</span>
            </span>
          </button>

          <nav className="portal__nav" aria-label="Shop navigation">
            {NAV_ITEMS.map((item) => {
              // Only the cart carries a badge: units are actionable, an order
              // count is not.
              const badge = item.id === 'cart' ? units : 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="portal__tab"
                  aria-current={section === item.id ? 'page' : undefined}
                  aria-label={
                    badge > 0
                      ? `${item.label}, ${badge} ${badge === 1 ? 'unit' : 'units'}`
                      : item.label
                  }
                  onClick={() => go(item.id)}
                >
                  <PortalIcon name={item.icon} size={18} />
                  <span>{item.label}</span>
                  {badge > 0 ? (
                    <span className="portal__badge" aria-hidden="true">
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          <div className="portal__who">
            {switchable ? (
              <select
                className="portal__org"
                aria-label="Customer account"
                value={session?.activeOrganizationId ?? ''}
                disabled={switching}
                onChange={(event) => onSwitchOrganization?.(event.target.value)}
              >
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="portal__email">{email}</span>
            )}
            <span className="portal__avatar" aria-hidden="true">
              {initialsFor(shopName)}
            </span>
            <button type="button" className="portal__signout" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      {error || notice ? (
        <div className="portal__banners">
          {error ? (
            <p className="portal__banner portal__banner--error" role="alert">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="portal__banner portal__banner--notice" role="status">
              {notice}
            </p>
          ) : null}
        </div>
      ) : null}

      <main className="portal__main">
        {section === 'shop' ? (
          <section className="shop" aria-label="Shop">
            <div className="shop__hero">
              <div className="shop__intro">
                <h1 className="shop__title">
                  Order goods for {selectedAddress ? addressLabel(selectedAddress) : 'your site'}
                </h1>
              </div>
              <label className="shop__deliver">
                <span className="shop__deliver-label">
                  <PortalIcon name="pin" size={16} /> Deliver to
                </span>
                {addressSelect}
              </label>
            </div>

            <div className="shop__bar">
              <label className="shop__search">
                <PortalIcon name="search" size={18} />
                <input
                  type="search"
                  aria-label="Search products"
                  placeholder="Search by product or SKU"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <p className="shop__count" role="status">
                {loading
                  ? 'Loading the catalogue…'
                  : `${visibleProducts.length} of ${products.length} products`}
              </p>
            </div>

            {loading && products.length === 0 ? <p className="empty">Loading the catalogue…</p> : null}
            {!loading && products.length === 0 ? (
              <p className="empty">No products are available to this account.</p>
            ) : null}
            {!loading && products.length > 0 && visibleProducts.length === 0 ? (
              <div className="empty">
                <p className="empty__title">No products match “{query.trim()}”.</p>
                <button type="button" className="linkbtn" onClick={() => setQuery('')}>
                  Clear search
                </button>
              </div>
            ) : null}

            <div className="shop__grid" aria-label="Catalogue">
              {visibleProducts.map((product) => {
                const line = draft.find((entry) => entry.productId === product.id);
                const tone = BAND_TONES[product.availabilityBand] ?? 'idle';
                return (
                  <article key={product.id} className="pcard">
                    <ProductArt product={product} />
                    <div className="pcard__body">
                      <div className="pcard__top">
                        <h2 className="pcard__name">{product.name}</h2>
                        <span className={`pill pill--${tone}`}>
                          {bandLabel(product.availabilityBand)}
                        </span>
                      </div>
                      <p className="pcard__meta">
                        <span className="mono">{product.sku}</span> · per {product.unit}
                      </p>
                      <div className="pcard__foot">
                        {line ? (
                          quantityStepper(line, product.name)
                        ) : (
                          <button
                            type="button"
                            className="pcard__add"
                            aria-label={`Add ${product.name} to cart`}
                            onClick={() => addProduct(product)}
                          >
                            <PortalIcon name="plus" size={16} /> Add to cart
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {section === 'cart' ? (
          <section className="cart" aria-label="Your cart">
            <header className="pagehead">
              <h1 className="pagehead__title">Your cart</h1>
              <button type="button" className="linkbtn" onClick={() => go('shop')}>
                <PortalIcon name="back" size={16} /> Continue shopping
              </button>
            </header>

            {draft.length === 0 ? (
              <div className="empty">
                <PortalIcon name="cart" size={28} />
                <p className="empty__title">The cart is empty</p>
                <p className="empty__text">Add items from the catalogue to start an order.</p>
                <button type="button" className="cta cta--sm" onClick={() => go('shop')}>
                  Browse the catalogue
                </button>
              </div>
            ) : (
              <form className="cart__grid" onSubmit={submitOrder}>
                <div className="cart__items">
                  <ul className="cart__list">
                    {draft.map((line) => {
                      const product =
                        products.find((entry) => entry.id === line.productId) ?? line;
                      return (
                        <li key={line.productId} className="cline">
                          <ProductArt product={product} size="small" />
                          <div className="cline__info">
                            <p className="cline__name">{line.name}</p>
                            <p className="cline__meta">
                              <span className="mono">{line.sku}</span> · per {line.unit}
                            </p>
                            <button
                              type="button"
                              className="cline__remove"
                              aria-label={`Remove ${line.name}`}
                              onClick={() => removeLine(line.productId)}
                            >
                              <PortalIcon name="trash" size={15} /> Remove
                            </button>
                          </div>
                          <div className="cline__qty">
                            {quantityStepper(line, line.name)}
                            <span className="cline__sum">{Number(line.quantity)} in cart</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="cart__actions">
                    <button
                      type="button"
                      className="btn2 btn2--brand"
                      onClick={saveCart}
                      disabled={busy || !dirty}
                    >
                      Save cart
                    </button>
                    <p className="cart__hint" role="status">
                      {dirty
                        ? 'You have unsaved changes. Save the cart before placing the order.'
                        : 'Your cart is saved. Change a quantity and save to keep the change.'}
                    </p>
                  </div>
                </div>

                <aside className="summary" aria-label="Order summary">
                  <h2 className="summary__title">Order summary</h2>
                  <dl className="summary__totals">
                    <div>
                      <dt>Items</dt>
                      <dd>{draft.length} {draft.length === 1 ? 'line' : 'lines'}</dd>
                    </div>
                    <div>
                      <dt>Total units</dt>
                      <dd>{units}</dd>
                    </div>
                  </dl>

                  <label className="sfield">
                    <span className="sfield__label">Deliver to</span>
                    {addressSelect}
                  </label>

                  <div role="status">
                    {dirty ? (
                      <p className="summary__note">
                        Save the cart, then check delivery for this address.
                      </p>
                    ) : preview ? (
                      <p
                        className={
                          preview.fullyCovered
                            ? 'summary__result summary__result--ok'
                            : 'summary__result summary__result--warn'
                        }
                      >
                        <PortalIcon name={preview.fullyCovered ? 'check' : 'truck'} size={16} />
                        <span>{previewSummary(preview)}</span>
                      </p>
                    ) : (
                      <p className="summary__note">
                        Check delivery to see availability and the estimate for this address.
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn2 btn2--wide"
                    onClick={checkDelivery}
                    disabled={busy || validLines.length === 0}
                  >
                    <PortalIcon name="truck" size={18} /> Check delivery
                  </button>

                  <label className="sfield">
                    <span className="sfield__label">Your reference (optional)</span>
                    <input
                      value={customerReference}
                      onChange={(event) => setCustomerReference(event.target.value)}
                      placeholder="PO-1042"
                    />
                  </label>

                  <button type="submit" className="cta" disabled={placeDisabled}>
                    Place order
                  </button>
                  {preview && !preview.fullyCovered ? (
                    <p className="summary__warn" role="status">
                      Place order stays disabled until the network can cover every line.
                    </p>
                  ) : null}
                  <p className="summary__fine">
                    No payment step. Placing the order confirms it, and you can follow it under
                    Orders.
                  </p>
                </aside>
              </form>
            )}
          </section>
        ) : null}

        {section === 'orders' ? (
          detail ? (
            <article className="odetail" aria-label={`Order ${orderNumber}`}>
              <button
                type="button"
                className="linkbtn odetail__back"
                onClick={() => setDetail(null)}
              >
                <PortalIcon name="back" size={16} /> All orders
              </button>

              <header className="odetail__head">
                <div>
                  <h1 className="odetail__title">{orderNumber}</h1>
                  <p className="odetail__meta">
                    Placed {formatDateTime(detail.placedAt)}
                    {detail.customerReference
                      ? ` · Your reference ${detail.customerReference}`
                      : ''}
                  </p>
                </div>
                <span className={`pill pill--${stageTone(detail)}`}>{detail.stageLabel}</span>
              </header>

              <div className="odetail__grid">
                <div className="odetail__main">
                  <section className="card" aria-label="Track">
                    <h2 className="card__title">Track</h2>
                    <p className="track__eta">{promiseLabel(detail.estimate?.at)}</p>
                    <p className="track__basis">{estimateNote(detail.estimate)}</p>
                    <p
                      className={
                        detail.view?.delayed ? 'track__note track__note--warn' : 'track__note'
                      }
                    >
                      {detail.view?.note}
                    </p>
                    {detail.latestAt ? (
                      <p className="track__updated">
                        Latest update: {formatDateTime(detail.latestAt)}
                      </p>
                    ) : null}
                    <div
                      className="progress"
                      role="img"
                      aria-label={`Order ${progressPercent(detail.view?.steps)}% complete`}
                    >
                      <span style={{ width: `${progressPercent(detail.view?.steps)}%` }} />
                    </div>
                    <ol className="tracker">
                      {(detail.view?.steps ?? []).map((step) => (
                        <li key={step.key} className={`tracker__step tracker__step--${step.status}`}>
                          <span className="tracker__dot" aria-hidden="true" />
                          <span>{step.label}</span>
                          <span className="tracker__time">
                            {step.at ? formatDateTime(step.at) : ''}
                          </span>
                        </li>
                      ))}
                    </ol>
                    {cancelledEntry ? (
                      <p className="track__cancelled">
                        <span>
                          {cancelledEntry.label}
                          {cancelledEntry.note ? (
                            <span className="timeline__entry-note">{cancelledEntry.note}</span>
                          ) : null}
                        </span>
                        <span className="track__time">{formatDateTime(cancelledEntry.at)}</span>
                      </p>
                    ) : null}
                  </section>

                  <section className="card" aria-label="Items">
                    <div className="card__row">
                      <h2 className="card__title">Items</h2>
                      <button
                        type="button"
                        className="btn2 btn2--brand"
                        disabled={reorderBusy}
                        onClick={reorderSelectedOrder}
                      >
                        <PortalIcon name="cart" size={16} /> Order again
                      </button>
                    </div>
                    <ul className="lines">
                      {detail.lines.map((line) => {
                        const product =
                          products.find((entry) => entry.id === line.productId) ?? line;
                        return (
                          <li key={`${line.sku}-${line.name}`} className="line">
                            <ProductArt product={product} size="small" />
                            <div>
                              <p className="line__name">{line.name}</p>
                              <p className="line__meta">
                                <span className="mono">{line.sku}</span> · Quantity {line.quantity}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </section>

                  {detail.shipments.length > 0 ? (
                    <section className="card" aria-label="Shipments">
                      <h2 className="card__title">Shipments</h2>
                      <ul className="shiplist">
                        {detail.shipments.map((shipment) => (
                          <li key={shipment.reference} className="shipitem">
                            <span className="ship__icon" aria-hidden="true">
                              <PortalIcon name="truck" size={18} />
                            </span>
                            <div>
                              <p className="ship__ref">
                                {shipment.carrier ?? 'Carrier not assigned'}{' '}
                                <span className="mono">{shipment.reference}</span>
                              </p>
                              <p className="ship__meta">
                                {shipment.deliveredAt
                                  ? `Delivered ${formatDateTime(shipment.deliveredAt)}`
                                  : promiseLabel(shipment.estimatedDeliveryAt)}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}

                </div>

                <aside className="odetail__side">
                  <section className="card" aria-label="Delivery address">
                    <h2 className="card__title">Deliver to</h2>
                    <p className="addr">
                      <PortalIcon name="pin" size={16} />
                      <span>{detail.deliveryAddress?.label ?? 'the saved address'}</span>
                    </p>
                  </section>

                  {canCancelOrder(detail) ? (
                    <section className="card" aria-label="Cancel order">
                      <h2 className="card__title">Need to cancel?</h2>
                      <p className="muted">
                        You can cancel until the goods leave for delivery. Cancelling releases
                        the stock held for this order and nothing is charged.
                      </p>
                      <label className="sfield">
                        <span className="sfield__label">Reason for cancelling</span>
                        <select
                          value={cancelReason}
                          onChange={(event) => setCancelReason(event.target.value)}
                        >
                          <option value="">Choose a reason</option>
                          {CANCEL_REASONS.map((reason) => (
                            <option key={reason.code} value={reason.code}>
                              {reason.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="sfield">
                        <span className="sfield__label">Add a note (optional)</span>
                        <input
                          value={cancelNote}
                          onChange={(event) => setCancelNote(event.target.value)}
                          maxLength={500}
                          placeholder="Anything else we should know"
                        />
                      </label>
                      <button
                        type="button"
                        className="btn2 btn2--danger"
                        disabled={cancelBusy || cancelReason.length === 0}
                        onClick={cancelSelectedOrder}
                      >
                        Cancel order
                      </button>
                    </section>
                  ) : null}
                </aside>
              </div>
            </article>
          ) : (
            <section className="orders" aria-label="Your orders">
              <header className="pagehead">
                <h1 className="pagehead__title">Your orders</h1>
                <button
                  type="button"
                  className="btn2"
                  onClick={() => refresh({ keepDraft: true })}
                >
                  <PortalIcon name="refresh" size={16} /> Refresh
                </button>
              </header>

              {orders.length === 0 ? (
                <div className="empty">
                  <PortalIcon name="orders" size={28} />
                  <p className="empty__title">No orders yet. Place the first one from the shop.</p>
                  <button type="button" className="cta cta--sm" onClick={() => go('shop')}>
                    Start an order
                  </button>
                </div>
              ) : (
                <ul className="orders__list">
                  {orders.map((order) => (
                    <li key={order.id}>
                      <button
                        type="button"
                        className="ocard"
                        onClick={() => openOrder(order.id)}
                      >
                        <div className="ocard__top">
                          <span className="ocard__num">{order.orderNumber ?? order.reference}</span>
                          <span className={`pill pill--${stageTone(order)}`}>
                            {order.stageLabel}
                          </span>
                        </div>
                        <p className="ocard__meta">
                          Placed {formatDateTime(order.placedAt)} · {order.lineCount}{' '}
                          {order.lineCount === 1 ? 'line' : 'lines'} · {order.totalUnits}{' '}
                          {order.totalUnits === 1 ? 'unit' : 'units'}
                        </p>
                        <div className="ocard__foot">
                          <span className="ocard__eta">
                            <PortalIcon name="truck" size={15} /> {promiseLabel(order.promiseAt)}
                          </span>
                          <span className="ocard__go">
                            View details <PortalIcon name="arrowRight" size={15} />
                          </span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        ) : null}

        {section === 'account' ? (
          <section className="account" aria-label="Account">
            <header className="pagehead">
              <h1 className="pagehead__title">Account</h1>
            </header>

            <div className="account__grid">
              <section className="card">
                <div className="profile__head">
                  <span className="profile__avatar" aria-hidden="true">
                    {initialsFor(customer?.name ?? email)}
                  </span>
                  <div>
                    <h2 className="profile__name">{customer?.name ?? '—'}</h2>
                    <p className="profile__code">
                      Customer code <span className="mono">{customer?.code ?? '—'}</span>
                    </p>
                  </div>
                </div>
                <dl className="facts2">
                  <div>
                    <dt>Contacts</dt>
                    <dd>
                      {(customer?.contacts ?? []).map((contact) => contact.name).join(', ') || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Delivery address</dt>
                    <dd>
                      {selectedAddress
                        ? addressLabel(selectedAddress)
                        : (destination?.label ?? 'No address saved')}
                    </dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{email || '—'}</dd>
                  </div>
                  <div>
                    <dt>Service</dt>
                    <dd>
                      <span className={`pill pill--${readiness?.reachable ? 'good' : 'bad'}`}>
                        {readiness?.reachable ? 'Connected' : 'Not reachable'}
                      </span>
                    </dd>
                  </div>
                </dl>
                <p className="muted">To change your contacts, contact your account manager.</p>
              </section>

              <div className="account__col">
                <section className="card">
                  <h2 className="card__title">Delivery addresses</h2>
                  {addresses.length === 0 ? (
                    <p className="muted">No saved address yet. Add one below.</p>
                  ) : (
                    <ul className="addrlist">
                      {addresses.map((address) => (
                        <li key={address.id} className="addrrow">
                          <span className="addrrow__icon" aria-hidden="true">
                            <PortalIcon name="pin" size={18} />
                          </span>
                          <span className="addrrow__name">{addressLabel(address)}</span>
                          {address.isDefault ? (
                            <span className="pill pill--brand">Default</span>
                          ) : (
                            <button
                              type="button"
                              className="linkbtn"
                              disabled={addressBusy}
                              onClick={() => makeDefaultAddress(address.id)}
                            >
                              Use as default
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <form className="card" aria-label="Add a delivery address" onSubmit={saveAddress}>
                  <h2 className="card__title">Add a delivery address</h2>
                  <label className="sfield">
                    <span className="sfield__label">Name</span>
                    <input
                      value={addressForm.label}
                      onChange={(event) =>
                        setAddressForm((previous) => ({ ...previous, label: event.target.value }))
                      }
                      maxLength={80}
                      placeholder="Warehouse gate 2"
                    />
                  </label>
                  <div className="sfield__pair">
                    <label className="sfield">
                      <span className="sfield__label">Latitude</span>
                      <input
                        value={addressForm.latitude}
                        inputMode="decimal"
                        onChange={(event) =>
                          setAddressForm((previous) => ({
                            ...previous,
                            latitude: event.target.value,
                          }))
                        }
                        placeholder="23.52"
                      />
                    </label>
                    <label className="sfield">
                      <span className="sfield__label">Longitude</span>
                      <input
                        value={addressForm.longitude}
                        inputMode="decimal"
                        onChange={(event) =>
                          setAddressForm((previous) => ({
                            ...previous,
                            longitude: event.target.value,
                          }))
                        }
                        placeholder="87.31"
                      />
                    </label>
                  </div>
                  <p className="muted">
                    Coordinates place the site on the network, the same way your account records it.
                  </p>
                  <button type="submit" className="btn2 btn2--brand" disabled={addressBusy}>
                    Add address
                  </button>
                </form>
              </div>
            </div>
          </section>
        ) : null}
      </main>

      {units > 0 && section !== 'cart' ? (
        <div className="cartbar" role="region" aria-label="Cart">
          <span className="cartbar__text">
            <strong>{units}</strong> {units === 1 ? 'unit' : 'units'} in cart
            {dirty ? ' · unsaved changes' : ''}
          </span>
          <button type="button" className="cartbar__go" onClick={() => go('cart')}>
            Review cart <PortalIcon name="arrowRight" size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
