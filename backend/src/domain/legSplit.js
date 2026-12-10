// ADR 0021 / workstream N4: `capacityUnits` is what one vehicle of this service
// can carry. It is enforced here rather than merely stored: a hop larger than the
// capacity leaves as several legs (parts) whose quantities sum exactly to the
// hop's quantity. No capacity configured keeps the old behaviour of one leg.
//
// Quantities are positive integers everywhere in the ledger, so the split is
// integer arithmetic: full loads first, the remainder on the last leg.
export function splitLegQuantities(quantity, capacityUnits) {
  const total = Math.floor(Number(quantity));
  const capacity = Math.floor(Number(capacityUnits));
  if (!Number.isFinite(total) || total <= 0) return [];
  if (!Number.isFinite(capacity) || capacity <= 0) return [total];

  const parts = [];
  for (let left = total; left > 0; left -= capacity) {
    parts.push(Math.min(capacity, left));
  }
  return parts;
}
