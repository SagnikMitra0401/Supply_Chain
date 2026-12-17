// Empties leftover `*_test` databases before a suite run.
//
// The Atlas tier caps a cluster at 500 collections. The suite uses one shared
// test database, but an aborted run before that change, or a manual experiment,
// can leave databases behind that still count against the cap. Starting each
// run from zero keeps the suite under it.
//
// Only `_test` databases are touched. The dev database (MONGODB_URI's own
// database) never ends in `_test`, so it cannot match.
//
// Collections are dropped one by one, not the database: a hosted cluster may
// allow collection work but not `dropDatabase`.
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
    if (!name.endsWith('_test')) throw new Error(`refusing to empty ${name}`);
    const db = client.db(name);
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    for (const collection of collections) {
      await db.collection(collection.name).drop();
    }
  }

  console.log(`Cleaned ${stale.length} leftover test database(s).`);
} finally {
  await client.close();
}
