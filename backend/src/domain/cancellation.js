// C14: a cancelled order keeps a fixed reason code and an optional note on the
// order itself, so the tower reads why an order stopped without the audit log.
// The list is shared by the portal picker and the reason labels both surfaces
// show. An operator cancel has no picker; it uses the `operator` code.
export const CANCELLATION_REASONS = Object.freeze([
  { code: 'ordered_mistake', label: 'Ordered by mistake' },
  { code: 'wrong_items', label: 'Wrong items or quantities' },
  { code: 'no_longer_needed', label: 'No longer needed' },
  { code: 'duplicate', label: 'Duplicate order' },
  { code: 'other', label: 'Other reason' },
]);

export const OPERATOR_CANCELLATION = 'operator';

const NOTE_MAX = 500;
const LABELS = new Map([
  ...CANCELLATION_REASONS.map((entry) => [entry.code, entry.label]),
  [OPERATOR_CANCELLATION, 'Cancelled by the store team'],
]);

// Unknown or absent codes still read as a cancellation; an old order without a
// stored reason must never print a raw code to a person.
export function cancellationLabel(code) {
  if (!code) return null;
  return LABELS.get(code) ?? 'Cancelled';
}

export function validateCancellation({ reasonCode, note } = {}) {
  const code = String(reasonCode ?? '').trim();
  if (!CANCELLATION_REASONS.some((entry) => entry.code === code)) {
    return { ok: false, error: 'Choose why you are cancelling this order.' };
  }
  const text = String(note ?? '').trim();
  if (text.length > NOTE_MAX) {
    return { ok: false, error: 'Keep the note under 500 characters.' };
  }
  return { ok: true, input: { reasonCode: code, note: text.length > 0 ? text : null } };
}

export function operatorCancellation(note) {
  const text = String(note ?? '').trim();
  if (text.length > NOTE_MAX) {
    return { ok: false, error: 'Keep the note under 500 characters.' };
  }
  return {
    ok: true,
    input: { reasonCode: OPERATOR_CANCELLATION, note: text.length > 0 ? text : null },
  };
}
