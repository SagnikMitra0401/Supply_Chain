import { COOKIE_CSRF, parseCookies } from './cookies.js';
import { HttpError } from './httpError.js';
import { tokensMatch } from './tokens.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function requireAllowedOrigin(config) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && origin !== config.clientOrigin) {
      return next(new HttpError(403, 'ORIGIN_NOT_ALLOWED', 'The request origin is not allowed.'));
    }
    return next();
  };
}

export function requireCsrf(config) {
  return (req, res, next) => {
    if (!MUTATING_METHODS.has(req.method)) return next();

    const cookies = parseCookies(req.get('cookie'));
    const cookieToken = cookies[COOKIE_CSRF];
    const headerToken = req.get('x-csrf-token');

    if (!cookieToken || !headerToken || !tokensMatch(cookieToken, headerToken)) {
      return next(new HttpError(403, 'CSRF_REJECTED', 'The request could not be verified.'));
    }

    const origin = req.get('origin');
    if (origin && origin !== config.clientOrigin) {
      return next(new HttpError(403, 'ORIGIN_NOT_ALLOWED', 'The request origin is not allowed.'));
    }

    return next();
  };
}
