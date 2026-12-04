import { HttpError } from '../auth/httpError.js';

// AGENT_RULES.md §5: the allowed data mode is a server-side policy, never the
// client's word alone. Creation already requires `shipment.create`; this adds
// the deployment switch that lets a production instance refuse simulation.
export function assertModeAllowed({ mode, config }) {
  if (mode !== 'simulation') return;
  if (config?.allowSimulation !== false) return;

  throw new HttpError(
    403,
    'SIMULATION_DISABLED',
    'Simulation mode is not enabled in this deployment.',
  );
}
