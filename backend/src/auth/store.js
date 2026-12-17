import { toObjectId } from '../lib/ids.js';
import {
  SESSION_ABSOLUTE_MS,
  SESSION_IDLE_MS,
  SESSION_TOUCH_INTERVAL_MS,
  isSessionExpired,
} from './sessionPolicy.js';
import { createToken, hashToken } from './tokens.js';

export function createAuthStore(db) {
  const users = db.collection('users');
  const organizations = db.collection('organizations');
  const memberships = db.collection('memberships');
  const sessions = db.collection('sessions');

  return {
    async findUserByEmail(email) {
      return users.findOne({ email });
    },

    async findUserById(userId) {
      const id = toObjectId(userId);
      if (!id) return null;
      return users.findOne({ _id: id });
    },

    async createUser({ email, passwordHash, displayName = null }) {
      const now = new Date();
      const document = {
        email,
        passwordHash,
        displayName,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      };
      const { insertedId } = await users.insertOne(document);
      return { ...document, _id: insertedId };
    },

    async createOrganization(name) {
      const now = new Date();
      const document = { name, status: 'active', createdAt: now, updatedAt: now };
      const { insertedId } = await organizations.insertOne(document);
      return { ...document, _id: insertedId };
    },

    async createMembership({
      organizationId,
      userId,
      role,
      status = 'active',
      customerAccountId = null,
    }) {
      const now = new Date();
      const organization = toObjectId(organizationId);
      const user = toObjectId(userId);
      if (!organization || !user)
        throw new Error('Membership requires a valid user and organization.');
      // ADR 0023: a customer membership names the one account it may read. It is
      // stored on the membership, never sent by the client.
      await memberships.updateOne(
        { organizationId: organization, userId: user },
        {
          $set: {
            role,
            status,
            customerAccountId: customerAccountId ? toObjectId(customerAccountId) : null,
            updatedAt: now,
          },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true },
      );
      return memberships.findOne({ organizationId: organization, userId: user });
    },

    async findMembership(userId, organizationId) {
      const user = toObjectId(userId);
      const organization = toObjectId(organizationId);
      if (!user || !organization) return null;
      return memberships.findOne({ userId: user, organizationId: organization, status: 'active' });
    },

    async listMembershipsForUser(userId) {
      const id = toObjectId(userId);
      if (!id) return [];

      const rows = await memberships
        .find({ userId: id, status: 'active' })
        .sort({ createdAt: 1 })
        .toArray();
      if (rows.length === 0) return [];

      const found = await organizations
        .find({ _id: { $in: rows.map((row) => row.organizationId) } })
        .toArray();
      const byId = new Map(found.map((organization) => [String(organization._id), organization]));

      return rows
        .map((membership) => ({
          membership,
          organization: byId.get(String(membership.organizationId)),
        }))
        .filter((entry) => entry.organization !== undefined);
    },

    async createSession({ userId, activeOrganizationId = null }) {
      const token = createToken();
      const now = new Date();
      const document = {
        tokenHash: hashToken(token),
        userId: toObjectId(userId),
        activeOrganizationId: activeOrganizationId ? toObjectId(activeOrganizationId) : null,
        csrfToken: createToken(),
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
        absoluteExpiresAt: new Date(now.getTime() + SESSION_ABSOLUTE_MS),
        revokedAt: null,
      };
      await sessions.insertOne(document);
      return { token, session: document };
    },

    async findSession(token) {
      if (typeof token !== 'string' || token.length === 0) return null;
      const session = await sessions.findOne({ tokenHash: hashToken(token) });
      if (!session || session.revokedAt) return null;

      if (isSessionExpired(session)) return null;
      return session;
    },

    async touchSession(session) {
      const now = new Date();
      if (now.getTime() - session.lastSeenAt.getTime() < SESSION_TOUCH_INTERVAL_MS) return;
      await sessions.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { lastSeenAt: now, expiresAt: new Date(now.getTime() + SESSION_IDLE_MS) } },
      );
    },

    async revokeSession(session) {
      await sessions.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
    },

    async setActiveOrganization(session, organizationId) {
      const organization = toObjectId(organizationId);
      await sessions.updateOne(
        { _id: session._id, revokedAt: null },
        { $set: { activeOrganizationId: organization, lastSeenAt: new Date() } },
      );
      session.activeOrganizationId = organization;
      return session;
    },
  };
}
