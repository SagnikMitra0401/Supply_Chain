import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  addPortalAddress: vi.fn(),
  cancelPortalOrder: vi.fn(),
  createPortalOrder: vi.fn(),
  getPortalAddresses: vi.fn(),
  getPortalCart: vi.fn(),
  getPortalCatalogue: vi.fn(),
  getPortalOrder: vi.fn(),
  listPortalOrders: vi.fn(),
  postPortalPreview: vi.fn(),
  savePortalCart: vi.fn(),
  setDefaultPortalAddress: vi.fn(),
}));

const CATALOGUE_RESPONSE = {
  ok: true,
  status: 200,
  body: {
    customer: {
      id: 'c1',
      code: 'ACME',
      name: 'Acme Retail',
      contacts: [{ name: 'Asha Rao' }],
      defaultDestination: { label: 'Acme Kolkata store' },
    },
    destination: { label: 'Acme Kolkata store' },
    products: [{ id: 'p1', sku: 'SKU-1', name: 'Test Product', unit: 'kg', availabilityBand: 'in_stock' }],
  },
};

const EMPTY_CART_RESPONSE = {
  ok: true,
  status: 200,
  body: { cart: { version: 0, lines: [], totalUnits: 0 } },
};

vi.mock('../../src/api/client.js', () => ({
  addPortalAddress: api.addPortalAddress,
  cancelPortalOrder: api.cancelPortalOrder,
  createPortalOrder: api.createPortalOrder,
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
  getPortalAddresses: api.getPortalAddresses,
  getPortalCart: api.getPortalCart,
  getPortalCatalogue: api.getPortalCatalogue,
  getPortalOrder: api.getPortalOrder,
  listPortalOrders: api.listPortalOrders,
  postPortalPreview: api.postPortalPreview,
  savePortalCart: api.savePortalCart,
  setDefaultPortalAddress: api.setDefaultPortalAddress,
}));

import PortalApp from '../../src/portal/PortalApp.jsx';

const SESSION = {
  user: { email: 'acme@portal.test' },
  activeOrganizationId: 'org-1',
  organizations: [{ id: 'org-1', name: 'Portal Logistics', role: 'customer' }],
};

function renderPortal() {
  return render(
    <PortalApp
      session={SESSION}
      activeOrganization={{ name: 'Portal Logistics', role: 'customer' }}
      readiness={{ reachable: true }}
      onSignOut={() => {}}
    />,
  );
}

async function addItemAndSave() {
  fireEvent.click(await screen.findByRole('button', { name: /Test Product/ }));
  openCart();
  fireEvent.click(screen.getByRole('button', { name: 'Save cart' }));
  await waitFor(() => expect(api.savePortalCart).toHaveBeenCalled());
}

function openCart() {
  fireEvent.click(screen.getByRole('button', { name: /^Cart/ }));
}

const ORDER_SUMMARY = {
  id: 'o1',
  orderNumber: 'ORD-2026-000042',
  reference: 'ACME-OLD',
  stage: 'received',
  stageLabel: 'Order received',
  promiseAt: null,
  totalUnits: 2,
  lineCount: 1,
};

function makeOrderDetail(overrides = {}) {
  return {
    id: 'o1',
    orderNumber: 'ORD-2026-000042',
    reference: 'ACME-OLD',
    stage: 'received',
    stageLabel: 'Order received',
    promiseAt: null,
    placedAt: '2026-12-14T08:00:00.000Z',
    estimate: { at: null, basis: null },
    latestAt: '2026-12-14T08:00:00.000Z',
    view: {
      delayed: false,
      note: 'Waiting for a planner to confirm the delivery.',
      steps: [
        { key: 'received', label: 'Order received', status: 'current', at: '2026-12-14T08:00:00.000Z' },
        { key: 'preparing', label: 'Preparing', status: 'pending', at: null },
        { key: 'in_transit', label: 'In transit', status: 'pending', at: null },
        { key: 'at_local_hub', label: 'At your local hub', status: 'pending', at: null },
        { key: 'out_for_delivery', label: 'Out for delivery', status: 'pending', at: null },
        { key: 'delivered', label: 'Delivered', status: 'pending', at: null },
      ],
    },
    timeline: [{ label: 'Order received', at: '2026-12-14T08:00:00.000Z', note: null }],
    cancellation: null,
    shipments: [],
    deliveryAddress: { id: 'a1', label: 'Chennai site' },
    lines: [{ productId: 'p1', sku: 'SKU-1', name: 'Test Product', quantity: 2 }],
    ...overrides,
  };
}

async function openFirstOrder() {
  await screen.findByText('Acme Retail');
  fireEvent.click(screen.getByRole('button', { name: /^Orders/ }));
  fireEvent.click(await screen.findByText('ORD-2026-000042'));
  return screen.findByRole('heading', { name: 'ORD-2026-000042' });
}

describe('customer portal cart', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getPortalCart.mockResolvedValue(EMPTY_CART_RESPONSE);
    api.getPortalCatalogue.mockResolvedValue(CATALOGUE_RESPONSE);
    api.getPortalAddresses.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        addresses: [
          { id: 'a1', label: 'Acme Kolkata store', isDefault: true },
          { id: 'a2', label: 'Acme warehouse 2', isDefault: false },
        ],
        defaultAddressId: 'a1',
      },
    });
    api.listPortalOrders.mockResolvedValue({ ok: true, status: 200, body: { orders: [] } });
    api.savePortalCart.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        cart: {
          version: 1,
          totalUnits: 1,
          lines: [
            { productId: 'p1', sku: 'SKU-1', name: 'Test Product', unit: 'kg', quantity: 1 },
          ],
        },
      },
    });
    api.postPortalPreview.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        sourcing: {
          fullyCovered: true,
          basis: 'coverage',
          promise: { estimateAt: '2026-12-20T10:00:00.000Z', basis: 'service' },
          nearestDistanceKm: 0,
          lines: [{ productId: 'p1', quantity: 1, covered: 1, missing: 0 }],
        },
      },
    });
  });

  it('shows the catalogue with a band, and the cart starts empty', async () => {
    renderPortal();

    expect(await screen.findByText('Acme Retail')).toBeTruthy();
    expect(screen.getByText('In stock')).toBeTruthy();
    expect(screen.getByText(/Order goods for Acme Kolkata store/)).toBeTruthy();
    expect(screen.queryByText(/hub/i)).toBeNull();

    openCart();
    expect(screen.getByText(/The cart is empty/i)).toBeTruthy();
  });

  it('shows a cart badge, a cart bar and filters the catalogue by search', async () => {
    api.getPortalCatalogue.mockResolvedValue({
      ...CATALOGUE_RESPONSE,
      body: {
        ...CATALOGUE_RESPONSE.body,
        products: [
          ...CATALOGUE_RESPONSE.body.products,
          { id: 'p2', sku: 'GASKET-9', name: 'Rubber gasket', unit: 'pc', availabilityBand: 'in_stock' },
        ],
      },
    });

    renderPortal();
    await screen.findByText('Test Product');

    fireEvent.click(screen.getByRole('button', { name: 'Add Test Product to cart' }));
    expect(screen.getByRole('button', { name: 'Cart, 1 unit' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Cart' }).textContent).toMatch(/1 unit in cart/);

    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'gasket' } });
    expect(screen.getByText('Rubber gasket')).toBeTruthy();
    expect(screen.queryByText('Test Product')).toBeNull();
    expect(screen.getByText('1 of 2 products')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search products'), { target: { value: 'zzz' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByText('Test Product')).toBeTruthy();
  });

  it('puts item, measure and quantity in one editable cart and saves it as a whole', async () => {
    renderPortal();
    await addItemAndSave();

    const shown = api.savePortalCart.mock.calls[0];
    expect(shown[0]).toBe(0);
    expect(shown[1]).toEqual([{ productId: 'p1', quantity: 1 }]);

    expect(screen.getByText(/per kg/)).toBeTruthy();
    expect(screen.getByLabelText('Quantity for Test Product').value).toBe('1');
  });

  it('blocks the order while the cart has unsaved changes', async () => {
    renderPortal();
    await screen.findByText('Test Product');

    fireEvent.click(screen.getByRole('button', { name: /Test Product/ }));
    openCart();

    expect(screen.getByRole('button', { name: 'Place order' }).disabled).toBe(true);
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
    expect(api.createPortalOrder).not.toHaveBeenCalled();
  });

  it('places the order only after a saved cart and a covered check', async () => {
    api.createPortalOrder.mockResolvedValue({
      ok: true,
      status: 201,
      body: { order: { id: 'o1', reference: 'ACME-1' }, cart: { version: 2, lines: [] } },
    });

    renderPortal();
    await addItemAndSave();

    fireEvent.click(screen.getByRole('button', { name: 'Check delivery' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Place order' }).disabled).toBe(false),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));

    await waitFor(() => expect(api.createPortalOrder).toHaveBeenCalled());
    // The saved version is part of the order request, not the browser's lines.
    expect(api.createPortalOrder.mock.calls[0][0]).toEqual({ version: 1, addressId: 'a1' });
  });

  it('prices and places the order for the chosen saved address', async () => {
    api.createPortalOrder.mockResolvedValue({
      ok: true,
      status: 201,
      body: { order: { id: 'o1', reference: 'ACME-1' }, cart: { version: 2, lines: [] } },
    });

    renderPortal();
    await addItemAndSave();

    const picker = await screen.findByLabelText('Delivery address');
    fireEvent.change(picker, { target: { value: 'a2' } });
    await waitFor(() => expect(api.getPortalCatalogue).toHaveBeenCalledWith('a2'));

    fireEvent.click(screen.getByRole('button', { name: 'Check delivery' }));
    await waitFor(() => expect(api.postPortalPreview).toHaveBeenCalled());
    expect(api.postPortalPreview.mock.calls[0][0]).toMatchObject({ addressId: 'a2' });

    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(api.createPortalOrder).toHaveBeenCalled());
    expect(api.createPortalOrder.mock.calls[0][0]).toMatchObject({
      version: 1,
      addressId: 'a2',
    });
  });

  it('adds a saved address from the account area and refuses an empty one', async () => {
    api.addPortalAddress.mockResolvedValue({
      ok: true,
      status: 201,
      body: { address: { id: 'a3', label: 'New gate', isDefault: false } },
    });

    renderPortal();
    await screen.findByText('Acme Retail');
    fireEvent.click(screen.getByRole('button', { name: /^Account/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Add address' }));
    expect(screen.getByText('Give this address a name.')).toBeTruthy();
    expect(api.addPortalAddress).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New gate' } });
    fireEvent.change(screen.getByLabelText('Latitude'), { target: { value: '23.52' } });
    fireEvent.change(screen.getByLabelText('Longitude'), { target: { value: '87.31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add address' }));

    await waitFor(() => expect(api.addPortalAddress).toHaveBeenCalled());
    expect(api.addPortalAddress.mock.calls[0][0]).toEqual({
      label: 'New gate',
      point: { type: 'Point', coordinates: [87.31, 23.52] },
    });
  });

  it('refuses to order an uncovered cart', async () => {
    api.postPortalPreview.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: {
        sourcing: {
          fullyCovered: false,
          basis: 'coverage',
          promise: null,
          nearestDistanceKm: 120,
          lines: [{ productId: 'p1', quantity: 1, covered: 0, missing: 1 }],
        },
      },
    });

    renderPortal();
    await addItemAndSave();

    fireEvent.click(screen.getByRole('button', { name: 'Check delivery' }));
    await waitFor(() => expect(screen.getByText(/cannot be covered/i)).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Place order' }).disabled).toBe(true);
  });

  it('keeps unsaved edits when a slow cart read finishes after them', async () => {
    api.createPortalOrder.mockResolvedValue({
      ok: true,
      status: 201,
      body: { order: { id: 'o1', reference: 'ACME-1' }, cart: { version: 2, lines: [] } },
    });

    renderPortal();
    await addItemAndSave();

    fireEvent.click(screen.getByRole('button', { name: 'Check delivery' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Place order' }).disabled).toBe(false),
    );

    // The refresh after placing the order reads the cart slowly. The customer
    // edits the new cart before that read comes back.
    let resolveCart;
    api.getPortalCart.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCart = resolve;
        }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await waitFor(() => expect(api.createPortalOrder).toHaveBeenCalled());

    // The placed order cleared the cart, so the customer starts a new one.
    fireEvent.click(screen.getByRole('button', { name: /^Shop/ }));
    fireEvent.click(screen.getByRole('button', { name: /Add Test Product to cart/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Test Product quantity' }));

    await act(async () => {
      resolveCart({
        ok: true,
        status: 200,
        body: { cart: { version: 2, lines: [], totalUnits: 0 } },
      });
    });

    // The empty server cart must not replace the two units the customer typed.
    expect(screen.getByLabelText('Quantity for Test Product').value).toBe('2');
    openCart();
    expect(screen.getByLabelText('Quantity for Test Product').value).toBe('2');
    expect(screen.getByRole('button', { name: 'Save cart' }).disabled).toBe(false);
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
  });

  it('fills the cart from a past order and names an item that is gone', async () => {
    api.listPortalOrders.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        orders: [
          {
            id: 'o1',
            orderNumber: 'ORD-2026-000042',
            reference: 'ACME-OLD',
            stage: 'delivered',
            stageLabel: 'Delivered',
            promiseAt: null,
            totalUnits: 3,
            lineCount: 2,
          },
        ],
      },
    });
    api.getPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        order: {
          id: 'o1',
          orderNumber: 'ORD-2026-000042',
          reference: 'ACME-OLD',
          stage: 'delivered',
          stageLabel: 'Delivered',
          promiseAt: null,
          view: { steps: [], delayed: false, note: 'Delivered.' },
          shipments: [],
          timeline: [],
          deliveryAddress: { id: 'a1', label: 'Acme Kolkata store' },
          lines: [
            { productId: 'p1', name: 'Test Product', quantity: 2 },
            { productId: 'gone', name: 'Old gasket', quantity: 1 },
          ],
        },
      },
    });
    api.savePortalCart.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        cart: {
          version: 1,
          totalUnits: 2,
          lines: [
            { productId: 'p1', sku: 'SKU-1', name: 'Test Product', unit: 'kg', quantity: 2 },
          ],
        },
      },
    });

    renderPortal();
    await screen.findByText('Acme Retail');
    fireEvent.click(screen.getByRole('button', { name: /^Orders/ }));
    fireEvent.click(await screen.findByText('ORD-2026-000042'));
    await screen.findByText('Order again');
    fireEvent.click(screen.getByRole('button', { name: 'Order again' }));

    await waitFor(() => expect(api.savePortalCart).toHaveBeenCalled());
    // The cart is written at the version it read, from the order's product ids.
    expect(api.savePortalCart.mock.calls[0]).toEqual([0, [{ productId: 'p1', quantity: 2 }]]);
    await screen.findByText(/Not listed any more: Old gasket/);
    expect(screen.getByLabelText('Quantity for Test Product').value).toBe('2');
  });

  it('opens an order from the list and returns to it with All orders', async () => {
    api.listPortalOrders.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        orders: [
          {
            id: 'o1',
            orderNumber: 'ORD-2026-000042',
            reference: 'ACME-OLD',
            stage: 'dispatched',
            stageLabel: 'Dispatched',
            promiseAt: null,
            totalUnits: 2,
            lineCount: 1,
          },
        ],
      },
    });
    api.getPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        order: {
          id: 'o1',
          orderNumber: 'ORD-2026-000042',
          reference: 'ACME-OLD',
          stage: 'dispatched',
          stageLabel: 'Dispatched',
          promiseAt: null,
          view: {
            steps: [{ key: 'placed', label: 'Order placed', status: 'done', at: null }],
            delayed: false,
            note: 'On the way.',
          },
          shipments: [],
          timeline: [],
          deliveryAddress: { id: 'a1', label: 'Acme Kolkata store' },
          lines: [{ productId: 'p1', sku: 'SKU-1', name: 'Test Product', quantity: 2 }],
        },
      },
    });

    renderPortal();
    await screen.findByText('Acme Retail');
    fireEvent.click(screen.getByRole('button', { name: /^Orders/ }));
    fireEvent.click(await screen.findByText('ORD-2026-000042'));

    expect(await screen.findByRole('heading', { name: 'ORD-2026-000042' })).toBeTruthy();
    expect(screen.getByText('On the way.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'All orders' }));
    expect(screen.getByRole('heading', { name: 'Your orders' })).toBeTruthy();
  });

  it('cancels an order with a chosen reason and says what will happen', async () => {
    const cancellableOrder = {
      id: 'o1',
      orderNumber: 'ORD-2026-000042',
      reference: 'ACME-OLD',
      stage: 'received',
      stageLabel: 'Order received',
      promiseAt: null,
      view: {
        steps: [{ key: 'received', label: 'Order received', status: 'current', at: null }],
        delayed: false,
        note: 'Waiting for a planner to confirm the delivery.',
      },
      shipments: [],
      timeline: [],
      cancellation: null,
      deliveryAddress: { id: 'a1', label: 'Acme Kolkata store' },
      lines: [{ productId: 'p1', sku: 'SKU-1', name: 'Test Product', quantity: 2 }],
    };
    api.listPortalOrders.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        orders: [
          {
            id: 'o1',
            orderNumber: 'ORD-2026-000042',
            reference: 'ACME-OLD',
            stage: 'received',
            stageLabel: 'Order received',
            promiseAt: null,
            totalUnits: 2,
            lineCount: 1,
          },
        ],
      },
    });
    api.getPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: { order: cancellableOrder },
    });
    api.cancelPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        order: {
          ...cancellableOrder,
          stage: 'cancelled',
          stageLabel: 'Cancelled',
          cancellation: {
            reasonCode: 'wrong_items',
            reasonLabel: 'Wrong items or quantities',
            note: 'Sent to the wrong site',
            at: '2026-12-15T10:00:00.000Z',
          },
          timeline: [
            {
              label: 'Cancelled: Wrong items or quantities',
              at: '2026-12-15T10:00:00.000Z',
              note: 'Sent to the wrong site',
            },
          ],
        },
      },
    });

    renderPortal();
    await screen.findByText('Acme Retail');
    fireEvent.click(screen.getByRole('button', { name: /^Orders/ }));
    fireEvent.click(await screen.findByText('ORD-2026-000042'));

    const reason = await screen.findByLabelText('Reason for cancelling');
    expect([...reason.options].map((option) => option.textContent)).toEqual([
      'Choose a reason',
      'Ordered by mistake',
      'Wrong items or quantities',
      'No longer needed',
      'Duplicate order',
      'Other reason',
    ]);
    expect(
      screen.getByText(/releases the stock held for this order and nothing is charged/i),
    ).toBeTruthy();
    const cancelButton = screen.getByRole('button', { name: 'Cancel order' });
    expect(cancelButton.disabled).toBe(true);

    fireEvent.change(reason, { target: { value: 'wrong_items' } });
    fireEvent.change(screen.getByLabelText('Add a note (optional)'), {
      target: { value: ' Sent to the wrong site ' },
    });
    expect(cancelButton.disabled).toBe(false);
    fireEvent.click(cancelButton);

    await waitFor(() => expect(api.cancelPortalOrder).toHaveBeenCalled());
    expect(api.cancelPortalOrder.mock.calls[0]).toEqual([
      'o1',
      'wrong_items',
      'Sent to the wrong site',
    ]);
    expect(
      await screen.findByText(
        /is cancelled\. The stock held for it is released and nothing is charged\./,
      ),
    ).toBeTruthy();
    expect(screen.getByText('Cancelled: Wrong items or quantities')).toBeTruthy();
    expect(screen.getByText('Sent to the wrong site')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull();
  });

  it('C12: shows one Track panel with the estimate, its basis and each milestone once', async () => {
    api.listPortalOrders.mockResolvedValue({ ok: true, status: 200, body: { orders: [ORDER_SUMMARY] } });
    api.getPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        order: makeOrderDetail({
          stage: 'out_for_delivery',
          stageLabel: 'Out for delivery',
          promiseAt: '2026-12-16T12:00:00.000Z',
          estimate: { at: '2026-12-16T12:00:00.000Z', basis: 'service' },
          latestAt: '2026-12-16T09:00:00.000Z',
          view: {
            delayed: false,
            note: 'Your order is on the last leg to your address.',
            steps: [
              { key: 'received', label: 'Order received', status: 'done', at: '2026-12-14T08:00:00.000Z' },
              { key: 'preparing', label: 'Preparing', status: 'done', at: '2026-12-14T09:00:00.000Z' },
              { key: 'in_transit', label: 'In transit', status: 'done', at: '2026-12-15T06:00:00.000Z' },
              { key: 'at_local_hub', label: 'At your local hub', status: 'done', at: '2026-12-15T18:00:00.000Z' },
              { key: 'out_for_delivery', label: 'Out for delivery', status: 'current', at: '2026-12-16T09:00:00.000Z' },
              { key: 'delivered', label: 'Delivered', status: 'pending', at: null },
            ],
          },
          timeline: [
            { label: 'Order received', at: '2026-12-14T08:00:00.000Z', note: null },
            { label: 'Preparing', at: '2026-12-14T09:00:00.000Z', note: null },
            { label: 'In transit', at: '2026-12-15T06:00:00.000Z', note: null },
            { label: 'At your local hub', at: '2026-12-15T18:00:00.000Z', note: null },
            { label: 'Out for delivery', at: '2026-12-16T09:00:00.000Z', note: null },
          ],
        }),
      },
    });

    renderPortal();
    await openFirstOrder();

    expect(screen.getByRole('heading', { name: 'Track' })).toBeTruthy();
    const track = screen.getByRole('region', { name: 'Track' });
    expect(screen.getByText(/^Estimated /)).toBeTruthy();
    expect(screen.getByText('Based on the transport service time.')).toBeTruthy();
    expect(screen.getByText('Your order is on the last leg to your address.')).toBeTruthy();
    expect(screen.getByText(/Latest update:/)).toBeTruthy();
    expect(screen.getByLabelText('Order 75% complete')).toBeTruthy();

    // One milestone list: each stage appears once and there is no second history card.
    expect(screen.queryByRole('heading', { name: 'History' })).toBeNull();
    for (const label of [
      'Order received',
      'Preparing',
      'In transit',
      'At your local hub',
      'Out for delivery',
      'Delivered',
    ]) {
      expect(within(track).getAllByText(label)).toHaveLength(1);
    }
  });

  it('C12: says plainly when an order has no estimate yet', async () => {
    api.listPortalOrders.mockResolvedValue({ ok: true, status: 200, body: { orders: [ORDER_SUMMARY] } });
    api.getPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: { order: makeOrderDetail() },
    });

    renderPortal();
    await openFirstOrder();

    expect(screen.getByText('No estimate yet')).toBeTruthy();
    expect(
      screen.getByText('We post an estimate as soon as a delivery leg is planned.'),
    ).toBeTruthy();
  });

  it('C12: refreshes an open order every 30 seconds while the tab is visible', async () => {
    api.listPortalOrders.mockResolvedValue({ ok: true, status: 200, body: { orders: [ORDER_SUMMARY] } });
    api.getPortalOrder.mockResolvedValue({
      ok: true,
      status: 200,
      body: { order: makeOrderDetail() },
    });

    renderPortal();
    await screen.findByText('Acme Retail');
    fireEvent.click(screen.getByRole('button', { name: /^Orders/ }));
    await screen.findByText('ORD-2026-000042');
    expect(api.getPortalOrder).not.toHaveBeenCalled();

    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      fireEvent.click(screen.getByText('ORD-2026-000042'));
      await screen.findByRole('heading', { name: 'ORD-2026-000042' });
      expect(api.getPortalOrder).toHaveBeenCalledTimes(1);

      await act(async () => {
        vi.advanceTimersByTime(30_000);
      });
      await waitFor(() => expect(api.getPortalOrder).toHaveBeenCalledTimes(2));

      // A hidden tab does not poll.
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      await act(async () => {
        vi.advanceTimersByTime(30_000);
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(api.getPortalOrder).toHaveBeenCalledTimes(2);
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      vi.useRealTimers();
    }
  });

  it('opens the orders area with its empty state', async () => {
    renderPortal();
    await screen.findByText('Acme Retail');

    fireEvent.click(screen.getByRole('button', { name: /^Orders/ }));

    expect(screen.getByText(/No orders yet\. Place the first one/i)).toBeTruthy();
  });
});
