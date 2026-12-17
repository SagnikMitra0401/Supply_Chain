import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listProducts: vi.fn(async () => ({ ok: true, status: 200, body: { products: [] } })),
  getHubStock: vi.fn(async () => ({ ok: true, status: 200, body: { stock: [] } })),
  getReplenishmentSuggestions: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { suggestions: [], reason: 'DESTINATION_IS_MAJOR' },
  })),
  getInventoryOverview: vi.fn(),
  getHubMovements: vi.fn(),
  listStockTransfers: vi.fn(async () => ({ ok: true, status: 200, body: { transfers: [] } })),
  createStockTransfer: vi.fn(),
  receiveTransfer: vi.fn(),
  createProduct: vi.fn(),
  receiveStock: vi.fn(),
  writeOffStock: vi.fn(),
  errorMessage: () => 'The request failed.',
}));

vi.mock('../../src/api/client.js', () => api);

import InventoryView from '../../src/fulfillment/InventoryView.jsx';

const HUBS = [
  { id: 'hub-major', name: 'Pune Major', tier: 'major', effectiveRole: 'major' },
  { id: 'hub-minor', name: 'Nashik Minor', tier: 'local', effectiveRole: 'minor' },
];

const OVERVIEW = {
  mode: 'live',
  asOf: '2026-12-16T10:00:00.000Z',
  totals: {
    hubs: 2,
    zones: 1,
    products: 2,
    onHand: 60,
    available: 48,
    lowStock: 1,
    inTransitUnits: 4,
  },
  zones: [
    {
      id: 'zone-west',
      name: 'West',
      hubs: [
        {
          id: 'hub-major',
          name: 'Pune Major',
          role: 'major',
          zoneId: 'zone-west',
          zoneName: 'West',
          onHand: 50,
          available: 40,
          lowStockCount: 0,
          stockLines: 1,
          inTransitUnits: 0,
        },
        {
          id: 'hub-minor',
          name: 'Nashik Minor',
          role: 'minor',
          zoneId: 'zone-west',
          zoneName: 'West',
          onHand: 10,
          available: 8,
          lowStockCount: 1,
          stockLines: 1,
          inTransitUnits: 4,
        },
      ],
      totals: { onHand: 60, available: 48, lowStockCount: 1, inTransitUnits: 4 },
    },
  ],
  unassigned: [],
  products: [
    {
      id: 'p1',
      sku: 'REPL-1',
      name: 'Replenished part',
      unit: 'each',
      reorderPointUnits: 10,
      totalOnHand: 60,
      totalAvailable: 48,
      hubs: [
        {
          hubId: 'hub-major',
          onHand: 50,
          reserved: 0,
          allocated: 0,
          available: 40,
          stocked: true,
          low: false,
          reorderPointUnits: 10,
          inTransitUnits: 0,
        },
        {
          hubId: 'hub-minor',
          onHand: 10,
          reserved: 0,
          allocated: 2,
          available: 8,
          stocked: true,
          low: true,
          reorderPointUnits: 10,
          inTransitUnits: 4,
        },
      ],
    },
    {
      id: 'p2',
      sku: 'REPL-2',
      name: 'Second part',
      unit: 'each',
      reorderPointUnits: null,
      totalOnHand: 0,
      totalAvailable: 0,
      hubs: [],
    },
  ],
};

const MOVEMENTS = {
  hubId: 'hub-minor',
  hubName: 'Nashik Minor',
  movements: [
    {
      id: 'm2',
      type: 'write_off',
      reason: 'damaged',
      direction: -1,
      quantity: 2,
      sku: 'REPL-1',
      productName: 'Replenished part',
      storageAreaName: 'Nashik Store',
      lotCode: 'LOT-1',
      occurredAt: '2026-12-15T10:00:00.000Z',
    },
    {
      id: 'm1',
      type: 'receipt',
      reason: null,
      direction: 1,
      quantity: 20,
      sku: 'REPL-1',
      productName: 'Replenished part',
      storageAreaName: 'Nashik Store',
      lotCode: 'LOT-1',
      occurredAt: '2026-12-14T10:00:00.000Z',
    },
  ],
};

describe('network stock overview and ledger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.getInventoryOverview.mockResolvedValue({ ok: true, status: 200, body: OVERVIEW });
    api.getHubMovements.mockResolvedValue({ ok: true, status: 200, body: MOVEMENTS });
    api.getHubStock.mockResolvedValue({ ok: true, status: 200, body: { stock: [] } });
  });

  it('shows zone totals and marks the one low hub line and its inbound stock', async () => {
    render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite={false} />);

    const panel = await screen.findByRole('region', { name: 'Stock across the network' });
    await within(panel).findByText('60 units on hand · 48 available · 1 low line · 4 units in transit between hubs');

    const hubRow = within(panel)
      .getByRole('button', { name: 'Show stock at Nashik Minor' })
      .closest('tr');
    expect(within(hubRow).getByText('Minor')).toBeTruthy();
    expect(within(hubRow).getByText('West')).toBeTruthy();
    expect(within(hubRow).getByText('1 low')).toBeTruthy();
    expect(within(hubRow).getByText('+4')).toBeTruthy();

    const productRow = within(panel).getByText('Replenished part').closest('tr');
    expect(within(productRow).getByText('low')).toBeTruthy();
    expect(within(productRow).getByText('+4 in transit')).toBeTruthy();
    const secondRow = within(panel).getByText('Second part').closest('tr');
    expect(within(secondRow).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('switches the selected hub from the network table and reads that hub ledger', async () => {
    render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite={false} />);

    await screen.findByRole('region', { name: 'Stock across the network' });
    await waitFor(() => expect(api.getHubMovements).toHaveBeenCalledWith('hub-major'));

    fireEvent.click(screen.getByRole('button', { name: 'Show stock at Nashik Minor' }));

    await waitFor(() => expect(api.getHubStock).toHaveBeenCalledWith('hub-minor'));
    await waitFor(() => expect(api.getHubMovements).toHaveBeenCalledWith('hub-minor'));
    expect(await screen.findByText('Stock at Nashik Minor')).toBeTruthy();

    const ledger = await screen.findByRole('region', { name: 'Recent stock movements' });
    await within(ledger).findByText('Write-off (damaged)');
    expect(within(ledger).getByText('-2')).toBeTruthy();
    expect(within(ledger).getByText('Receipt')).toBeTruthy();
    expect(within(ledger).getByText('+20')).toBeTruthy();
    expect(within(ledger).getAllByText('Nashik Store').length).toBe(2);
  });

  it('reports a failed overview without hiding the hub stock panels', async () => {
    api.getInventoryOverview.mockResolvedValue({
      ok: false,
      status: 503,
      body: { error: { message: 'Inventory overview is unavailable.' } },
    });

    render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite={false} />);

    expect(await screen.findByText('The request failed.')).toBeTruthy();
    expect(await screen.findByText('Stock at Pune Major')).toBeTruthy();
  });
});
