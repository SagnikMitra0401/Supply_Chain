import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import InventoryView from '../../src/fulfillment/InventoryView.jsx';

// N6: when the database still holds the old zone collections, the Inventory
// receipt form must say why it cannot load storage areas, not blame the hub.
vi.mock('../../src/api/client.js', () => ({
  listProducts: vi.fn(async () => ({ ok: true, status: 200, body: { products: [] } })),
  getHubStock: vi.fn(async () => ({ ok: true, status: 200, body: { stock: [] } })),
  getInventoryOverview: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      totals: { hubs: 1, zones: 0, products: 0, onHand: 0, available: 0, lowStock: 0, inTransitUnits: 0 },
      zones: [],
      unassigned: [],
      products: [],
    },
  })),
  getHubMovements: vi.fn(async () => ({ ok: true, status: 200, body: { movements: [] } })),
  listStockTransfers: vi.fn(async () => ({ ok: true, status: 200, body: { transfers: [] } })),
  createStockTransfer: vi.fn(),
  receiveTransfer: vi.fn(),
  getReplenishmentSuggestions: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { suggestions: [], reason: 'DESTINATION_IS_MAJOR' },
  })),
  createProduct: vi.fn(),
  receiveStock: vi.fn(),
  writeOffStock: vi.fn(),
  errorMessage: () => 'The request failed.',
}));

const HUBS = [{ id: 'hub-1', name: 'Kolkata Major', tier: 'major' }];

function renderInventory(props = {}) {
  return render(<InventoryView hubs={HUBS} storageAreas={[]} canWrite {...props} />);
}

describe('inventory migration notice', () => {
  it('explains that the database migration blocks storage areas', async () => {
    renderInventory({ migration: { required: true, hint: 'Run the script.' } });

    const note = await screen.findByText(/database migration runs/i);
    expect(note.textContent).toMatch(/stock cannot be received here yet/i);
    expect(screen.queryByText(/has not joined a storage area/i)).toBe(null);
  });

  it('blames the hub when the database is migrated but the hub is unassigned', async () => {
    renderInventory();

    const note = await screen.findByText(/has not joined a storage area/i);
    expect(note.textContent).toMatch(/Storage areas first/i);
    expect(screen.queryByText(/database migration runs/i)).toBe(null);
  });

  it('offers the receipt form once a storage area is joined', async () => {
    renderInventory({
      storageAreas: [{ id: 'area-1', name: 'Pune Store', uncapped: true, hubs: [{ id: 'hub-1' }] }],
    });

    await waitFor(() => expect(screen.getByRole('button', { name: /Receive stock/i })).toBeTruthy());
    expect(screen.queryByText(/database migration runs/i)).toBe(null);
    expect(screen.queryByText(/has not joined a storage area/i)).toBe(null);
  });
});
