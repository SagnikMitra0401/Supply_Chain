import { MongoClient } from 'mongodb';
import { describeEnvErrors, loadEnv } from '../src/config/env.js';
import { checkPasswordPolicy, hashPassword } from '../src/auth/password.js';
import { createAuthStore } from '../src/auth/store.js';
import { createCustomerAccountStore } from '../src/store/customerAccounts.js';
import { createCustomerAddressStore } from '../src/store/customerAddresses.js';
import { createHubStore } from '../src/store/hubs.js';
import { createNetworkStore } from '../src/store/network.js';
import { createProductStore } from '../src/store/products.js';
import { createStockStore } from '../src/store/stock.js';
import { createStorageAreaStore } from '../src/store/storageAreas.js';
import { createTransportStore } from '../src/store/transport.js';
import { ensureIndexes } from '../src/db/indexes.js';

// A demo network that makes the long road real: stock sits in one minor hub in
// Tamil Nadu, the order is delivered near a minor hub in West Bengal, and the
// planner walks it through both zone majors. Every write goes through the same
// store the API uses, so the result is a normal organization, not a fixture.
//
// The script is idempotent: rows are found by their natural key (zone name, hub
// name, SKU, code and email) and a second run adds nothing.
const env = loadEnv();
if (!env.ok) {
  console.error(describeEnvErrors(env.errors));
  process.exit(1);
}

// A dedicated organization keeps the demo network apart from an existing dev
// organization that may already hold unrelated hubs and zones.
const organizationName = (process.env.SEED_ORGANIZATION_NAME ?? 'Demo Network Co').trim();
const operatorEmail = (process.env.SEED_OPERATOR_EMAIL ?? 'tower@demo.test').trim().toLowerCase();
const operatorPassword = process.env.SEED_OPERATOR_PASSWORD ?? '';
const customerEmail = (process.env.SEED_CUSTOMER_EMAIL ?? 'buyer@demo.test').trim().toLowerCase();
const customerPassword = process.env.SEED_CUSTOMER_PASSWORD ?? '';

for (const [name, value] of [
  ['SEED_OPERATOR_PASSWORD', operatorPassword],
  ['SEED_CUSTOMER_PASSWORD', customerPassword],
]) {
  if (!value) {
    console.error(`${name} must be set.`);
    process.exit(1);
  }
  const policy = checkPasswordPolicy(value);
  if (!policy.ok) {
    console.error(`${name}: ${policy.reason}`);
    process.exit(1);
  }
}

const ZONES = [
  { name: 'Tamil Nadu', maxDeliveryRadiusKm: 600 },
  { name: 'West Bengal', maxDeliveryRadiusKm: 600 },
];

const HUBS = [
  {
    name: 'Chennai Major',
    point: [80.2707, 13.0827],
    tier: 'major',
    role: 'major',
    zone: 'Tamil Nadu',
  },
  {
    name: 'Coimbatore Minor',
    point: [76.9558, 11.0168],
    tier: 'local',
    role: 'minor',
    zone: 'Tamil Nadu',
    coverageRadiusKm: 150,
  },
  {
    name: 'Kolkata Major',
    point: [88.3639, 22.5726],
    tier: 'major',
    role: 'major',
    zone: 'West Bengal',
  },
  {
    name: 'Durgapur Minor',
    point: [87.3119, 23.5204],
    tier: 'local',
    role: 'minor',
    zone: 'West Bengal',
    coverageRadiusKm: 120,
  },
  {
    name: 'Siliguri Satellite',
    point: [88.4271, 26.7271],
    tier: 'local',
    role: 'satellite',
    parent: 'Kolkata Major',
    coverageRadiusKm: 100,
  },
];

// A hub can only receive a transfer into an attached storage area, so every hub
// on the road owns one with room to spare.
const STORAGE_AREAS = [
  { name: 'Coimbatore Store', hub: 'Coimbatore Minor', capacityUnits: 200 },
  { name: 'Chennai Consolidation', hub: 'Chennai Major', capacityUnits: 400 },
  { name: 'Kolkata Linehaul', hub: 'Kolkata Major', capacityUnits: 400 },
  { name: 'Durgapur Local', hub: 'Durgapur Minor', capacityUnits: 200 },
];

const PRODUCTS = [
  {
    sku: 'DEMO-VALVE-1',
    name: 'Brass gate valve 15 mm',
    unit: 'each',
    reorderPointUnits: 20,
    // Only one minor hub in Tamil Nadu holds this item.
    stock: [{ hub: 'Coimbatore Minor', quantity: 40 }],
  },
  {
    sku: 'DEMO-GASKET-1',
    name: 'Rubber gasket 50 mm',
    unit: 'each',
    reorderPointUnits: 30,
    // A second item that both zones already hold, for a local order.
    stock: [
      { hub: 'Chennai Major', quantity: 60 },
      { hub: 'Kolkata Major', quantity: 60 },
    ],
  },
];

const DESTINATION = {
  point: { type: 'Point', coordinates: [87.35, 23.55] },
  label: 'Demo customer, Durgapur',
};

const client = new MongoClient(env.config.mongodbUri, { serverSelectionTimeoutMS: 8000 });

async function main() {
  await client.connect();
  const db = client.db();
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const network = createNetworkStore(db);
  const hubStore = createHubStore(db);
  const storageStore = createStorageAreaStore(db);
  const productStore = createProductStore(db);
  const transportStore = createTransportStore(db);
  const accountStore = createCustomerAccountStore(db);
  const stockStore = createStockStore(db);

  const organization = await findOrCreateOrganization({ db, auth, name: organizationName });

  const operator = await findOrCreateUser({
    auth,
    email: operatorEmail,
    password: operatorPassword,
    displayName: 'Demo tower operator',
  });
  await auth.createMembership({
    organizationId: organization._id,
    userId: operator.user._id,
    role: 'org_admin',
  });

  const zoneByName = new Map();
  for (const zone of ZONES) {
    const row = await findOrCreate(
      db.collection('networkZones'),
      { organizationId: organization._id, name: zone.name },
      () => network.createZone({ organizationId: organization._id, input: zone }),
    );
    zoneByName.set(zone.name, row);
  }

  const hubByName = new Map();
  for (const spec of HUBS) {
    const hub = await findOrCreate(
      db.collection('hubs'),
      { organizationId: organization._id, name: spec.name },
      () =>
        hubStore.create({
          organizationId: organization._id,
          input: {
            name: spec.name,
            location: { type: 'Point', coordinates: spec.point },
            tier: spec.tier,
          },
        }),
    );
    hubByName.set(spec.name, hub);

    const networkInput =
      spec.role === 'satellite'
        ? {
            role: 'satellite',
            parentHubId: String(hubByName.get(spec.parent)._id),
            coverageRadiusKm: spec.coverageRadiusKm,
          }
        : {
            role: spec.role,
            networkZoneId: String(zoneByName.get(spec.zone)._id),
            coverageRadiusKm: spec.coverageRadiusKm ?? null,
          };
    await network.assignHub({
      organizationId: organization._id,
      hubId: String(hub._id),
      input: networkInput,
    });
  }

  const areaByName = new Map();
  for (const spec of STORAGE_AREAS) {
    const area = await findOrCreate(
      db.collection('storageAreas'),
      { organizationId: organization._id, name: spec.name },
      () =>
        storageStore.create({
          organizationId: organization._id,
          input: { name: spec.name, capacityUnits: spec.capacityUnits },
        }),
    );
    await storageStore.setCapacity({
      organizationId: organization._id,
      storageAreaId: String(area._id),
      capacityUnits: spec.capacityUnits,
    });
    await storageStore.addHub({
      organizationId: organization._id,
      storageAreaId: String(area._id),
      hubId: String(hubByName.get(spec.hub)._id),
    });
    areaByName.set(spec.name, area);
  }

  const productBySku = new Map();
  for (const spec of PRODUCTS) {
    const product = await findOrCreate(
      db.collection('products'),
      { organizationId: organization._id, sku: spec.sku },
      () =>
        productStore.create({
          organizationId: organization._id,
          input: {
            sku: spec.sku,
            name: spec.name,
            unit: spec.unit,
            reorderPointUnits: spec.reorderPointUnits,
          },
        }),
    );
    productBySku.set(spec.sku, product);

    for (const line of spec.stock) {
      const hub = hubByName.get(line.hub);
      const area = areaByName.get(STORAGE_AREAS.find((entry) => entry.hub === line.hub).name);
      const held = await db.collection('stockBatches').findOne({
        organizationId: organization._id,
        hubId: hub._id,
        productId: product._id,
      });
      if (held) continue;

      await stockStore.receive({
        organizationId: organization._id,
        input: {
          mode: 'live',
          hubId: String(hub._id),
          storageAreaId: String(area._id),
          productId: String(product._id),
          quantity: line.quantity,
          lotCode: `${spec.sku}-${line.hub.replace(/\s+/g, '-').toUpperCase()}`,
        },
        actorId: operator.user._id,
      });
    }
  }

  const service = await findOrCreate(
    db.collection('transportServices'),
    { organizationId: organization._id, code: 'DEMO-ROAD' },
    () =>
      transportStore.create({
        organizationId: organization._id,
        input: {
          code: 'DEMO-ROAD',
          name: 'Demo road linehaul, 24 h',
          mode: 'road',
          serviceLevel: 'standard',
          transitHours: 24,
          capacityUnits: 6,
        },
      }),
  );

  const account = await findOrCreate(
    db.collection('customerAccounts'),
    { organizationId: organization._id, codeNormalized: 'DEMO-BUYER' },
    () =>
      accountStore.create({
        organizationId: organization._id,
        input: {
          code: 'DEMO-BUYER',
          name: 'Demo Buyer',
          contacts: [{ name: 'Demo Buyer', email: customerEmail }],
          defaultDestination: DESTINATION,
        },
      }),
  );

  // C9: two saved sites, so the portal picker can show that the promise and the
  // hub plan follow the chosen address. The first one is the default.
  const addressStore = createCustomerAddressStore(db);
  const savedAddresses = await addressStore.list({
    organizationId: organization._id,
    customerAccountId: account._id,
  });
  const addressSeeds = [
    { label: 'Durgapur site', point: DESTINATION.point },
    { label: 'Chennai site', point: { type: 'Point', coordinates: [80.2707, 13.0827] } },
  ];
  for (const seed of addressSeeds) {
    if (savedAddresses.some((address) => address.label === seed.label)) continue;
    await addressStore.create({
      organizationId: organization._id,
      customerAccountId: account._id,
      input: { label: seed.label, point: seed.point, contactName: 'Demo Buyer' },
    });
  }

  const customer = await findOrCreateUser({
    auth,
    email: customerEmail,
    password: customerPassword,
    displayName: 'Demo Buyer',
  });
  await auth.createMembership({
    organizationId: organization._id,
    userId: customer.user._id,
    role: 'customer',
    customerAccountId: account._id,
  });

  const onHand = await db
    .collection('inventoryMovements')
    .countDocuments({ organizationId: organization._id, mode: 'live' });

  console.log('Demo network ready.');
  console.log(`  organization : ${organizationName}`);
  console.log(`  operator     : ${operatorEmail}${operator.existed ? ' (existing user)' : ''}`);
  console.log(`  portal user  : ${customerEmail}${customer.existed ? ' (existing user)' : ''}`);
  console.log('');
  console.log('Sign in with the passwords you passed in:');
  console.log(`  SEED_OPERATOR_PASSWORD → the control tower (org admin)`);
  console.log(`  SEED_CUSTOMER_PASSWORD → the customer portal`);
  console.log('');
  console.log(`  Tamil Nadu  : Chennai Major, Coimbatore Minor`);
  console.log(`  West Bengal : Kolkata Major, Durgapur Minor, Siliguri Satellite`);
  console.log(`  product     : DEMO-VALVE-1 stocked only at Coimbatore Minor (40)`);
  console.log(`  service     : DEMO-ROAD, 6 units per vehicle -> a 10-unit line is 2 parts`);
  console.log(`  delivery    : ${DESTINATION.label} (default), Chennai site (second saved address)`);
  console.log(`  stock rows  : ${onHand} movement(s) in live mode`);
  console.log('');
  console.log(`  serviceId=${String(service._id)} customerAccountId=${String(account._id)}`);
}

async function findOrCreateOrganization({ db, auth, name }) {
  const existing = await db.collection('organizations').findOne({ name });
  if (existing) return existing;
  return auth.createOrganization(name);
}

async function findOrCreateUser({ auth, email, password, displayName }) {
  const existing = await auth.findUserByEmail(email);
  if (existing) return { user: existing, existed: true };
  const user = await auth.createUser({
    email,
    passwordHash: await hashPassword(password),
    displayName,
  });
  return { user, existed: false };
}

async function findOrCreate(collection, filter, create) {
  const existing = await collection.findOne(filter);
  if (existing) return existing;
  return create();
}

try {
  await main();
} finally {
  await client.close();
}
