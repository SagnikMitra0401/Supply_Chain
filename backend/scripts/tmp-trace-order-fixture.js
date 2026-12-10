// Temporary check fixture for the tracing tables in the Orders tab.
// Run with no args to seed an order that has transfer legs, or `cleanup`.
// Everything is written through the running API, so the leg plan is real.
import { MongoClient } from 'mongodb';
import { describeEnvErrors, loadEnv } from '../src/config/env.js';
import { checkPasswordPolicy, hashPassword } from '../src/auth/password.js';
import { createAuthStore } from '../src/auth/store.js';
import { ensureIndexes } from '../src/db/indexes.js';

const env = loadEnv();
if (!env.ok) {
  console.error(describeEnvErrors(env.errors));
  process.exit(1);
}

const email = 'trace-check@example.test';
const password = 'TraceCheck!2345';
const organizationName = 'Trace Check Logistics';
const base = `http://127.0.0.1:${process.env.PORT ?? 4000}`;
const origin = process.env.CLIENT_ORIGIN ?? 'http://localhost:5173';
const cleanup = process.argv.includes('cleanup');

const policy = checkPasswordPolicy(password);
if (!policy.ok) {
  console.error(policy.reason);
  process.exit(1);
}

const NORTH_MAJOR = { name: 'Delhi Check Major', point: [77.209, 28.6139] };
const SOUTH_MAJOR = { name: 'Pune Check Major', point: [73.8567, 18.5204] };
const SOUTH_MINOR = { name: 'Nashik Check Minor', point: [73.7898, 19.9975] };
const DESTINATION = { point: [73.79, 18.9], label: 'Nashik check customer' };

const client = new MongoClient(env.config.mongodbUri, { serverSelectionTimeoutMS: 8000 });

async function main() {
  await client.connect();
  const db = client.db();

  if (cleanup) {
    const organization = await db.collection('organizations').findOne({ name: organizationName });
    if (organization) {
      const organizationId = organization._id;
      for (const name of [
        'shipments',
        'trackingEvents',
        'auditLogs',
        'carriers',
        'hubs',
        'storageAreas',
        'hubStorageAreas',
        'products',
        'inventoryMovements',
        'inventoryBatches',
        'stockLevels',
        'networkZones',
        'transportServices',
        'customerOrders',
        'allocations',
        'orderLegPlans',
      ]) {
        await db.collection(name).deleteMany({ organizationId });
      }
      await db.collection('memberships').deleteMany({ organizationId });
      await db.collection('organizations').deleteOne({ _id: organizationId });
    }
    const user = await db.collection('users').findOne({ email });
    if (user) {
      await db.collection('memberships').deleteMany({ userId: user._id });
      await db.collection('sessions').deleteMany({ userId: user._id });
      await db.collection('users').deleteOne({ _id: user._id });
    }
    console.log('cleaned');
    return;
  }

  await ensureIndexes(db);
  const store = createAuthStore(db);
  let user = await store.findUserByEmail(email);
  if (!user) {
    user = await store.createUser({
      email,
      passwordHash: await hashPassword(password),
      displayName: null,
    });
  }
  const memberships = await store.listMembershipsForUser(user._id);
  const existing = memberships.find((entry) => entry.organization.name === organizationName);
  if (!existing) {
    const organization = await store.createOrganization(organizationName);
    await store.createMembership({ organizationId: organization._id, userId: user._id, role: 'org_admin' });
  }

  const login = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw new Error(`login failed: ${login.status} ${await login.text()}`);
  const session = {
    cookie: login.headers.getSetCookie().map((line) => line.split(';')[0]).join('; '),
    csrfToken: (await login.json()).csrfToken,
  };

  const call = async (method, path, body) => {
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      headers: {
        cookie: session.cookie,
        origin,
        ...(body ? { 'content-type': 'application/json' } : {}),
        'x-csrf-token': session.csrfToken,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text}`);
    return text ? JSON.parse(text) : null;
  };

  const createHub = async (spec, tier) =>
    call('POST', '/hubs', { name: spec.name, location: { type: 'Point', coordinates: spec.point }, tier });

  const northZone = await call('POST', '/network-zones', { name: 'Check North', maxDeliveryRadiusKm: 400 });
  const southZone = await call('POST', '/network-zones', { name: 'Check South', maxDeliveryRadiusKm: 400 });

  const northMajor = await createHub(NORTH_MAJOR, 'major');
  const southMajor = await createHub(SOUTH_MAJOR, 'major');
  const southMinor = await createHub(SOUTH_MINOR, 'local');

  await call('PATCH', `/hubs/${northMajor.id}/network`, { role: 'major', networkZoneId: northZone.id });
  await call('PATCH', `/hubs/${southMajor.id}/network`, { role: 'major', networkZoneId: southZone.id });
  await call('PATCH', `/hubs/${southMinor.id}/network`, {
    role: 'minor',
    networkZoneId: southZone.id,
    coverageRadiusKm: 200,
  });

  const northStore = await call('POST', '/storage-areas', { name: 'Check North Store' });
  const southStore = await call('POST', '/storage-areas', { name: 'Check South Store' });
  await call('POST', `/storage-areas/${northStore.id}/hubs`, { hubId: northMajor.id });
  await call('POST', `/storage-areas/${southStore.id}/hubs`, { hubId: southMajor.id });
  await call('POST', `/storage-areas/${southStore.id}/hubs`, { hubId: southMinor.id });

  const product = await call('POST', '/products', {
    sku: 'TRACE-CHK-1',
    name: 'Trace check tote',
    unit: 'each',
  });
  await call('POST', '/inventory/receipts', {
    mode: 'live',
    hubId: northMajor.id,
    storageAreaId: northStore.id,
    productId: product.id,
    quantity: 20,
  });

  const service = await call('POST', '/transport-services', {
    code: 'TRACE-ROAD',
    name: 'Trace road 12h',
    mode: 'road',
    serviceLevel: 'express',
    transitHours: 12,
    capacityUnits: 2,
  });

  const order = await call('POST', '/orders', {
    reference: 'TRACE-1001',
    mode: 'live',
    serviceLevel: 'express',
    transportServiceId: service.id,
    destination: {
      point: { type: 'Point', coordinates: DESTINATION.point },
      label: DESTINATION.label,
    },
    lines: [{ productId: product.id, quantity: 5 }],
  });
  await call('POST', `/orders/${order.id}/allocate`);
  await call('POST', `/orders/${order.id}/dispatch`);

  const journey = await call('GET', `/orders/${order.id}/journey`);
  console.log(`order=${order.id} ${journey.stage} ${journey.progressPercent}% legs=${journey.legs.length}`);
  for (const leg of journey.legs) {
    console.log(
      `  ${leg.reference} hop=${leg.hopIndex + 1}/${leg.hopCount} part=${leg.partIndex}/${leg.partCount} ` +
        `${leg.kind} ${leg.status} ${leg.fromHub?.name ?? '?'} → ${leg.toHub?.name ?? 'customer'} qty=${leg.quantity}`,
    );
  }
}

try {
  await main();
} finally {
  await client.close();
}
