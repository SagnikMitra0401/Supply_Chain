// ADR 0019: capacity is optional. An uncapped storageArea must never render as if it
// had a limit, and a capped storageArea must show how close it is to full.
export const NO_CAPACITY_LABEL = 'uncapped';

export function capacityState(storageArea) {
  if (!storageArea || storageArea.capacityUnits === null || storageArea.capacityUnits === undefined) {
    return { uncapped: true, label: NO_CAPACITY_LABEL, ratio: null, tone: 'neutral' };
  }

  const occupancy = Number(storageArea.occupancy) || 0;
  const capacity = Number(storageArea.capacityUnits);
  const ratio = capacity > 0 ? occupancy / capacity : 0;

  return {
    uncapped: false,
    label: `${occupancy} / ${capacity}`,
    ratio,
    tone: ratio >= 1 ? 'full' : ratio >= 0.8 ? 'warn' : 'neutral',
  };
}

export function sortStorageAreas(storageAreas) {
  return [...(storageAreas ?? [])].sort((left, right) =>
    String(left.name).localeCompare(String(right.name), undefined, { sensitivity: 'base' }),
  );
}

export function memberLabel(storageArea) {
  const count = storageArea?.hubs?.length ?? 0;
  if (count === 0) return 'No hubs';
  if (count === 1) return storageArea.hubs[0].name ?? '1 hub';
  return `${count} hubs`;
}

// A storageArea can only be given a capacity that is a positive whole number, or left
// uncapped. Kept pure so the form and its test agree.
export function parseCapacityInput(value) {
  const trimmed = String(value ?? '').trim();
  if (trimmed === '') return { ok: true, capacityUnits: null };
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: 'Capacity must be a whole number, or blank for uncapped.' };
  }

  const parsed = Number(trimmed);
  if (parsed <= 0) {
    return { ok: false, error: 'Capacity must be greater than zero, or blank for uncapped.' };
  }
  return { ok: true, capacityUnits: parsed };
}

export function storageAreaFormError(form) {
  if (!String(form?.name ?? '').trim()) return 'Give the storageArea a name.';
  const capacity = parseCapacityInput(form?.capacity);
  if (!capacity.ok) return capacity.error;
  return null;
}
