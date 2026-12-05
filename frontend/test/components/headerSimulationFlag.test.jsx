import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Header, { simulationFlag } from '../../src/shell/Header.jsx';

// Gap 30: the persistent simulation flag must appear whenever the visible data
// can include simulation (simulation or all modes) and name the active mode.

function renderHeader(mode) {
  return render(
    <Header
      session={{ user: { email: 'dispatcher@example.test' } }}
      activeOrganization={{ name: 'Acme Logistics', role: 'dispatcher' }}
      readiness={{ reachable: true, checks: { mongodb: { status: 'ok' } } }}
      pending={false}
      fetchedAt={Date.now()}
      syncError={null}
      exceptionCount={0}
      mode={mode}
      canCreate={false}
      switching={false}
      switchError={null}
      onCreate={() => {}}
      onSignOut={() => {}}
      onSwitchOrganization={() => {}}
      onRefresh={() => {}}
      onShowExceptions={() => {}}
    />,
  );
}

describe('simulation flag', () => {
  it('shows a named flag in simulation-only mode', () => {
    renderHeader('simulation');

    const flag = screen.getByText('Simulation');
    expect(flag.className).toContain('sim-flag');
    expect(flag.getAttribute('title')).toBe(
      'The workspace is filtered to simulated shipments only.',
    );
  });

  it('shows the flag in all-modes mode and names the mode', () => {
    renderHeader('');

    const flag = screen.getByText('Simulation · all modes');
    expect(flag.className).toContain('sim-flag');
    expect(flag.getAttribute('title')).toMatch(/can include simulated shipments/);
  });

  it('hides the flag on the live default', () => {
    const { container } = renderHeader('live');
    expect(container.querySelector('.sim-flag')).toBeNull();
  });

  it('derives the flag copy from the mode', () => {
    expect(simulationFlag('live')).toBeNull();
    expect(simulationFlag('simulation').label).toBe('Simulation');
    expect(simulationFlag('').label).toBe('Simulation · all modes');
  });
});
