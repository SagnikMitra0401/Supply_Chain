import { describe, expect, it } from 'vitest';
import {
  MODES,
  SIMULATION_DISABLED_HINT,
  allowedModes,
  clampMode,
  modeOptions,
  simulationAllowed,
} from '../../src/session/allowedModes.js';

describe('allowedModes', () => {
  it('reads the server payload', () => {
    expect(allowedModes({ allowedModes: ['live'] })).toEqual(['live']);
    expect(allowedModes({ allowedModes: ['live', 'simulation'] })).toEqual(MODES);
  });

  it('treats a missing field as both modes, for older payloads', () => {
    expect(allowedModes({})).toEqual(MODES);
    expect(allowedModes(null)).toEqual(MODES);
    expect(allowedModes({ allowedModes: [] })).toEqual(MODES);
    expect(allowedModes({ allowedModes: 'live' })).toEqual(MODES);
    expect(simulationAllowed({})).toBe(true);
  });

  it('ignores unknown values rather than trusting them', () => {
    expect(allowedModes({ allowedModes: ['bogus'] })).toEqual(MODES);
    expect(allowedModes({ allowedModes: ['bogus', 'live'] })).toEqual(['live']);
  });

  it('reports simulation availability', () => {
    expect(simulationAllowed({ allowedModes: ['live'] })).toBe(false);
    expect(simulationAllowed({ allowedModes: ['live', 'simulation'] })).toBe(true);
  });
});

describe('modeOptions', () => {
  it('offers only live when the server forbids simulation', () => {
    const options = modeOptions({ allowedModes: ['live'] });
    expect(options.map((option) => option.value)).toEqual(['live']);
  });

  it('offers live, simulation and all-modes when permitted', () => {
    const options = modeOptions({ allowedModes: ['live', 'simulation'] });
    expect(options.map((option) => option.value)).toEqual(['live', 'simulation', '']);
    expect(options[0].label).toBe('Live');
  });

  it('offers everything for a legacy payload', () => {
    expect(modeOptions({}).map((option) => option.value)).toEqual(['live', 'simulation', '']);
  });
});

describe('clampMode', () => {
  it('drops a simulation or all-modes selection when simulation is forbidden', () => {
    const session = { allowedModes: ['live'] };
    expect(clampMode('simulation', session)).toBe('live');
    expect(clampMode('', session)).toBe('live');
    expect(clampMode('live', session)).toBe('live');
  });

  it('leaves the selection alone when simulation is allowed', () => {
    const session = { allowedModes: ['live', 'simulation'] };
    expect(clampMode('simulation', session)).toBe('simulation');
    expect(clampMode('', session)).toBe('');
  });
});

describe('hint', () => {
  it('explains why simulation controls are missing', () => {
    expect(SIMULATION_DISABLED_HINT).toMatch(/simulation is disabled/i);
    expect(SIMULATION_DISABLED_HINT).toMatch(/live/i);
  });
});
