// CI-only helper: bring up a single-node replica set and wait for a primary.
// `docker compose` performs the same steps for local development.
//
// Safety: this never initiates a replica set that is already managed. If the
// server reports a set name, the script only waits for a writable primary.
import { MongoClient } from 'mongodb';

const rawUri = process.env.MONGODB_URI?.trim();
if (!rawUri) {
  console.error('MONGODB_URI is required.');
  process.exit(1);
}

const replicaSet = (process.env.MONGO_REPLICA_SET ?? 'rs0').trim();
const host = (process.env.MONGO_REPLICA_HOST ?? '127.0.0.1:27017').trim();
const WAIT_MS = 60000;
const POLL_MS = 1000;

// Connecting before a primary exists needs a direct connection, and the driver
// rejects `replicaSet` alongside `directConnection`, so drop that parameter.
// SRV URIs (Atlas) manage discovery themselves and cannot use a direct
// connection, so they connect normally and this script only waits.
const parsedUri = new URL(rawUri);
const isSrv = parsedUri.protocol === 'mongodb+srv:';
parsedUri.searchParams.delete('replicaSet');

const client = new MongoClient(parsedUri.toString(), {
  serverSelectionTimeoutMS: 5000,
  ...(isSrv ? {} : { directConnection: true }),
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ensureSet(admin) {
  let hello;

  try {
    hello = await admin.command({ hello: 1 });
  } catch (error) {
    throw new Error(`cannot reach MongoDB: ${error?.message ?? 'unknown error'}`, {
      cause: error,
    });
  }

  if (!hello.setName) {
    await admin.command({
      replSetInitiate: { _id: replicaSet, members: [{ _id: 0, host }] },
    });
  }
}

async function waitForPrimary(admin) {
  const deadline = Date.now() + WAIT_MS;

  while (Date.now() < deadline) {
    const hello = await admin.command({ hello: 1 });
    if (hello.isWritablePrimary) return;
    await sleep(POLL_MS);
  }

  throw new Error(`timed out after ${WAIT_MS}ms waiting for a writable primary`);
}

try {
  await client.connect();
  const admin = client.db('admin');
  await ensureSet(admin);
  await waitForPrimary(admin);
  console.log('replica set primary is ready');
  process.exitCode = 0;
} catch (error) {
  console.error(`replica set setup failed: ${error?.message ?? 'unknown error'}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
