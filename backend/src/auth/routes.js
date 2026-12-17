import { Router } from 'express';
import { clearAuthCookies, setCsrfCookie, setSessionCookies } from './cookies.js';
import { requireAllowedOrigin, requireCsrf } from './csrf.js';
import { HttpError, invalidCredentials } from './httpError.js';
import { createSessionMiddleware } from './middleware.js';
import { createRateLimiter } from './rateLimit.js';
import { createAuthStore } from './store.js';
import { createAuditStore } from '../store/audit.js';
import { disconnectSessionFor } from '../realtime/registry.js';
import { verifyAgainstDummy, verifyPassword } from './password.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

export function createAuthRouter({ config, db, rateLimit }) {
  const store = createAuthStore(db);
  const audit = createAuditStore(db);
  const router = Router();
  const loginLimiter = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_ATTEMPTS });
  const { loadSession, requireAuth } = createSessionMiddleware({ store, config });

  router.use(loadSession, rateLimit);

  router.post('/login', requireAllowedOrigin(config), async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || password.length === 0) {
      throw new HttpError(400, 'INVALID_REQUEST', 'Email and password are required.');
    }

    // Sign-in lockout counts FAILURES only, so a legitimate operator is never
    // locked out by successful sign-ins (FR-ID-01). `peek` checks the window
    // without consuming it; only a failed password records a strike.
    const attempt = loginLimiter.peek(email);
    if (!attempt.allowed) {
      res.setHeader('retry-after', String(attempt.retryAfterSeconds));
      throw new HttpError(429, 'RATE_LIMITED', 'Too many sign-in attempts. Try again later.', {
        retryAfterSeconds: attempt.retryAfterSeconds,
      });
    }

    const user = await store.findUserByEmail(email);
    if (!user || user.status !== 'active') {
      // Unknown email still costs a dummy verification so timing does not reveal
      // account existence, and it counts toward the lockout like a real failure.
      loginLimiter.hit(email);
      await verifyAgainstDummy(password);
      throw invalidCredentials();
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      loginLimiter.hit(email);
      throw invalidCredentials();
    }

    loginLimiter.reset(email);

    const memberships = await store.listMembershipsForUser(user._id);
    const activeOrganizationId = memberships[0]?.organization._id ?? null;
    const { token, session } = await store.createSession({
      userId: user._id,
      activeOrganizationId,
    });

    setSessionCookies(res, config, token, session.csrfToken);
    res.json(await buildPayload({ store, session, user, config }));
  });

  router.get('/session', requireAuth, async (req, res) => {
    setCsrfCookie(res, config, req.auth.session.csrfToken);
    res.json(await buildPayload({ store, session: req.auth.session, user: req.auth.user, config }));
  });

  router.post(
    '/session/active-organization',
    requireAuth,
    requireCsrf(config),
    async (req, res) => {
      const organizationId =
        typeof req.body?.organizationId === 'string' ? req.body.organizationId.trim() : '';

      if (!organizationId) {
        throw new HttpError(400, 'INVALID_REQUEST', 'organizationId is required.');
      }

      const membership = await store.findMembership(req.auth.user._id, organizationId);
      if (!membership) {
        throw new HttpError(
          403,
          'ORGANIZATION_FORBIDDEN',
          'You do not have access to that organization.',
        );
      }

      const previousOrganizationId = req.auth.session.activeOrganizationId
        ? String(req.auth.session.activeOrganizationId)
        : null;
      await store.setActiveOrganization(req.auth.session, membership.organizationId);
      // Rooms are authorized against the active organization. Close the socket
      // so a stale subscription cannot keep receiving the old organization's
      // events; the client reconnects and subscribes again after the switch.
      disconnectSessionFor(req.auth.session._id);

      // ADR 0009 calls this switch auditable. The entry is scoped to the newly
      // active organization and names the organization as the resource, so no
      // shipment id is fabricated.
      await audit.append({
        organizationId: membership.organizationId,
        actorId: req.auth.user._id,
        action: 'organization.active_changed',
        resourceType: 'organization',
        resourceId: membership.organizationId,
        correlationId: req.requestId,
        metadata: { previousOrganizationId },
      });

      res.json(
        await buildPayload({ store, session: req.auth.session, user: req.auth.user, config }),
      );
    },
  );

  router.post('/logout', requireAuth, requireCsrf(config), async (req, res) => {
    const sessionId = req.auth.session?._id;
    await store.revokeSession(req.auth.session);
    disconnectSessionFor(sessionId);
    clearAuthCookies(res, config);
    res.status(204).end();
  });

  return router;
}

async function buildPayload({ store, session, user, config }) {
  const memberships = await store.listMembershipsForUser(user._id);

  return {
    user: {
      id: String(user._id),
      email: user.email,
      displayName: user.displayName ?? null,
    },
    activeOrganizationId: session.activeOrganizationId
      ? String(session.activeOrganizationId)
      : null,
    organizations: memberships.map(({ membership, organization }) => ({
      id: String(organization._id),
      name: organization.name,
      role: membership.role,
      // ADR 0023: the client renders the portal when the active role is
      // `customer`. The scope itself is enforced on the server.
      customerAccountId: membership.customerAccountId
        ? String(membership.customerAccountId)
        : null,
    })),
    // Server-derived data-mode rights. The client never sends this; it only
    // reads it to hide simulation controls the server would refuse.
    allowedModes: config?.allowSimulation === false ? ['live'] : ['live', 'simulation'],
    csrfToken: session.csrfToken,
  };
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}
