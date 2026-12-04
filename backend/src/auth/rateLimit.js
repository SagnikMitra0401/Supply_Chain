const PRUNE_THRESHOLD = 5000;

// Two different policies share this counter:
// - the general API limiter counts every request (`hit`);
// - the sign-in limiter must count only failures, so it can `peek` without
//   consuming the budget and `reset` after a successful password check.
export function createRateLimiter({ windowMs, max }) {
  const buckets = new Map();

  function bucketFor(key, now) {
    const existing = buckets.get(key);
    if (existing && existing.resetAt > now) return existing;

    const fresh = { count: 0, resetAt: now + windowMs };
    buckets.set(key, fresh);
    return fresh;
  }

  function prune(now) {
    if (buckets.size < PRUNE_THRESHOLD) return;
    for (const [bucketKey, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(bucketKey);
    }
  }

  return {
    hit(key) {
      const now = Date.now();
      prune(now);

      const bucket = bucketFor(key, now);
      bucket.count += 1;

      return {
        allowed: bucket.count <= max,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    },

    // Read the current state without consuming the budget.
    peek(key) {
      const now = Date.now();
      const bucket = buckets.get(key);

      if (!bucket || bucket.resetAt <= now) {
        return { allowed: true, retryAfterSeconds: 0 };
      }

      return {
        allowed: bucket.count < max,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    },

    reset(key) {
      buckets.delete(key);
    },
  };
}
