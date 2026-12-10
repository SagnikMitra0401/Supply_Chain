function isoOrNull(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// ADR 0019: `capacityUnits: null` means uncapped. The UI must render "uncapped"
// rather than a limit, so the null is preserved rather than defaulted away.
export function toStorageAreaResource(storageArea) {
  return {
    id: String(storageArea._id),
    name: storageArea.name,
    capacityUnits: Number.isInteger(storageArea.capacityUnits) ? storageArea.capacityUnits : null,
    uncapped: !Number.isInteger(storageArea.capacityUnits),
    hubs: Array.isArray(storageArea.hubs) ? storageArea.hubs : [],
    createdAt: isoOrNull(storageArea.createdAt),
    updatedAt: isoOrNull(storageArea.updatedAt),
  };
}
