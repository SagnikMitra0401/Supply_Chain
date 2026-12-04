const PRUNE_THRESHOLD = 5000;

export function createRateLimiter({ windowMs, max }) {
  const buckets = new Map();

  return {
    hit(key) {
      const now = Date.now();
      if (buckets.size >= PRUNE_THRESHOLD) {
        for (const [bucketKey, bucket] of buckets) {
          if (bucket.resetAt <= now) buckets.delete(bucketKey);
        }
      }

      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
      }

      bucket.count += 1;
      return {
        allowed: bucket.count <= max,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    },
  };
}
