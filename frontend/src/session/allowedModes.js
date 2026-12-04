// Server-derived data-mode rights. The session payload carries `allowedModes`
// (["live"] when simulation is disabled). Older payloads without it must keep
// working, so a missing field means both modes are allowed (AGENT_RULES §5).
export const MODES = Object.freeze(['live', 'simulation']);

export function allowedModes(session) {
  const raw = session?.allowedModes;

  if (!Array.isArray(raw) || raw.length === 0) return MODES;

  const known = MODES.filter((mode) => raw.includes(mode));
  return known.length > 0 ? known : MODES;
}

export function simulationAllowed(session) {
  return allowedModes(session).includes('simulation');
}

// The select offers live, plus simulation and all-modes only when the server
// would accept them.
export function modeOptions(session) {
  const options = [{ value: 'live', label: 'Live' }];

  if (simulationAllowed(session)) {
    options.push({ value: 'simulation', label: 'Simulated' }, { value: '', label: 'All modes' });
  }

  return options;
}

// Keeps an existing selection valid when the server forbids simulation.
export function clampMode(mode, session) {
  if (mode === 'simulation' && !simulationAllowed(session)) return 'live';
  if (mode === '' && !simulationAllowed(session)) return 'live';
  return mode;
}

export const SIMULATION_DISABLED_HINT =
  'Simulation is disabled for this deployment. Only live shipments can be created or viewed.';
