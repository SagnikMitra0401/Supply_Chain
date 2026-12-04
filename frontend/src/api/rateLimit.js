// Rate limiting is a normal, recoverable response: the API answers 429 with a
// Retry-After header. Callers keep their data, show a retry message and never
// throw, so a burst degrades the surface instead of crashing it.
export const RATE_LIMIT_MESSAGE =
  'The API is rate limiting this session. Wait a moment, then try again.';

export function isRateLimited(result) {
  return result?.status === 429;
}

export function retryAfterSeconds(result) {
  const raw = result?.retryAfter;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
}

export function rateLimitMessage(result) {
  const seconds = retryAfterSeconds(result);
  if (!seconds) return RATE_LIMIT_MESSAGE;
  return `The API is rate limiting this session. Try again in ${seconds} second${
    seconds === 1 ? '' : 's'
  }.`;
}
