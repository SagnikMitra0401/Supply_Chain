// ADR 0023: one ranking rule answers the portal's promise and the allocation.
// It is the same deterministic cost the store already applies: coverage first
// (ADR 0020), then the shortest distance, then the hub's available stock. No
// optimiser and no hidden preference.
export function rankSourcing({ lines = [], candidates = [], promise = null }) {
  const lineResults = lines.map((line) => {
    const matching = candidates
      .filter((candidate) => String(candidate.productId) === String(line.productId))
      .sort((left, right) => left.distanceKm - right.distanceKm);

    // One row per hub: two batches in the same hub are one sourcing option.
    const byHub = new Map();
    for (const candidate of matching) {
      const key = String(candidate.hubId);
      const current = byHub.get(key);
      if (current) {
        current.available += candidate.available;
        continue;
      }
      byHub.set(key, {
        hubId: key,
        role: candidate.role,
        distanceKm: Number(candidate.distanceKm.toFixed(2)),
        available: candidate.available,
      });
    }

    const hubs = [...byHub.values()];
    let remaining = line.quantity;
    for (const hub of hubs) {
      if (remaining <= 0) {
        hub.quantity = 0;
        continue;
      }
      const take = Math.min(remaining, hub.available);
      hub.quantity = take;
      remaining -= take;
    }

    return {
      productId: String(line.productId),
      quantity: line.quantity,
      covered: line.quantity - remaining,
      missing: remaining,
      hubs,
    };
  });

  const fullyCovered = lineResults.every((line) => line.missing === 0);
  const usesCoverage = candidates.some(
    (candidate) => candidate.role === 'minor' || candidate.role === 'satellite',
  );

  return {
    basis: usesCoverage ? 'coverage' : 'nearestMajor',
    fullyCovered,
    lines: lineResults,
    promise: fullyCovered ? promise : null,
  };
}

// The catalogue needs three words, not a quantity. A band is still derived from
// the same coverage rule, so "in stock" can never be true for an address the
// network refuses to serve.
export function availabilityBand({ line, requested = 1 }) {
  if (!line) return 'unknown';
  if (line.covered <= 0) return 'out_of_stock';
  if (line.covered < requested) return 'low';
  return 'in_stock';
}
