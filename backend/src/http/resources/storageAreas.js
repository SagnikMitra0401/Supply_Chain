const MIGRATION_HINT =
  'This database still holds the old zone collections. Run backend/scripts/migrate-storage-areas.js --apply before using storage areas.';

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

// N6: every storage-area list answers with the same shape. When the database has
// not run the rename, the empty list is named as a migration gap and the hint
// names the script, so no route can forget one of the two fields.
export function toStorageAreaListResponse(rows, legacy = null) {
  const migrationRequired = Boolean(legacy?.required);

  return {
    storageAreas: rows.map(toStorageAreaResource),
    migrationRequired,
    migrationHint: migrationRequired ? MIGRATION_HINT : null,
  };
}
