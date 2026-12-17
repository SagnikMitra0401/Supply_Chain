import { COOKIE_SESSION, clearAuthCookies, parseCookies } from './cookies.js';
import { HttpError } from './httpError.js';
import { hasPermission } from './permissions.js';

export function createSessionMiddleware({ store, config }) {
  async function loadSession(req, res, next) {
    try {
      const cookies = parseCookies(req.get('cookie'));
      const token = cookies[COOKIE_SESSION];
      if (!token) {
        req.auth = null;
        return next();
      }

      const session = await store.findSession(token);
      if (!session) {
        clearAuthCookies(res, config);
        req.auth = null;
        return next();
      }

      const user = await store.findUserById(session.userId);
      if (!user || user.status !== 'active') {
        await store.revokeSession(session);
        clearAuthCookies(res, config);
        req.auth = null;
        return next();
      }

      await store.touchSession(session);
      const membership = session.activeOrganizationId
        ? await store.findMembership(user._id, session.activeOrganizationId)
        : null;

      req.auth = { session, user, membership };
      return next();
    } catch (error) {
      return next(error);
    }
  }

  function requireAuth(req, res, next) {
    if (!req.auth) return next(new HttpError(401, 'AUTH_REQUIRED', 'Sign in is required.'));
    return next();
  }

  function requirePermission(permission) {
    return (req, res, next) => {
      if (!req.auth) return next(new HttpError(401, 'AUTH_REQUIRED', 'Sign in is required.'));
      if (!req.auth.membership || !hasPermission(req.auth.membership.role, permission)) {
        return next(
          new HttpError(
            403,
            'PERMISSION_DENIED',
            'You do not have permission to perform this action.',
          ),
        );
      }
      return next();
    };
  }

  // A route that serves two audiences (the sourcing preview is read by both an
  // operator and a portal customer) names both permissions instead of widening
  // either role.
  function requireAnyPermission(permissions) {
    return (req, res, next) => {
      if (!req.auth) return next(new HttpError(401, 'AUTH_REQUIRED', 'Sign in is required.'));
      const granted = permissions.some((permission) =>
        req.auth.membership ? hasPermission(req.auth.membership.role, permission) : false,
      );
      if (!granted) {
        return next(
          new HttpError(
            403,
            'PERMISSION_DENIED',
            'You do not have permission to perform this action.',
          ),
        );
      }
      return next();
    };
  }

  return { loadSession, requireAuth, requirePermission, requireAnyPermission };
}
