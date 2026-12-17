import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ createCustomerAccount: vi.fn() }));

vi.mock('../../src/api/client.js', () => ({
  acceptOrder: vi.fn(),
  allocateOrder: vi.fn(),
  cancelOrder: vi.fn(),
  createCustomerAccount: api.createCustomerAccount,
  createOrder: vi.fn(),
  createTransportService: vi.fn(),
  declineOrder: vi.fn(),
  dispatchOrder: vi.fn(),
  errorMessage: (result) => result?.body?.error?.message ?? 'The request could not be completed.',
  getOrderJourney: vi.fn(async () => ({ ok: true, status: 200, body: null })),
  listCustomerAccounts: vi.fn(async () => ({ ok: true, status: 200, body: { customerAccounts: [] } })),
  listNetwork: vi.fn(async () => ({ ok: true, status: 200, body: { zones: [], unassigned: [] } })),
  listOrders: vi.fn(async () => ({ ok: true, status: 200, body: { orders: [] } })),
  listProducts: vi.fn(async () => ({ ok: true, status: 200, body: { products: [] } })),
  listTransportServices: vi.fn(async () => ({ ok: true, status: 200, body: { services: [] } })),
  receiveTransfer: vi.fn(),
}));

vi.mock('../../src/map/MapView.jsx', () => ({
  default: () => <div aria-label="Order map" />,
}));

import OrdersView from '../../src/fulfillment/OrdersView.jsx';

async function openCustomerTab() {
  render(<OrdersView hubs={[]} canWrite />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Customers' }));
  return screen.findByRole('form', { name: 'Add a customer account' });
}

describe('customer account form', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.createCustomerAccount.mockResolvedValue({
      ok: true,
      status: 201,
      body: { id: 'c1', code: 'ACME', name: 'Acme Retail' },
    });
  });

  it('sends a GeoJSON point built from latitude and longitude', async () => {
    const form = await openCustomerTab();

    fireEvent.change(within(form).getByLabelText('Code'), { target: { value: 'ACME' } });
    fireEvent.change(within(form).getByLabelText('Customer name'), {
      target: { value: 'Acme Retail' },
    });
    fireEvent.change(within(form).getByLabelText('Delivery address label'), {
      target: { value: 'Acme Kolkata store' },
    });
    fireEvent.change(within(form).getByLabelText('Latitude'), { target: { value: '22.5726' } });
    fireEvent.change(within(form).getByLabelText('Longitude'), { target: { value: '88.3639' } });

    fireEvent.click(within(form).getByRole('button', { name: 'Add customer' }));

    await waitFor(() => expect(api.createCustomerAccount).toHaveBeenCalled());
    expect(api.createCustomerAccount.mock.calls[0][0]).toEqual({
      code: 'ACME',
      name: 'Acme Retail',
      defaultDestination: {
        point: { type: 'Point', coordinates: [88.3639, 22.5726] },
        label: 'Acme Kolkata store',
      },
    });
  });

  it('refuses a half-set point instead of sending a broken destination', async () => {
    const form = await openCustomerTab();

    fireEvent.change(within(form).getByLabelText('Code'), { target: { value: 'ACME' } });
    fireEvent.change(within(form).getByLabelText('Customer name'), {
      target: { value: 'Acme Retail' },
    });
    fireEvent.change(within(form).getByLabelText('Latitude'), { target: { value: '22.5726' } });

    fireEvent.click(within(form).getByRole('button', { name: 'Add customer' }));

    expect(await screen.findByText(/Set both latitude and longitude/i)).toBeTruthy();
    expect(api.createCustomerAccount).not.toHaveBeenCalled();
  });

  it('allows an account with no saved address', async () => {
    const form = await openCustomerTab();

    fireEvent.change(within(form).getByLabelText('Code'), { target: { value: 'BETA' } });
    fireEvent.change(within(form).getByLabelText('Customer name'), { target: { value: 'Beta' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add customer' }));

    await waitFor(() => expect(api.createCustomerAccount).toHaveBeenCalled());
    expect(api.createCustomerAccount.mock.calls[0][0].defaultDestination).toBeNull();
  });
});
