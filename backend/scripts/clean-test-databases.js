// Drops leftover `*_test` databases before a suite run.
//
// The Atlas tier caps a cluster at 500 collections. A test database creates one
// collection per store (about 20), so twelve parallel test files plus leftovers
// from an aborted run reach that cap and a late test fails while setting up its
// indexes. Starting each run from zero keeps the suite under the cap.
//
// Only `_test` databases are touched. The dev database (MONGODB_URI's own
// database) never ends in `_test`, so it cannot match.
import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI;
if (!uri) {
  // Without a database the suite skips its integration tests, so there is
  // nothing to clean and `npm test` must still run.
  console.log('MONGODB_URI is not set; skipping test-database cleanup.');
  process.exit(0);
}

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const { databases } = await client.db().admin().listDatabases();
  const stale = databases.map((row) => row.name).filter((name) => name.endsWith('_test'));

  for (const name of stale) {
    if (!name.endsWith('_test')) throw new Error(`refusing to drop ${name}`);
    await client.db(name).dropDatabase();
  }

  console.log(`Cleaned ${stale.length} leftover test database(s).`);
} finally {
  await client.close();
}
