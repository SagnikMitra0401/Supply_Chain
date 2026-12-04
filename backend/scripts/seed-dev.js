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

const email = (process.env.SEED_ADMIN_EMAIL ?? '').trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD ?? '';
const organizationName = (process.env.SEED_ORGANIZATION_NAME ?? 'Demo Logistics').trim();

if (!email || !password) {
  console.error('SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be set.');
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
  const existingOrganization = memberships.find(
    (entry) => entry.organization.name === organizationName,
  );
  const organizationId = existingOrganization
    ? existingOrganization.organization._id
    : (await store.createOrganization(organizationName))._id;

  await store.createMembership({ organizationId, userId: user._id, role: 'org_admin' });

  console.log(`seeded organization=${String(organizationId)} user=${String(user._id)}`);
} finally {
  await client.close();
}
