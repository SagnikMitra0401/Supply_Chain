import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReference, parseReference } from '../../src/domain/reference.js';

test('trims, collapses internal whitespace and uppercases for comparison', () => {
  assert.equal(normalizeReference('  ab   12\t'), 'AB 12');
  assert.equal(normalizeReference('AB-12'), 'AB-12');
});

test('keeps the typed reference and derives the normalized value', () => {
  const parsed = parseReference('  ab-12 ');

  assert.equal(parsed.reference, 'ab-12');
  assert.equal(parsed.referenceNormalized, 'AB-12');
});

test('treats case and spacing variants as the same reference', () => {
  assert.equal(normalizeReference('AB  12'), normalizeReference('ab 12'));
});

test('accepts a reference of exactly the maximum length', () => {
  assert.equal(parseReference('a'.repeat(64)).reference.length, 64);
});

test('rejects empty, non-string, oversized and control-character references', () => {
  assert.throws(() => parseReference(''), /reference is required/);
  assert.throws(() => parseReference('   '), /reference is required/);
  assert.throws(() => parseReference(undefined), /reference is required/);
  assert.throws(() => parseReference(42), /reference is required/);
  assert.throws(() => parseReference('a'.repeat(65)), /at most 64 characters/);
  assert.throws(() => parseReference('AB\u000012'), /unsupported characters/);
});
