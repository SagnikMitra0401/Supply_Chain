import { hubRole } from './network.js';
import { parseMode } from './inventory.js';
import {
  ValidationError,
  parseOptionalId,
  parseOptionalText,
  parseRequiredId,
} from './validation.js';

// I2 / ADR 0026: a stock transfer moves one product from one hub to another
// along the hub hierarchy. It is not an order: no customer, no allocation and
// no money. The flow rules are the ADR 0020 edges and nothing else.
export const STOCK_TRANSFER_STATUSES = Object.freeze([
  'planned',
  'in_transit',
  'received',
  'cancelled',
]);
export const STOCK_TRANSFER_HOP_STATUSES = Object.freeze(['planned', 'in_transit', 'received']);

export const TRANSFER_ROUTE_MESSAGES = Object.freeze({
  SAME_HUB: 'The source and destination hubs must be different.',
  NO_TRANSFER_ROUTE: 'The hub hierarchy has no legal transfer route between these hubs.',
});

export function validateStockTransferInput(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('Stock transfer payload must be an object.');
  }

  const quantity = input.quantity;
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ValidationError('quantity must be a positive integer.');
  }

  return {
    mode: parseMode(input.mode),
    productId: parseRequiredId(input.productId, 'productId'),
    fromHubId: parseRequiredId(input.fromHubId, 'fromHubId'),
    toHubId: parseRequiredId(input.toHubId, 'toHubId'),
    quantity,
    transportServiceId: parseOptionalId(input.transportServiceId, 'transportServiceId'),
    suggestionBasis: parseOptionalText(input.suggestionBasis, 'suggestionBasis', {
      maxLength: 200,
    }),
  };
}

// The one major that owns a hub: itself for a major, its parent for a
// satellite, the major of its zone for a minor. A hub outside the hierarchy has
// no major, and therefore no legal transfer route.
export function zoneMajorForHub(hub, hubsById = new Map()) {
  if (!hub) return null;
  const role = hubRole(hub);

  if (role === 'major') {
    return hub.networkZoneId ? hub : null;
  }

  if (role === 'satellite') {
    const parent = hub.parentHubId ? hubsById.get(String(hub.parentHubId)) : null;
    return parent && hubRole(parent) === 'major' && parent.networkZoneId ? parent : null;
  }

  if (!hub.networkZoneId) return null;
  for (const candidate of hubsById.values()) {
    if (
      hubRole(candidate) === 'major' &&
      candidate.networkZoneId &&
      String(candidate.networkZoneId) === String(hub.networkZoneId)
    ) {
      return candidate;
    }
  }
  return null;
}

// Legal single edges (ADR 0020 §4):
//   major ↔ major between zones (the constant inter-zone exchange);
//   major ↔ minor in its own zone;
//   major ↔ satellite whose parent it is;
//   minor or satellite → its own/parent major only.
export function isLegalTransferEdge(fromHub, toHub, hubsById = new Map()) {
  if (!fromHub || !toHub) return false;
  if (String(fromHub._id) === String(toHub._id)) return false;

  const fromRole = hubRole(fromHub);
  const toRole = hubRole(toHub);

  if (fromRole === 'major') {
    if (!fromHub.networkZoneId) return false;
    if (toRole === 'major') {
      return (
        Boolean(toHub.networkZoneId) &&
        String(toHub.networkZoneId) !== String(fromHub.networkZoneId)
      );
    }
    if (toRole === 'satellite') {
      return Boolean(toHub.parentHubId) && String(toHub.parentHubId) === String(fromHub._id);
    }
    return Boolean(toHub.networkZoneId) && String(toHub.networkZoneId) === String(fromHub.networkZoneId);
  }

  if (toRole !== 'major') return false;
  const ownMajor = zoneMajorForHub(fromHub, hubsById);
  return Boolean(ownMajor) && String(ownMajor._id) === String(toHub._id);
}

// Plans the ordered legal hub chain. A direct legal edge is one hop; anything
// else goes through the source hub's own major, a cross-zone major → major
// linehaul when needed, and the destination hub. No edge ever skips the
// hierarchy (a minor never sends directly to another minor or a foreign hub).
export function planStockTransferHops({ fromHub, toHub, hubsById = new Map() }) {
  if (!fromHub || !toHub) return { ok: false, reason: 'NO_TRANSFER_ROUTE' };
  if (String(fromHub._id) === String(toHub._id)) return { ok: false, reason: 'SAME_HUB' };

  if (isLegalTransferEdge(fromHub, toHub, hubsById)) {
    return {
      ok: true,
      hops: [{ fromHubId: String(fromHub._id), toHubId: String(toHub._id) }],
    };
  }

  const chain = [fromHub];
  const cursor = () => chain[chain.length - 1];

  if (hubRole(fromHub) !== 'major') {
    const fromMajor = zoneMajorForHub(fromHub, hubsById);
    if (
      !fromMajor ||
      String(fromMajor._id) === String(fromHub._id) ||
      !isLegalTransferEdge(fromHub, fromMajor, hubsById)
    ) {
      return { ok: false, reason: 'NO_TRANSFER_ROUTE' };
    }
    chain.push(fromMajor);
  }

  if (!isLegalTransferEdge(cursor(), toHub, hubsById)) {
    const toMajor = zoneMajorForHub(toHub, hubsById);
    if (!toMajor) return { ok: false, reason: 'NO_TRANSFER_ROUTE' };
    if (String(toMajor._id) !== String(cursor()._id)) {
      if (!isLegalTransferEdge(cursor(), toMajor, hubsById)) {
        return { ok: false, reason: 'NO_TRANSFER_ROUTE' };
      }
      chain.push(toMajor);
    }
    if (!isLegalTransferEdge(cursor(), toHub, hubsById)) {
      return { ok: false, reason: 'NO_TRANSFER_ROUTE' };
    }
  }

  chain.push(toHub);
  const hops = [];
  for (let index = 1; index < chain.length; index += 1) {
    hops.push({
      fromHubId: String(chain[index - 1]._id),
      toHubId: String(chain[index]._id),
    });
  }
  return { ok: true, hops };
}
