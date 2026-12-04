import { Router } from 'express';
import { clearAuthCookies, setCsrfCookie, setSessionCookies } from './cookies.js';
import { requireAllowedOrigin, requireCsrf } from './csrf.js';
import { HttpError, invalidCredentials } from './httpError.js';
import { createSessionMiddleware } from './middleware.js';
import { createRateLimiter } from './rateLimit.js';
import { createAuthStore } from './store.js';
import { verifyAgainstDummy, verifyPassword } from './password.js';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

export function createAuthRouter({ config, db }) {
  const store = createAuthStore(db);
  const router = Router();
  const loginLimiter = createRateLimiter({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX_ATTEMPTS });
  const { loadSession, requireAuth } = createSessionMiddleware({ store, config });

  router.use(loadSession);

  router.post('/login', requireAllowedOrigin(config), async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || password.length === 0) {
      throw new HttpError(400, 'INVALID_REQUEST', 'Email and password are required.');
    }

    const attempt = loginLimiter.hit(email);
    if (!attempt.allowed) {
      res.setHeader('retry-after', String(attempt.retryAfterSeconds));
      throw new HttpError(429, 'RATE_LIMITED', 'Too many sign-in attempts. Try again later.');
    }

    const user = await store.findUserByEmail(email);
    if (!user || user.status !== 'active') {
      await verifyAgainstDummy(password);
      throw invalidCredentials();
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) throw invalidCredentials();

    const memberships = await store.listMembershipsForUser(user._id);
    const activeOrganizationId = memberships[0]?.organization._id ?? null;
    const { token, session } = await store.createSession({
      userId: user._id,
      activeOrganizationId,
    });

    setSessionCookies(res, config, token, session.csrfToken);
    res.json(await buildPayload(store, session, user));
  });

  router.get('/session', requireAuth, async (req, res) => {
    setCsrfCookie(res, config, req.auth.session.csrfToken);
    res.json(await buildPayload(store, req.auth.session, req.auth.user));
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

      await store.setActiveOrganization(req.auth.session, membership.organizationId);
      res.json(await buildPayload(store, req.auth.session, req.auth.user));
    },
  );

  router.post('/logout', requireAuth, requireCsrf(config), async (req, res) => {
    await store.revokeSession(req.auth.session);
    clearAuthCookies(res, config);
    res.status(204).end();
  });

  return router;
}

async function buildPayload(store, session, user) {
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
    })),
    csrfToken: session.csrfToken,
  };
}

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}
