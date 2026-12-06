import { parsePoint } from './geo.js';
import { ValidationError, parseEnum, parseOptionalText, parseText } from './validation.js';

export const HUB_STATUSES = Object.freeze(['active', 'inactive']);

// ADR 0012: a major hub feeds local hubs, a local hub serves consumers. The
// tier is not cosmetic — allocation ranks candidates by it and replenishment
// only pulls from a major hub or a production site.
export const HUB_TIERS = Object.freeze(['major', 'local']);

// Existing Phase 1 hubs predate tiers, so a missing tier is `local`: the
// conservative default, because only a local hub may serve a consumer directly.
export const DEFAULT_HUB_TIER = 'local';

export function validateHubInput(input = {}) {
  return {
    name: parseText(input.name, 'name', { maxLength: 120 }),
    location: parsePoint(input.location, 'location'),
    tier: parseOptionalTier(input.tier),
    region: parseOptionalText(input.region, 'region', { maxLength: 60 }),
    status: 'active',
  };
}

// Used when reading a hub document that was created before tiers existed.
export function hubTier(hub) {
  return HUB_TIERS.includes(hub?.tier) ? hub.tier : DEFAULT_HUB_TIER;
}

function parseOptionalTier(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_HUB_TIER;
  if (!HUB_TIERS.includes(value)) {
    throw new ValidationError(`tier must be one of ${HUB_TIERS.join(', ')}.`);
  }
  return parseEnum(value, HUB_TIERS, 'tier');
}
