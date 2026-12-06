import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ExceptionPanel from '../../src/map/ExceptionPanel.jsx';

function exception(overrides = {}) {
  return {
    state: 'open',
    openedAt: '2026-12-04T10:00:00.000Z',
    openedBy: 'user-1',
    acknowledgedAt: null,
    acknowledgedBy: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
    ...overrides,
  };
}

const SHIPMENT = {
  id: 'shp-1',
  status: 'in_transit',
  currentLocation: { point: [88.36, 22.57], type: 'carrier_scan', observedAt: null },
  exception: exception(),
};

function renderPanel(props = {}) {
  return render(
    <ExceptionPanel
      shipment={SHIPMENT}
      canAcknowledge
      canResolve
      busy={false}
      onAcknowledge={vi.fn()}
      onResolve={vi.fn()}
      error={null}
      {...props}
    />,
  );
}

// The confirmation step only appears after the first click; these helpers keep
// that two-step flow explicit in every test that resolves.
function startResolve() {
  fireEvent.click(screen.getByRole('button', { name: 'Resolve exception' }));
}

function typeReason(value) {
  fireEvent.change(screen.getByLabelText(/Resolution reason/, { exact: false }), {
    target: { value },
  });
}

describe('renders nothing without an exception record', () => {
  it('returns null when the shipment has no exception', () => {
    const { container } = renderPanel({
      shipment: { id: 'shp-1', status: 'in_transit', exception: null },
    });

    expect(container.querySelector('.exception')).toBe(null);
    expect(container.textContent).toBe('');
  });
});

describe('evidence for each state', () => {
  it('shows the open state and how long it has been open', () => {
    renderPanel();

    const section = screen.getByRole('region', { name: /Exception/ });
    expect(within(section).getAllByText('Open').length).toBeGreaterThan(0);
    expect(within(section).getByText(/open \d/)).toBeTruthy();
    expect(within(section).getByText('Not acknowledged')).toBeTruthy();
    expect(within(section).getByText('Not resolved')).toBeTruthy();
  });

  it('shows who acknowledged and when', () => {
    const { container } = renderPanel({
      shipment: {
        ...SHIPMENT,
        exception: exception({
          state: 'acknowledged',
          acknowledgedAt: '2026-12-04T11:00:00.000Z',
          acknowledgedBy: 'user-2',
        }),
      },
    });

    const section = screen.getByRole('region', { name: /Exception/ });
    expect(within(section).getAllByText('Acknowledged').length).toBeGreaterThan(0);
    expect(container.querySelector('.chip--delayed')).toBeTruthy();
  });

  it('shows the resolution note, past-tense age, and no actions', () => {
    const { container } = renderPanel({
      shipment: {
        ...SHIPMENT,
        exception: exception({
          state: 'resolved',
          openedAt: '2026-12-04T10:00:00.000Z',
          acknowledgedAt: '2026-12-04T11:00:00.000Z',
          acknowledgedBy: 'user-2',
          resolvedAt: '2026-12-04T12:00:00.000Z',
          resolvedBy: 'user-3',
          resolutionNote: 'Carrier confirmed the delay and the parcel moved.',
        }),
      },
    });

    const section = screen.getByRole('region', { name: /Exception/ });
    expect(within(section).getAllByText('Resolved').length).toBeGreaterThan(0);
    expect(
      within(section).getByText('Carrier confirmed the delay and the parcel moved.'),
    ).toBeTruthy();
    // A closed record must never claim it is still open.
    const age = container.querySelector('.exception__age');
    expect(age.textContent).toMatch(/was open 2 h/);
    expect(age.textContent).not.toMatch(/(?<!was )open 2 h/);
    expect(container.querySelector('.chip--delivered')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resolve exception' })).toBe(null);
  });

  it('never leaks a raw actor id, using the operator vocabulary instead', () => {
    const { container } = renderPanel({
      shipment: {
        ...SHIPMENT,
        exception: exception({
          state: 'acknowledged',
          acknowledgedAt: '2026-12-04T11:00:00.000Z',
          acknowledgedBy: '65f1a2b3c4d5e6f708192a3b',
        }),
      },
    });

    expect(container.textContent).not.toMatch(/65f1a2b3c4d5e6f708192a3b/);
    expect(
      within(screen.getByRole('region', { name: /Exception/ })).getAllByText(/Operator/).length,
    ).toBeGreaterThan(0);
  });

  it('shows one context line with the current status and location provenance', () => {
    const { container } = renderPanel();

    const note = container.querySelector('.exception__context');
    expect(note.textContent).toMatch(/In transit/);
    expect(note.textContent).toMatch(/88\.36/);
    expect(note.textContent).toMatch(/Carrier scan/);
  });
});

describe('acknowledge action', () => {
  it('calls onAcknowledge with a trimmed note', async () => {
    const onAcknowledge = vi.fn(async () => true);
    renderPanel({ onAcknowledge });

    fireEvent.change(screen.getByLabelText(/Acknowledgement note/, { exact: false }), {
      target: { value: '  Dispatcher is calling the carrier  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge exception' }));

    expect(onAcknowledge).toHaveBeenCalledWith('Dispatcher is calling the carrier');
    await screen.findByRole('region', { name: /Exception/ });
  });

  it('sends an empty note when the optional field is blank', async () => {
    const onAcknowledge = vi.fn(async () => true);
    renderPanel({ onAcknowledge });

    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge exception' }));

    expect(onAcknowledge).toHaveBeenCalledWith('');
  });
});

describe('resolve action', () => {
  it('does not write on the first click; it opens a confirmation', () => {
    const onResolve = vi.fn(async () => true);
    renderPanel({ onResolve });

    startResolve();

    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm resolve' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep exception open' })).toBeTruthy();
  });

  it('disables confirm until a reason is typed, then calls onResolve with it', async () => {
    const onResolve = vi.fn(async () => true);
    renderPanel({ onResolve });

    startResolve();

    const confirm = screen.getByRole('button', { name: 'Confirm resolve' });
    expect(confirm.disabled).toBe(true);

    typeReason('  Route re-planned by ops  ');
    expect(confirm.disabled).toBe(false);

    fireEvent.click(confirm);
    expect(onResolve).toHaveBeenCalledWith('Route re-planned by ops');
    await screen.findByRole('region', { name: /Exception/ });
  });

  it('cancels the confirmation without writing', () => {
    const onResolve = vi.fn(async () => true);
    renderPanel({ onResolve });

    startResolve();
    typeReason('Discarded reason');
    fireEvent.click(screen.getByRole('button', { name: 'Keep exception open' }));

    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Resolve exception' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Confirm resolve' })).toBe(null);
  });

  it('closes the confirmation on Escape without writing', () => {
    const onResolve = vi.fn(async () => true);
    renderPanel({ onResolve });

    startResolve();
    typeReason('Discarded reason');
    fireEvent.keyDown(screen.getByLabelText(/Resolution reason/, { exact: false }), {
      key: 'Escape',
    });

    expect(onResolve).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Confirm resolve' })).toBe(null);
    expect(screen.getByRole('button', { name: 'Resolve exception' })).toBeTruthy();
  });

  it('moves focus to the required reason when the confirmation opens', () => {
    renderPanel();

    startResolve();

    expect(document.activeElement).toBe(
      screen.getByLabelText(/Resolution reason/, { exact: false }),
    );
  });
});

describe('busy state', () => {
  it('disables both actions while a mutation is in flight', () => {
    renderPanel({ busy: true });

    expect(screen.getByRole('button', { name: 'Acknowledge exception' }).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Resolve exception' }).disabled).toBe(true);
  });
});

describe('permission gating', () => {
  it('hides resolve for a dispatcher on an acknowledged record, and says why', () => {
    renderPanel({
      canAcknowledge: true,
      canResolve: false,
      shipment: {
        ...SHIPMENT,
        exception: exception({
          state: 'acknowledged',
          acknowledgedAt: '2026-12-04T11:00:00.000Z',
          acknowledgedBy: 'user-2',
        }),
      },
    });

    expect(screen.queryByRole('button', { name: 'Acknowledge exception' })).toBe(null);
    expect(screen.queryByRole('button', { name: 'Resolve exception' })).toBe(null);
    expect(screen.getByText(/resolution requires an operations manager/i)).toBeTruthy();
  });

  it('keeps whichever action the role still owns without a permission sentence', () => {
    renderPanel({ canAcknowledge: true, canResolve: false });

    expect(screen.getByRole('button', { name: 'Acknowledge exception' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resolve exception' })).toBe(null);
    expect(screen.queryByText(/resolution requires an operations manager/i)).toBe(null);
  });

  it('shows no action controls for a viewer, with an inspection-only sentence', () => {
    renderPanel({ canAcknowledge: false, canResolve: false });

    expect(screen.queryByRole('button', { name: 'Acknowledge exception' })).toBe(null);
    expect(screen.queryByRole('button', { name: 'Resolve exception' })).toBe(null);
    expect(screen.getByRole('region', { name: /Exception/ })).toBeTruthy();
    expect(screen.getByText(/inspect this exception but not acknowledge or resolve/i)).toBeTruthy();
  });

  it('adds no permission sentence on a resolved record', () => {
    renderPanel({
      canAcknowledge: false,
      canResolve: false,
      shipment: {
        ...SHIPMENT,
        exception: exception({
          state: 'resolved',
          resolvedAt: '2026-12-04T12:00:00.000Z',
          resolutionNote: 'Done.',
        }),
      },
    });

    expect(screen.queryByText(/resolution requires an operations manager/i)).toBe(null);
    expect(screen.queryByText(/inspect this exception but not acknowledge/i)).toBe(null);
  });
});

describe('error and accessibility', () => {
  it('announces the API error in an alert', () => {
    renderPanel({ error: 'This exception was already acknowledged or resolved.' });

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/already acknowledged or resolved/);
  });

  it('gives the section an accessible name', () => {
    const { container } = renderPanel();

    const section = container.querySelector('.exception');
    const heading = section.querySelector('#exception-heading');
    expect(section.getAttribute('aria-labelledby')).toBe('exception-heading');
    expect(heading.textContent).toMatch(/Exception/);
  });
});
