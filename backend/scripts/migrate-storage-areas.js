// N6 one-way migration. Dry run by default; pass --apply to change the database.
//   node --env-file-if-exists=.env scripts/migrate-storage-areas.js
//   node --env-file-if-exists=.env scripts/migrate-storage-areas.js --apply
//
// Only MONGODB_URI is needed. The script does not load the full app config, so it
// runs without PORT and the other HTTP settings.
import { MongoClient } from 'mongodb';
import { migrateStorageAreas } from '../src/db/migrations/storageAreas.js';

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is not set. Use --env-file-if-exists=.env or pass it in the environment.');
  process.exit(1);
}

const apply = process.argv.includes('--apply');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const result = await migrateStorageAreas(client.db(), { apply });
  console.log(JSON.stringify(result, null, 2));
  if (!apply) console.log('Dry run. Re-run with --apply to change the database.');
} finally {
  await client.close();
}
