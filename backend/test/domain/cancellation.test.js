import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANCELLATION_REASONS,
  OPERATOR_CANCELLATION,
  cancellationLabel,
  operatorCancellation,
  validateCancellation,
} from '../../src/domain/cancellation.js';

test('every cancellation reason has a stable code and a plain label', () => {
  assert.equal(CANCELLATION_REASONS.length, 5);
  const codes = CANCELLATION_REASONS.map((entry) => entry.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const entry of CANCELLATION_REASONS) {
    assert.match(entry.code, /^[a-z_]+$/);
    assert.ok(entry.label.length > 3);
    assert.equal(cancellationLabel(entry.code), entry.label);
  }
  assert.equal(cancellationLabel(OPERATOR_CANCELLATION), 'Cancelled by the store team');
  assert.equal(cancellationLabel(null), null);
  assert.equal(cancellationLabel('made_up'), 'Cancelled');
});

test('a customer cancel needs a code from the list and takes an optional note', () => {
  const missing = validateCancellation({});
  assert.equal(missing.ok, false);
  assert.match(missing.error, /choose why/i);

  const unknown = validateCancellation({ reasonCode: 'because' });
  assert.equal(unknown.ok, false);

  const plain = validateCancellation({ reasonCode: 'ordered_mistake', note: '   ' });
  assert.deepEqual(plain, {
    ok: true,
    input: { reasonCode: 'ordered_mistake', note: null },
  });

  const noted = validateCancellation({ reasonCode: 'other', note: '  Wrong site  ' });
  assert.deepEqual(noted, {
    ok: true,
    input: { reasonCode: 'other', note: 'Wrong site' },
  });

  const long = validateCancellation({ reasonCode: 'other', note: 'x'.repeat(501) });
  assert.equal(long.ok, false);
  assert.match(long.error, /500/);
});

test('an operator cancel has no picker and keeps an optional note', () => {
  assert.deepEqual(operatorCancellation(undefined), {
    ok: true,
    input: { reasonCode: 'operator', note: null },
  });
  assert.deepEqual(operatorCancellation(' Customer called '), {
    ok: true,
    input: { reasonCode: 'operator', note: 'Customer called' },
  });
  assert.equal(operatorCancellation('x'.repeat(501)).ok, false);
});
