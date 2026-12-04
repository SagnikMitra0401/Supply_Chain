import test from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../../src/auth/rateLimit.js';

test('hit consumes the budget and reports the retry window', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 2 });

  assert.equal(limiter.hit('a').allowed, true);
  assert.equal(limiter.hit('a').allowed, true);
  const blocked = limiter.hit('a');

  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0 && blocked.retryAfterSeconds <= 60);
});

test('peek reads without consuming, so repeated checks never lock an account', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 2 });

  for (let index = 0; index < 25; index += 1) {
    assert.equal(limiter.peek('a').allowed, true);
  }
  assert.equal(limiter.peek('a').retryAfterSeconds, 0);
});

test('peek reports the remaining budget and reset clears it', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 2 });

  limiter.hit('a');
  limiter.hit('a');
  assert.equal(limiter.peek('a').allowed, false);

  limiter.reset('a');
  assert.equal(limiter.peek('a').allowed, true);
});

test('keys are isolated from each other', () => {
  const limiter = createRateLimiter({ windowMs: 60000, max: 1 });

  assert.equal(limiter.hit('a').allowed, true);
  assert.equal(limiter.hit('b').allowed, true);
  assert.equal(limiter.hit('a').allowed, false);
  assert.equal(limiter.hit('b').allowed, false);
});
