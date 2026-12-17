import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAcceptanceDecision } from '../../src/domain/acceptance.js';

test('accept needs no reason', () => {
  assert.deepEqual(validateAcceptanceDecision({ decision: 'accept' }), {
    state: 'accepted',
    note: null,
  });
});

test('decline needs a reason, and the reason is trimmed', () => {
  assert.throws(() => validateAcceptanceDecision({ decision: 'decline' }), /reason/);
  assert.throws(
    () => validateAcceptanceDecision({ decision: 'decline', reason: '   ' }),
    /reason/,
  );
  assert.deepEqual(
    validateAcceptanceDecision({ decision: 'decline', reason: '  No slot  ' }),
    { state: 'declined', note: 'No slot' },
  );
});

test('a reason is bounded and a non-string is not a reason', () => {
  assert.throws(
    () => validateAcceptanceDecision({ decision: 'decline', reason: 'x'.repeat(501) }),
    /at most 500/,
  );
  assert.throws(() => validateAcceptanceDecision({ decision: 'decline', reason: 42 }), /reason/);
});

test('only accept and decline are decisions', () => {
  assert.throws(() => validateAcceptanceDecision({ decision: 'cancel' }), /accept or decline/);
  assert.throws(() => validateAcceptanceDecision({}), /accept or decline/);
});
