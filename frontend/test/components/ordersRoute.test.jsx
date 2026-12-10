import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => {
  const orders = [
    {
      id: 'ord-1',
      reference: 'ORD-1',
      status: 'fulfilled',
      mode: 'live',
      serviceLevel: 'standard',
      transportServiceId: null,
      progress: { stage: 'in_transit', percent: 50 },
      destination: { label: 'Nashik customer', point: [73.79, 19.99] },
      lines: [{ id: 'l1', productId: 'p1', sku: 'SKU-1', quantity: 4, allocatedQuantity: 4 }],
      allocations: [
        { id: 'a1', hubId: 'hub-a', quantity: 4, status: 'dispatched', reason: 'nearest' },
      ],
      shipments: [
        {
          id: 'shp-1',
          reference: 'ORD-1-T1',
          kind: 'transfer',
          status: 'in_transit',
          fromHubId: 'hub-a',
          toHubId: 'hub-b',
          quantity: 4,
        },
      ],
    },
    {
      id: 'ord-2',
      reference: 'ORD-2',
      status: 'placed',
      mode: 'live',
      serviceLevel: 'standard',
      transportServiceId: null,
      progress: { stage: 'placed', percent: 20 },
      destination: { label: 'Nashik customer', point: [73.79, 19.99] },
      lines: [{ id: 'l2', productId: 'p1', sku: 'SKU-1', quantity: 2, allocatedQuantity: 0 }],
      allocations: [],
      shipments: [],
    },
  ];

  // The journey mock is exposed so one test can answer with a real leg.
  const journey = vi.fn(async () => ({
    ok: true,
    status: 200,
    body: {
      stage: 'in_transit',
      progressPercent: 50,
      stages: [{ key: 'dispatched', label: 'Dispatched', status: 'done', at: null }],
      legs: [],
      route: {
        sources: [{ id: 'hub-a', name: 'Pune Major', role: 'major', zoneName: 'West' }],
        destinationZone: { id: 'z1', name: 'West', majorHub: { name: 'Pune Major' } },
      },
      eta: { expectedAt: null, basis: 'unknown' },
    },
  }));

  return {
    orders,
    journey,
    listOrders: vi.fn(async () => ({ ok: true, status: 200, body: { orders } })),
    listNetwork: vi.fn(async () => ({
      ok: true,
      status: 200,
      body: {
        zones: [
          {
            id: 'z1',
            name: 'West',
            major: { id: 'hub-a', name: 'Pune Major' },
            minors: [{ id: 'hub-b', name: 'Nashik Minor' }],
            satellites: [],
          },
        ],
        unassigned: [],
      },
    })),
  };
});

vi.mock('../../src/api/client.js', () => ({
  allocateOrder: vi.fn(),
  cancelOrder: vi.fn(),
  createOrder: vi.fn(),
  createTransportService: vi.fn(),
  dispatchOrder: vi.fn(),
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
  getOrderJourney: api.journey,
  listOrders: api.listOrders,
  listNetwork: api.listNetwork,
  listProducts: vi.fn(async () => ({
    ok: true,
    status: 200,
    body: { products: [{ id: 'p1', sku: 'SKU-1', name: 'Product', status: 'active' }] },
  })),
  listTransportServices: vi.fn(async () => ({ ok: true, status: 200, body: { services: [] } })),
  receiveTransfer: vi.fn(),
}));

vi.mock('../../src/map/MapView.jsx', () => ({
  default: () => <div aria-label="Order map" />,
}));

import OrdersView from '../../src/fulfillment/OrdersView.jsx';

const HUBS = [
  { id: 'hub-a', name: 'Pune Major', point: [73.85, 18.52] },
  { id: 'hub-b', name: 'Nashik Minor', point: [73.79, 19.99] },
];

function renderOrders() {
  return render(<OrdersView hubs={HUBS} canWrite />);
}

async function queue() {
  await waitFor(() => expect(screen.getByText('ORD-1')).toBeTruthy());
  return screen.getByRole('region', { name: 'Orders' });
}

describe('order queue route labels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('names the open leg with its zone and says when nothing is allocated', async () => {
    renderOrders();
    const panel = await queue();

    expect(within(panel).getByText('Pune Major (West) → Nashik Minor (West)')).toBeTruthy();
    expect(within(panel).getByText('Not allocated yet')).toBeTruthy();
  });

  it('warns that zones are missing when the network read fails', async () => {
    api.listNetwork.mockResolvedValueOnce({
      ok: false,
      status: 500,
      body: { error: { message: 'Network is unavailable.' } },
    });
    renderOrders();
    const panel = await queue();

    expect(
      within(panel).getByText(/hub zones are missing from these labels/i),
    ).toBeTruthy();
    // The names still come from the hub list, so the row is not blank.
    expect(within(panel).getByText('Pune Major → Nashik Minor')).toBeTruthy();
  });

  it('shows the journey sources and the order legs for a selected order', async () => {
    renderOrders();
    const panel = await queue();

    fireEvent.click(within(panel).getByRole('button', { name: /ORD-1/ }));

    const detail = await screen.findByLabelText('Selected order');
    await waitFor(() => {
      expect(within(detail).getByText('Pune Major (West) · major')).toBeTruthy();
    });
    expect(within(detail).getByText('West · major Pune Major')).toBeTruthy();
    // The journey table is the single leg table, so the legs are not listed twice.
    expect(within(detail).queryByRole('heading', { name: 'Order legs' })).toBeNull();
  });

  it('falls back to the order legs when the journey cannot be read', async () => {
    api.journey.mockResolvedValueOnce({
      ok: false,
      status: 500,
      body: { error: { message: 'Journey is unavailable.' } },
    });

    renderOrders();
    const panel = await queue();
    fireEvent.click(within(panel).getByRole('button', { name: /ORD-1/ }));

    const detail = await screen.findByLabelText('Selected order');
    expect(within(detail).getByRole('heading', { name: 'Order legs' })).toBeTruthy();
    expect(within(detail).getByText('ORD-1-T1')).toBeTruthy();
  });

  it('shows each leg as one row with its hop, part and route', async () => {
    api.journey.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: {
        stage: 'in_transit',
        progressPercent: 50,
        stages: [{ key: 'dispatched', label: 'Dispatched', status: 'done', at: null }],
        legs: [
          {
            id: 'shp-1',
            reference: 'ORD-1-T1',
            kind: 'transfer',
            status: 'in_transit',
            hopIndex: 0,
            hopCount: 2,
            partIndex: 1,
            partCount: 2,
            quantity: 2,
            serviceLevel: 'standard',
            fromHub: { id: 'hub-a', name: 'Pune Major' },
            toHub: { id: 'hub-b', name: 'Nashik Minor' },
            expectedDeliveryAt: null,
          },
        ],
        route: null,
        eta: { expectedAt: null, basis: 'unknown' },
      },
    });

    renderOrders();
    const panel = await queue();
    fireEvent.click(within(panel).getByRole('button', { name: /ORD-1/ }));

    const detail = await screen.findByLabelText('Selected order');
    await waitFor(() => {
      expect(within(detail).getByText('Pune Major → Nashik Minor')).toBeTruthy();
    });

    // One leg is one table row: route, hop and part read in separate columns.
    expect(within(detail).getAllByRole('columnheader', { name: 'Route' })).toHaveLength(1);
    expect(within(detail).getByText('ORD-1-T1')).toBeTruthy();
    expect(within(detail).getAllByText('1/2').length).toBeGreaterThan(0);
    expect(within(detail).getByRole('button', { name: 'Receive' })).toBeTruthy();
  });
});
