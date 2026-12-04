import test from 'node:test';
import assert from 'node:assert/strict';
import { assertModeAllowed } from '../../src/domain/simulationPolicy.js';

test('live mode is always allowed', () => {
  assert.doesNotThrow(() =>
    assertModeAllowed({ mode: 'live', config: { allowSimulation: false } }),
  );
});

test('simulation is allowed when the deployment enables it', () => {
  assert.doesNotThrow(() =>
    assertModeAllowed({ mode: 'simulation', config: { allowSimulation: true } }),
  );
});

test('simulation is refused with a client error when the deployment disables it', () => {
  assert.throws(
    () => assertModeAllowed({ mode: 'simulation', config: { allowSimulation: false } }),
    (error) =>
      error.status === 403 && error.code === 'SIMULATION_DISABLED' && error.expose === true,
  );
});
