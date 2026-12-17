import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listProducts: vi.fn(async () => ({ ok: true, status: 200, body: { products: [] } })),
  getHubStock: vi.fn(async () => ({ ok: true, status: 200, body: { stock: [] } })),
  getReplenishmentSuggestions: vi.fn(),
  getInventoryOverview: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      totals: { hubs: 2, zones: 1, products: 0, onHand: 0, available: 0, lowStock: 0, inTransitUnits: 0 },
      zones: [],
      unassigned: [],
      products: [],
    },
  })),
  getHubMovements: vi.fn(async () => ({ ok: true, status: 200, body: { movements: [] } })),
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

describe('replenishment suggestions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists a suggestion with its source and the basis in words', async () => {
    api.getReplenishmentSuggestions.mockResolvedValue({
      ok: true,
      status: 200,
      body: SUGGESTED,
    });

    render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite={false} />);

    await waitFor(() => expect(screen.getByText('Replenishment from Pune Major')).toBeTruthy());
    expect(screen.getByText('Replenished part')).toBeTruthy();
    expect(screen.getByText(/reorder point of 10/)).toBeTruthy();
    expect(screen.getByText('move 6 units')).toBeTruthy();
  });

  it('says why a major hub has no source instead of inventing one', async () => {
    api.getReplenishmentSuggestions.mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        hubId: 'hub-major',
        hubName: 'Pune Major',
        reason: 'DESTINATION_IS_MAJOR',
        reasonMessage: 'A major hub already sources its whole zone and is not replenished from below.',
        suggestions: [],
      },
    });

    render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite={false} />);

    await waitFor(() =>
      expect(screen.getByText(/not replenished from below/)).toBeTruthy(),
    );
    expect(screen.queryByText(/move .* units/)).toBeNull();
  });
});
