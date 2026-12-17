export function testDatabase(uri) {
  // A plain mongodb:// URI may list several hosts, which `new URL` refuses. The
  // database name is always the first path segment after the host list, so the
  // swap is done on the text and both URI shapes keep working.
  const [head, rest] = splitDatabasePath(uri);
  const queryStart = rest.indexOf('?');
  const current = queryStart === -1 ? rest : rest.slice(0, queryStart);
  const query = queryStart === -1 ? '' : rest.slice(queryStart);
  const base = current.endsWith('_test') ? current.slice(0, -'_test'.length) : current;

  // One database for the whole suite. Every file resets it before use, and the
  // runner uses one worker, so files never share data and the cluster never
  // holds more than one test database. A hosted free tier caps the whole
  // cluster at 500 collections, and a database per file crosses that cap.
  const name = `${base || 'supply_chain'}_test`;

  return { uri: `${head}/${name}${query}`, name };
}

function splitDatabasePath(uri) {
  const schemeEnd = uri.indexOf('://');
  const afterScheme = schemeEnd === -1 ? 0 : schemeEnd + 3;
  const slash = uri.indexOf('/', afterScheme);
  // Credentials can contain encoded slashes, so the host list ends at the first
  // slash after the last '@' (or after the scheme when there are no credentials).
  const anchor = Math.max(uri.lastIndexOf('@'), afterScheme - 1);
  if (slash === -1 || slash < anchor) return [uri, ''];
  return [uri.slice(0, slash), uri.slice(slash + 1)];
}

// Empty a test database without dropping it. A hosted cluster may allow
// collection work but not `dropDatabase`, so every collection is dropped by
// name. A name that does not end in `_test` is refused, so a wrong uri can never
// empty a real database.
export async function resetTestDatabase(db) {
  const name = db.databaseName;
  if (!name.endsWith('_test')) {
    throw new Error(`refusing to reset ${name}: a test database must end in _test`);
  }

  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  for (const { name: collection } of collections) {
    await db.collection(collection).drop();
  }
}
