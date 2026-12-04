import { parsePoint } from './geo.js';
import { parseText } from './validation.js';

export const HUB_STATUSES = Object.freeze(['active', 'inactive']);

export function validateHubInput(input = {}) {
  return {
    name: parseText(input.name, 'name', { maxLength: 120 }),
    location: parsePoint(input.location, 'location'),
    status: 'active',
  };
}
