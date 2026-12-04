import { parseEnum, parseText } from './validation.js';

export const INTEGRATION_TYPES = Object.freeze(['manual', 'carrier_api', 'gps']);

export const INTEGRATION_STATUSES = Object.freeze([
  'not_configured',
  'connected',
  'degraded',
  'disabled',
]);

export function validateCarrierInput(input = {}) {
  const name = parseText(input.name, 'name', { maxLength: 120 });
  const integrationType =
    input.integrationType === undefined
      ? 'manual'
      : parseEnum(input.integrationType, INTEGRATION_TYPES, 'integrationType');

  return { name, integrationType, integrationStatus: 'not_configured' };
}
