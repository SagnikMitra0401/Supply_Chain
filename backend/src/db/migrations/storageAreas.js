// N6: one-way rename of storage zones to storage areas (ADR 0019).
// Movement history is never rewritten in meaning: only the field name changes,
// so the ledger folds to the same totals before and after.
//
// The app creates `storageAreas` (and its indexes) whenever it starts, so the
// target collection can exist and be empty before the migration runs. In that
// case the old documents are merged into it and the legacy collection is
// dropped; skipping the rename with "target exists" stranded the data.

const COLLECTION_RENAMES = [
  ['zones', 'storageAreas'],
  ['hubZones', 'hubStorageAreas'],
];

const FIELD_RENAMES = [
  ['allocations', [['zoneId', 'storageAreaId']]],
  ['stockBatches', [['zoneId', 'storageAreaId']]],
  ['stockLevels', [['zoneId', 'storageAreaId']]],
  ['inventoryMovements', [['zoneId', 'storageAreaId']]],
  ['products', [['defaultZoneId', 'defaultStorageAreaId']]],
  ['hubStorageAreas', [['zoneId', 'storageAreaId']]],
  [
    'orderLegPlans',
    [
      ['fromZoneId', 'fromStorageAreaId'],
      ['toZoneId', 'toStorageAreaId'],
    ],
  ],
];

const MERGE_BATCH = 500;

async function existingCollections(db) {
  const rows = await db.listCollections({}, { nameOnly: true }).toArray();
  return new Set(rows.map((row) => row.name));
}

// Copies every source document whose _id is not already in the target, then
// drops the source. Idempotent: a second run finds no source collection.
async function mergeCollection(db, from, to) {
  let inserted = 0;
  let batch = [];

  const flush = async () => {
    if (batch.length === 0) return;
    const operations = batch.map((doc) => {
      const { _id, ...rest } = doc;
      return {
        updateOne: { filter: { _id }, update: { $setOnInsert: rest }, upsert: true },
      };
    });
    const result = await db.collection(to).bulkWrite(operations, { ordered: false });
    inserted += result.upsertedCount;
    batch = [];
  };

  for await (const doc of db.collection(from).find({})) {
    batch.push(doc);
    if (batch.length >= MERGE_BATCH) await flush();
  }
  await flush();

  await db.collection(from).drop();
  return inserted;
}

// Returns what would change (or changed). `plan` and `fields` are populated on
// a dry run too, so an operator can read the steps before applying them.
export async function migrateStorageAreas(db, { apply = false } = {}) {
  let present = await existingCollections(db);
  const plan = [];
  const collectionSteps = [];

  for (const [from, to] of COLLECTION_RENAMES) {
    if (!present.has(from)) continue;

    if (!present.has(to)) {
      plan.push({ step: 'renameCollection', from, to });
      collectionSteps.push({ kind: 'rename', from, to });
      continue;
    }

    const sourceCount = await db.collection(from).countDocuments({});
    plan.push({ step: 'mergeCollections', from, to, sourceCount });
    collectionSteps.push({ kind: 'merge', from, to });
  }

  // Field counts include the legacy collection, because before the merge runs
  // the documents still live there under the old collection name.
  const legacySourceFor = (collection) =>
    COLLECTION_RENAMES.find(([, to]) => to === collection)?.[0];
  const countOldField = async (collection, field) => {
    const legacy = legacySourceFor(collection);
    const sources = present.has(collection) ? [collection] : [];
    if (legacy && present.has(legacy)) sources.push(legacy);
    let count = 0;
    for (const source of sources) {
      count += await db.collection(source).countDocuments({ [field]: { $exists: true } });
    }
    return count;
  };

  const fields = [];
  for (const [collection, renames] of FIELD_RENAMES) {
    for (const [from, to] of renames) {
      const count = await countOldField(collection, from);
      if (count > 0) fields.push({ collection, from, to, count });
    }
  }

  if (!apply) return { applied: false, plan, fields };

  for (const step of collectionSteps) {
    if (step.kind === 'rename') await db.collection(step.from).rename(step.to);
    else await mergeCollection(db, step.from, step.to);
  }

  present = await existingCollections(db);
  for (const step of fields) {
    if (!present.has(step.collection)) continue;
    await db
      .collection(step.collection)
      .updateMany({ [step.from]: { $exists: true } }, { $rename: { [step.from]: step.to } });
  }

  return { applied: true, plan, fields };
}
