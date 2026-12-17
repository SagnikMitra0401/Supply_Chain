import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listProducts: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      products: [{ id: 'p1', sku: 'REPL-1', name: 'Replenished part', unit: 'each' }],
    },
  })),
  getHubStock: vi.fn(async () => ({ ok: true, status: 200, body: { stock: [] } })),
  getReplenishmentSuggestions: vi.fn(),
  getInventoryOverview: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      totals: { hubs: 2, zones: 1, products: 1, onHand: 0, available: 0, lowStock: 0, inTransitUnits: 0 },
      zones: [],
      unassigned: [],
      products: [],
    },
  })),
  getHubMovements: vi.fn(async () => ({ ok: true, status: 200, body: { movements: [] } })),
  listStockTransfers: vi.fn(),
  createStockTransfer: vi.fn(),
  receiveTransfer: vi.fn(),
  createProduct: vi.fn(),
  receiveStock: vi.fn(),
  writeOffStock: vi.fn(),
  errorMessage: (result) => result?.body?.error?.message ?? 'The request failed.',
}));

vi.mock('../../src/api/client.js', () => api);

import InventoryView from '../../src/fulfillment/InventoryView.jsx';

const HUBS = [
  { id: 'hub-major', name: 'Pune Major', tier: 'major' },
  { id: 'hub-minor', name: 'Nashik Minor', tier: 'local' },
];

const SUGGESTED = {
  hubId: 'hub-minor',
  hubName: 'Nashik Minor',
  role: 'minor',
  sourceHubId: 'hub-major',
  sourceHubName: 'Pune Major',
  productsBelowPoint: 1,
  reason: null,
  reasonMessage: null,
  suggestions: [
    {
      productId: 'p1',
      sku: 'REPL-1',
      productName: 'Replenished part',
      fromHubId: 'hub-major',
      toHubId: 'hub-minor',
      quantity: 6,
      reason: 'BELOW_REORDER_POINT',
      reorderPointUnits: 10,
      basis: '4 available at Nashik Minor, below the reorder point of 10. Pune Major has 20 available.',
    },
  ],
};

const OPEN_TRANSFER = {
  id: 't1',
  reference: 'ST-2026-000002',
  mode: 'live',
  status: 'in_transit',
  productId: 'p1',
  sku: 'REPL-1',
  productName: 'Replenished part',
  quantity: 6,
  fromHubId: 'hub-major',
  fromHubName: 'Pune Major',
  toHubId: 'hub-minor',
  toHubName: 'Nashik Minor',
  currentHopIndex: 0,
  hops: [
    {
      index: 0,
      fromHubId: 'hub-major',
      fromHubName: 'Pune Major',
      toHubId: 'hub-minor',
      toHubName: 'Nashik Minor',
      status: 'in_transit',
    },
  ],
  legs: [
    {
      id: 'leg-1',
      reference: 'ST-2026-000002-H1-P1',
      status: 'created',
      hopIndex: 0,
      partIndex: 1,
      partCount: 2,
      quantity: 4,
      fromHubId: 'hub-major',
      toHubId: 'hub-minor',
    },
    {
      id: 'leg-2',
      reference: 'ST-2026-000002-H1-P2',
      status: 'created',
      hopIndex: 0,
      partIndex: 2,
      partCount: 2,
      quantity: 2,
      fromHubId: 'hub-major',
      toHubId: 'hub-minor',
    },
  ],
};

describe('stock transfers in the Stock tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getReplenishmentSuggestions.mockResolvedValue({
      ok: true,
      status: 200,
      body: SUGGESTED,
    });
    api.listStockTransfers.mockResolvedValue({ ok: true, status: 200, body: { transfers: [] } });
  });

  it('sends a pre-filled transfer from a replenishment suggestion and refreshes the hub', async () => {
    api.createStockTransfer.mockResolvedValue({
      ok: true,
      status: 201,
      body: {
        id: 't2',
        reference: 'ST-2026-000003',
        quantity: 6,
        fromHubName: 'Pune Major',
        toHubName: 'Nashik Minor',
      },
    });
    // The selected hub defaults to the first one; choose the minor from the form
    // after opening it from the suggestion.
    render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite />);

    const sendButton = await screen.findByRole('button', {
      name: 'Send transfer for REPL-1',
    });
    fireEvent.click(sendButton);

    const form = screen.getByRole('form', { name: 'Send stock transfer' });
    expect(within(form).getByLabelText('Product').value).toBe('p1');
    expect(within(form).getByLabelText('From hub').value).toBe('hub-major');
    expect(within(form).getByLabelText('To hub').value).toBe('hub-minor');
    expect(within(form).getByLabelText('Quantity').value).toBe('6');

    fireEvent.click(within(form).getByRole('button', { name: 'Send stock transfer' }));

    await waitFor(() =>
      expect(api.createStockTransfer).toHaveBeenCalledWith({
        productId: 'p1',
        fromHubId: 'hub-major',
        toHubId: 'hub-minor',
        quantity: 6,
        mode: 'live',
        suggestionBasis: 'BELOW_REORDER_POINT',
      }),
    );
    expect(await screen.findByText(/Transfer ST-2026-000003 created/)).toBeTruthy();
    expect(screen.queryByRole('form', { name: 'Send stock transfer' })).toBeNull();
    await waitFor(() => expect(api.getReplenishmentSuggestions).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(api.listStockTransfers).toHaveBeenCalledTimes(2));
  });

  it('lists a transfer for the hub and receives one part at a time', async () => {
    api.getReplenishmentSuggestions.mockResolvedValue({
      ok: true,
      status: 200,
      body: { hubId: 'hub-minor', sourceHubId: 'hub-major', suggestions: [], reason: null },
    });
    api.listStockTransfers.mockResolvedValue({
      ok: true,
      status: 200,
      body: { transfers: [OPEN_TRANSFER] },
    });
    api.receiveTransfer.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        shipment: { id: 'leg-1', status: 'delivered' },
        orderId: null,
        stockTransferId: 't1',
        hopComplete: false,
        remainingParts: 1,
      },
    });

    render(
      <InventoryView
        hubs={[HUBS[1], HUBS[0]]}
        storageAreas={[]}
        canWrite
      />,
    );

    const panel = await screen.findByRole('region', { name: 'Stock transfers' });
    await within(panel).findByText('ST-2026-000002');
    expect(within(panel).getByText('In transit')).toBeTruthy();
    expect(within(panel).getByText(/Pune Major → Nashik Minor/)).toBeTruthy();

    fireEvent.click(
      within(panel).getByRole('button', {
        name: 'Receive ST-2026-000002-H1-P1 at Nashik Minor',
      }),
    );

    await waitFor(() => expect(api.receiveTransfer).toHaveBeenCalledWith('leg-1'));
    expect(
      await screen.findByText(
        'Received ST-2026-000002-H1-P1 at Nashik Minor. 1 part(s) of this hop are still in transit.',
      ),
    ).toBeTruthy();
    await waitFor(() => expect(api.listStockTransfers).toHaveBeenCalledTimes(2));
  });

  it('hides transfer actions from a read-only role', async () => {
    api.getReplenishmentSuggestions.mockResolvedValue({
      ok: true,
      status: 200,
      body: { ...SUGGESTED, hubId: 'hub-minor' },
    });
    api.listStockTransfers.mockResolvedValue({
      ok: true,
      status: 200,
      body: { transfers: [OPEN_TRANSFER] },
    });

    render(<InventoryView hubs={[HUBS[1], HUBS[0]]} storageAreas={[]} canWrite={false} />);

    const panel = await screen.findByRole('region', { name: 'Stock transfers' });
    await within(panel).findByText('ST-2026-000002');
    expect(screen.queryByRole('button', { name: /Send transfer for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'New transfer' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Receive / })).toBeNull();
  });
});
