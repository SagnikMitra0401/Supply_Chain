// Temporary verification fixture for the analytics charts and full browser
// walkthrough. Run without args to seed, with `cleanup` to remove everything.
import { MongoClient } from 'mongodb';
import { describeEnvErrors, loadEnv } from '../src/config/env.js';
import { checkPasswordPolicy, hashPassword } from '../src/auth/password.js';
import { createAuthStore } from '../src/auth/store.js';
import { ensureIndexes } from '../src/db/indexes.js';
import { normalizeReference } from '../src/domain/reference.js';

const env = loadEnv();
if (!env.ok) {
  console.error(describeEnvErrors(env.errors));
  process.exit(1);
}

const email = 'map-check@example.test';
const password = 'MapCheck!2345';
const organizationName = 'Map Check Logistics';
const cleanup = process.argv.includes('cleanup');
const DAY_MS = 24 * 60 * 60 * 1000;

const policy = checkPasswordPolicy(password);
if (!policy.ok) {
  console.error(policy.reason);
  process.exit(1);
}

const CARRIERS = ['Blue Line Cargo', 'Coastal Freight'];

const PLAN = [
  {
    city: 'Kolkata',
    point: [88.3639, 22.5726],
    shipments: [
      ['in_transit', 'live', 0],
      ['delayed', 'live', 0],
      ['delayed', 'live', 0],
      ['exception', 'live', 0],
      ['delivered', 'live', 0],
      ['in_transit', 'live', 0],
      ['cancelled', 'simulation', 0],
    ],
  },
  {
    city: 'Mumbai',
    point: [72.8777, 19.076],
    shipments: [
      ['in_transit', 'live', 1],
      ['in_transit', 'live', 1],
      ['delivered', 'live', 1],
      ['created', 'live', 1],
    ],
  },
  {
    city: 'Delhi',
    point: [77.209, 28.6139],
    shipments: [
      ['created', 'live', 2],
      ['exception', 'live', 2],
      ['delayed', 'simulation', 2],
    ],
  },
  { city: 'Chennai', point: [80.2707, 13.0827], shipments: [['in_transit', 'live', 4]] },
  { city: 'Jaipur', point: [75.7873, 26.9124], shipments: [['delivered', 'live', 20]] },
  { city: 'Guwahati', point: [91.7362, 26.1445], shipments: [['cancelled', 'live', 45]] },
];

const client = new MongoClient(env.config.mongodbUri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const db = client.db();

  if (cleanup) {
    const user = await db.collection('users').findOne({ email });
    const organization = await db.collection('organizations').findOne({ name: organizationName });
    const organizationId = organization?._id ?? null;

    if (organizationId) {
      for (const name of ['shipments', 'trackingEvents', 'auditLogs', 'carriers', 'hubs']) {
        await db.collection(name).deleteMany({ organizationId });
      }
      await db.collection('memberships').deleteMany({ organizationId });
      await db.collection('organizations').deleteOne({ _id: organizationId });
    }

    if (user) {
      await db.collection('memberships').deleteMany({ userId: user._id });
      await db.collection('sessions').deleteMany({ userId: user._id });
      await db.collection('users').deleteOne({ _id: user._id });
    }

    const remaining = {};
    for (const name of [
      'users',
      'organizations',
      'memberships',
      'shipments',
      'trackingEvents',
      'auditLogs',
      'carriers',
    ]) {
      remaining[name] = await db.collection(name).countDocuments();
    }
    console.log(`cleaned ${JSON.stringify(remaining)}`);
  } else {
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
    const organizationId = existing
      ? existing.organization._id
      : (await store.createOrganization(organizationName))._id;

    await store.createMembership({ organizationId, userId: user._id, role: 'org_admin' });

    const carriers = db.collection('carriers');
    await carriers.deleteMany({ organizationId });
    const carrierIds = [];
    for (const name of CARRIERS) {
      const { insertedId } = await carriers.insertOne({
        organizationId,
        name,
        integrationType: 'manual',
        integrationStatus: 'not_connected',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      carrierIds.push(insertedId);
    }

    const shipments = db.collection('shipments');
    await shipments.deleteMany({ organizationId });

    const now = new Date();
    const documents = [];
    let index = 0;

    for (const city of PLAN) {
      for (const [status, mode, ageDays] of city.shipments) {
        index += 1;
        const reference = `BUF-C-${String(index).padStart(3, '0')}`;
        const createdAt = new Date(now.getTime() - ageDays * DAY_MS - 2 * 60 * 60 * 1000);
        const carrierId = index === 3 || index === 14 ? carrierIds[0] : null;

        documents.push({
          organizationId,
          reference,
          referenceNormalized: normalizeReference(reference),
          mode,
          status,
          carrierId,
          origin: {
            point: { type: 'Point', coordinates: city.point },
            label: `${city.city} origin`,
          },
          destination: {
            point: { type: 'Point', coordinates: [city.point[0] + 1, city.point[1] + 0.6] },
            label: `${city.city} destination`,
          },
          currentLocation: { type: 'Point', coordinates: city.point },
          locationType: 'operator_reported',
          locationObservedAt: now,
          locationAccuracyMeters: null,
          plannedRoute: null,
          expectedDeliveryAt: null,
          deliveredAt: null,
          lastEventSequence: 1,
          createdAt,
          updatedAt: createdAt,
        });
      }
    }

    await shipments.insertMany(documents);
    console.log(
      `fixture organization=${String(organizationId)} shipments=${documents.length} carriers=${carrierIds.length}`,
    );
  }
} finally {
  await client.close();
}
