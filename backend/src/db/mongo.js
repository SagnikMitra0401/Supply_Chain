import { MongoClient } from 'mongodb';

const HEALTH_TIMEOUT_MS = 2000;

export function createMongoClient(uri) {
  return new MongoClient(uri, {
    serverSelectionTimeoutMS: HEALTH_TIMEOUT_MS,
    connectTimeoutMS: HEALTH_TIMEOUT_MS,
  });
}

export async function checkMongoHealth(client) {
  const startedAt = process.hrtime.bigint();
  await client.db().command({ ping: 1 });
  const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
  return { latencyMs: Math.round(elapsedMs) };
}
