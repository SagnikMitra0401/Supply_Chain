import { MongoClient } from 'mongodb';
import { checkPasswordPolicy, hashPassword } from '../src/auth/password.js';
import { createAuthStore } from '../src/auth/store.js';
import { createCustomerAccountStore } from '../src/store/customerAccounts.js';
import { createOrderStore } from '../src/store/orders.js';
import { createProductStore } from '../src/store/products.js';
import { ensureIndexes } from '../src/db/indexes.js';
import { describeEnvErrors, loadEnv } from '../src/config/env.js';

// C6: an idempotent demo for the customer side. It creates one customer account, one
// portal user, and up to three simulated portal orders. Nothing real is promised:
// every order is created with mode `simulation`.
const env = loadEnv();
if (!env.ok) {
  console.error(describeEnvErrors(env.errors));
  process.exit(1);
}

const organizationName = (process.env.SEED_ORGANIZATION_NAME ?? 'Demo Logistics').trim();
const email = (process.env.SEED_CUSTOMER_EMAIL ?? 'customer@demo.test').trim().toLowerCase();
const password = process.env.SEED_CUSTOMER_PASSWORD ?? '';
const destinationLabel = process.env.SEED_CUSTOMER_DESTINATION ?? 'Demo customer, Pune';

if (!password) {
  console.error('SEED_CUSTOMER_PASSWORD must be set.');
  process.exit(1);
}
const policy = checkPasswordPolicy(password);
if (!policy.ok) {
  console.error(policy.reason);
  process.exit(1);
}

const client = new MongoClient(env.config.mongodbUri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const db = client.db();
  await ensureIndexes(db);

  const auth = createAuthStore(db);
  const accounts = createCustomerAccountStore(db);
  const products = createProductStore(db);
  const orders = createOrderStore(db);

  const organization = await db.collection('organizations').findOne({ name: organizationName });
  if (!organization) {
    console.error(
      `Organization "${organizationName}" was not found. Run scripts/seed-dev.js first.`,
    );
    process.exit(1);
  }

  let account = await db.collection('customerAccounts').findOne({
    organizationId: organization._id,
    codeNormalized: 'PORTAL-DEMO',
  });
  if (!account) {
    account = await accounts.create({
      organizationId: organization._id,
      input: {
        code: 'PORTAL-DEMO',
        name: 'Demo Customer',
        contacts: [{ name: 'Demo Buyer', email }],
        defaultDestination: {
          point: { type: 'Point', coordinates: [73.8567, 18.5204] },
          label: destinationLabel,
        },
      },
    });
  }

  let user = await auth.findUserByEmail(email);
  if (!user) {
    user = await auth.createUser({
      email,
      passwordHash: await hashPassword(password),
      displayName: 'Demo Buyer',
    });
  }
  await auth.createMembership({
    organizationId: organization._id,
    userId: user._id,
    role: 'customer',
    customerAccountId: account._id,
  });

  const catalog = (await products.list({ organizationId: organization._id })).filter(
    (product) => product.status === 'active',
  );
  if (catalog.length === 0) {
    console.error('No active product exists, so there is nothing to order. Add a product first.');
    process.exit(1);
  }

  const existing = await db.collection('customerOrders').countDocuments({
    organizationId: organization._id,
    customerAccountId: account._id,
  });
  const wanted = Math.max(0, 3 - existing);

  for (let index = 0; index < wanted; index += 1) {
    await orders.create({
      organizationId: organization._id,
      input: {
        reference: `PORTAL-DEMO-${Date.now().toString(36).toUpperCase()}-${index}`,
        mode: 'simulation',
        destination: account.defaultDestination,
        lines: [{ productId: String(catalog[index % catalog.length]._id), quantity: 1 + index }],
        customerReference: `PO-${1000 + index}`,
      },
      actorId: user._id,
      customerAccountId: account._id,
      placedVia: 'portal',
    });
  }

  console.log(
    `seeded customer=${account.code} user=${email} newOrders=${wanted} sign in at the portal with the password you set`,
  );
} finally {
  await client.close();
}
