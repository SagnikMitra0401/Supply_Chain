// Headers for a JSON-only API behind a separately hosted SPA. None of these
// depend on rendering the frontend from this origin, so the policy can stay
// maximally restrictive.
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const HSTS = 'max-age=31536000; includeSubDomains';

export function securityHeaders(config = {}) {
  const production = config.nodeEnv === 'production';

  return function applySecurityHeaders(req, res, next) {
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-Frame-Options', 'DENY');

    if (production) res.setHeader('Strict-Transport-Security', HSTS);

    next();
  };
}
