import { describe, expect, it } from 'vitest';
import {
  RATE_LIMIT_MESSAGE,
  isRateLimited,
  rateLimitMessage,
  retryAfterSeconds,
} from '../../src/api/rateLimit.js';

describe('rate limit handling', () => {
  it('recognises only 429 as a rate limit', () => {
    expect(isRateLimited({ status: 429 })).toBe(true);
    expect(isRateLimited({ status: 500 })).toBe(false);
    expect(isRateLimited({ status: 403 })).toBe(false);
    expect(isRateLimited(null)).toBe(false);
  });

  it('parses the Retry-After header', () => {
    expect(retryAfterSeconds({ retryAfter: '30' })).toBe(30);
    expect(retryAfterSeconds({ retryAfter: '1.2' })).toBe(2);
    expect(retryAfterSeconds({ retryAfter: '0' })).toBe(null);
    expect(retryAfterSeconds({ retryAfter: 'later' })).toBe(null);
    expect(retryAfterSeconds({ retryAfter: null })).toBe(null);
  });

  it('tells the operator when to retry without crashing', () => {
    expect(rateLimitMessage({ retryAfter: '30' })).toBe(
      'The API is rate limiting this session. Try again in 30 seconds.',
    );
    expect(rateLimitMessage({ retryAfter: '1' })).toMatch(/1 second\.$/);
    expect(rateLimitMessage({})).toBe(RATE_LIMIT_MESSAGE);
    expect(RATE_LIMIT_MESSAGE).toMatch(/wait a moment, then try again/i);
  });
});
