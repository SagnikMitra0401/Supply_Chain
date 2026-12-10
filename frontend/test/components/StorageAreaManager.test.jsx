import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StorageAreaManager from '../../src/storageAreas/StorageAreaManager.jsx';

const HUBS = [
  { id: 'hub-1', name: 'Kolkata Major', tier: 'major' },
  { id: 'hub-2', name: 'Kolkata Local', tier: 'local' },
];

const AREAS = [
  {
    id: 'area-cold',
    name: 'Cold',
    capacityUnits: 100,
    uncapped: false,
    hubs: [{ id: 'hub-1', name: 'Kolkata Major' }],
  },
  {
    id: 'area-yard',
    name: 'Yard',
    capacityUnits: null,
    uncapped: true,
    hubs: [],
  },
];

function renderPanel(props = {}) {
  return render(
    <StorageAreaManager
      storageAreas={AREAS}
      hubs={HUBS}
      loading={false}
      error={null}
      canManage
      busy={false}
      actionError={null}
      notice={null}
      onCreateStorageArea={vi.fn(async () => true)}
      onUpdateStorageArea={vi.fn(async () => true)}
      onAddHub={vi.fn(async () => true)}
      onRemoveHub={vi.fn(async () => true)}
      onRefresh={vi.fn()}
      {...props}
    />,
  );
}

function expand(name) {
  const summary = screen.getByRole('button', { name: new RegExp(name) });
  fireEvent.click(summary);
}

describe('storage area list', () => {
  it('lists every storage area with its capacity state', () => {
    renderPanel();

    expect(screen.getByRole('button', { name: /Cold/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Yard/ })).toBeTruthy();
    // An uncapped storage area reads as uncapped, not as a fabricated limit.
    expect(screen.getByText('Uncapped')).toBeTruthy();
  });

  it('says so when there are no storage areas', () => {
    renderPanel({ storageAreas: [] });

    expect(screen.getByText(/No storage areas yet/)).toBeTruthy();
  });

  it('surfaces a load error', () => {
    renderPanel({ error: 'Storage areas are unavailable.' });

    expect(screen.getByRole('alert').textContent).toMatch(/unavailable/);
  });
});

describe('creating a storage area', () => {
  it('creates a storage area with a custom name and a capacity', async () => {
    const onCreateStorageArea = vi.fn(async () => true);
    renderPanel({ onCreateStorageArea });

    fireEvent.change(screen.getByLabelText('Storage area name'), { target: { value: 'Frozen' } });
    fireEvent.change(screen.getByLabelText(/Capacity/), { target: { value: '300' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add storage area' }));

    expect(onCreateStorageArea).toHaveBeenCalledWith({ name: 'Frozen', capacityUnits: 300 });
  });

  it('creates an uncapped storage area when capacity is left blank', async () => {
    const onCreateStorageArea = vi.fn(async () => true);
    renderPanel({ onCreateStorageArea });

    fireEvent.change(screen.getByLabelText('Storage area name'), { target: { value: 'Yard' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add storage area' }));

    expect(onCreateStorageArea).toHaveBeenCalledWith({ name: 'Yard', capacityUnits: null });
  });

  it('refuses a zero capacity without calling the API', () => {
    const onCreateStorageArea = vi.fn();
    renderPanel({ onCreateStorageArea });

    fireEvent.change(screen.getByLabelText('Storage area name'), { target: { value: 'Cold' } });
    fireEvent.change(screen.getByLabelText(/Capacity/), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add storage area' }));

    expect(onCreateStorageArea).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/greater than zero/i);
  });

  it('hides the create form from a role that cannot manage storage areas', () => {
    renderPanel({ canManage: false, storageAreas: [] });

    expect(screen.queryByRole('button', { name: 'Add storage area' })).toBe(null);
    expect(screen.getByText(/An administrator can add one/)).toBeTruthy();
  });
});

describe('legacy database', () => {
  it('explains that the old zone collections must be migrated first', () => {
    renderPanel({
      storageAreas: [],
      migration: { required: true, hint: 'Run the migration script with --apply.' },
    });

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/old zone collections/);
    expect(alert.textContent).toMatch(/Run the migration script with --apply/);
  });
});

describe('managing membership and capacity', () => {
  it('adds a hub that is not yet a member', () => {
    const onAddHub = vi.fn(async () => true);
    renderPanel({ storageAreas: [AREAS[1]], onAddHub });

    expand('Yard');
    fireEvent.change(screen.getByLabelText('Add a hub'), { target: { value: 'hub-2' } });

    expect(onAddHub).toHaveBeenCalledWith('area-yard', 'hub-2');
  });

  it('removes a member hub', () => {
    const onRemoveHub = vi.fn(async () => true);
    renderPanel({ onRemoveHub });

    expand('Cold');
    const section = screen.getByRole('button', { name: /Cold/ }).closest('li');
    fireEvent.click(within(section).getByRole('button', { name: 'Remove' }));

    expect(onRemoveHub).toHaveBeenCalledWith('area-cold', 'hub-1');
  });

  it('lists only hubs that are not already members', () => {
    renderPanel();

    expand('Cold');
    const select = screen.getByLabelText('Add a hub');
    const values = [...select.querySelectorAll('option')].map((option) => option.value);

    expect(values).toContain('hub-2');
    expect(values).not.toContain('hub-1');
  });

  it('changes a capped storage area to uncapped', () => {
    const onUpdateStorageArea = vi.fn(async () => true);
    renderPanel({ onUpdateStorageArea });

    expand('Cold');
    fireEvent.click(screen.getByRole('button', { name: 'Change capacity' }));

    const section = screen.getByRole('button', { name: /Cold/ }).closest('li');
    const input = within(section).getByLabelText(/Capacity/);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(within(section).getByRole('button', { name: 'Save capacity' }));

    expect(onUpdateStorageArea).toHaveBeenCalledWith('area-cold', { capacityUnits: null });
  });
});
