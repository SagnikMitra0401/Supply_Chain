import { HttpError } from '../auth/httpError.js';
import {
  REPLENISHMENT_REASON_MESSAGES,
  buildReplenishmentSuggestions,
  legalReplenishmentSource,
} from '../domain/replenishment.js';
import { foldByKey } from '../domain/stockFold.js';
import { ValidationError } from '../domain/validation.js';
import { toObjectId } from '../lib/ids.js';
import { createInventoryStore } from './inventory.js';

// ADR 0020 + N7b: suggestions are read from the ledger on every request. No
// suggestion is stored and nothing is dispatched from this module.
export function createReplenishmentStore(db) {
  const hubs = db.collection('hubs');
  const products = db.collection('products');
  const transportServices = db.collection('transportServices');
  const inventory = createInventoryStore(db);

  return {
    async suggestions({ organizationId, hubId, transportServiceId = null, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      const id = toObjectId(hubId);
      if (!organization || !id) throw new ValidationError('hubId is invalid.');

      const [hubRows, productRows] = await Promise.all([
        hubs.find({ organizationId: organization }).toArray(),
        products
          .find({ organizationId: organization, status: 'active' })
          .sort({ sku: 1 })
          .toArray(),
      ]);
      const hubsById = new Map(hubRows.map((hub) => [String(hub._id), hub]));
      const destination = hubsById.get(String(id));
      if (!destination) throw new HttpError(404, 'HUB_NOT_FOUND', 'Hub was not found.');

      const source = legalReplenishmentSource({ hub: destination, hubsById });
      const sourceHub = source.sourceHubId ? hubsById.get(source.sourceHubId) : null;
      const base = {
        hubId: String(destination._id),
        hubName: destination.name,
        role: destination.networkRole ?? null,
        sourceHubId: source.sourceHubId,
        sourceHubName: sourceHub?.name ?? null,
        transportServiceId: null,
        capacityUnits: null,
        productsBelowPoint: 0,
        reason: source.reason,
        reasonMessage: source.reason ? REPLENISHMENT_REASON_MESSAGES[source.reason] : null,
        suggestions: [],
      };
      if (!sourceHub) return base;

      let service = null;
      if (transportServiceId) {
        service = await transportServices.findOne({
          organizationId: organization,
          _id: toObjectId(transportServiceId),
        });
        if (!service) {
          throw new HttpError(404, 'TRANSPORT_SERVICE_NOT_FOUND', 'Transport service was not found.');
        }
      }

      const [destinationMoves, sourceMoves] = await Promise.all([
        inventory.listMovements({ organizationId, mode, hubId: destination._id }),
        inventory.listMovements({ organizationId, mode, hubId: sourceHub._id }),
      ]);
      const destinationAvailable = availableByProduct(destinationMoves);
      const sourceAvailable = availableByProduct(sourceMoves);
      const capacityUnits = Number.isInteger(service?.capacityUnits) ? service.capacityUnits : null;
      const { suggestions, belowPoint } = buildReplenishmentSuggestions({
        products: productRows,
        destinationAvailable,
        sourceAvailable,
        capacityUnits,
      });

      const reason = suggestions.length > 0 ? null : belowPoint > 0 ? 'SOURCE_OUT_OF_STOCK' : null;
      return {
        ...base,
        transportServiceId: service ? String(service._id) : null,
        capacityUnits,
        productsBelowPoint: belowPoint,
        reason,
        reasonMessage: reason ? REPLENISHMENT_REASON_MESSAGES[reason] : null,
        suggestions: suggestions.map((suggestion) => ({
          ...suggestion,
          fromHubId: String(sourceHub._id),
          toHubId: String(destination._id),
          basis:
            `${suggestion.onHandAtDestination} available at ${destination.name}, below the reorder point of ${suggestion.reorderPointUnits}. ` +
            `${sourceHub.name} has ${suggestion.onHandAtSource} available.` +
            (suggestion.cappedByCapacity
              ? ` Capped at ${capacityUnits} units by ${service.code}.`
              : ''),
        })),
      };
    },
  };
}

// A hub's availability per product is the ledger's own answer: the fold of its
// movements, summed over batches. Suggestions never read a cached counter.
function availableByProduct(movements) {
  const totals = new Map();
  for (const level of foldByKey(movements)) {
    const key = String(level.productId);
    totals.set(key, (totals.get(key) ?? 0) + Math.max(0, level.available ?? 0));
  }
  return totals;
}
