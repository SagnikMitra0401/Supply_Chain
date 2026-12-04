import { createRateLimiter } from '../../auth/rateLimit.js';
import { HttpError } from '../../auth/httpError.js';

// General authenticated rate limit. Keyed per authenticated session: it must
// run after `loadSession`, and it deliberately ignores IP so an organization
// behind one NAT is not penalised collectively. Anonymous requests are skipped
// here because the login limiter already bounds unauthenticated traffic.
//
// Defaults (config.rateLimit): 600 requests per 60 seconds per session. Both are
// configurable via RATE_LIMIT_MAX and RATE_LIMIT_WINDOW_SECONDS. When an app is
// constructed without a rateLimit object (tests, embedding), the documented
// defaults apply rather than disabling the limiter.
const DEFAULT_WINDOW_MS = 60000;
const DEFAULT_MAX = 600;

export function requireRateLimit(rateLimit = {}) {
  const limiter = createRateLimiter({
    windowMs: rateLimit.windowMs ?? DEFAULT_WINDOW_MS,
    max: rateLimit.max ?? DEFAULT_MAX,
  });

  const middleware = (req, res, next) => {
    const sessionId = req.auth?.session?._id;
    if (!sessionId) return next();

    const attempt = limiter.hit(String(sessionId));
    if (!attempt.allowed) {
      res.setHeader('retry-after', String(attempt.retryAfterSeconds));
      return next(
        new HttpError(429, 'RATE_LIMITED', 'Too many requests. Try again later.', {
          retryAfterSeconds: attempt.retryAfterSeconds,
        }),
      );
    }

    return next();
  };

  middleware.limiter = limiter;
  return middleware;
}
