import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  checkPasswordPolicy,
  hashPassword,
  verifyAgainstDummy,
  verifyPassword,
} from '../../src/auth/password.js';

const VALID_PASSWORD = 'correct horse battery staple';

test('hashes a password with a salted Argon2id hash that verifies only once', async () => {
  const hash = await hashPassword(VALID_PASSWORD);

  assert.match(hash, /^\$argon2id\$/);
  assert.ok(!hash.includes(VALID_PASSWORD));
  assert.equal(await verifyPassword(VALID_PASSWORD, hash), true);
  assert.equal(await verifyPassword('correct horse battery stapl', hash), false);
});

test('produces different hashes for the same password', async () => {
  const first = await hashPassword(VALID_PASSWORD);
  const second = await hashPassword(VALID_PASSWORD);

  assert.notEqual(first, second);
});

test('treats malformed hashes as a failed verification instead of throwing', async () => {
  assert.equal(await verifyPassword(VALID_PASSWORD, 'not-a-hash'), false);
  assert.equal(await verifyPassword(VALID_PASSWORD, ''), false);
  assert.equal(await verifyPassword('', 'not-a-hash'), false);
});

test('enforces the documented password length policy', () => {
  assert.equal(checkPasswordPolicy(VALID_PASSWORD).ok, true);
  assert.equal(checkPasswordPolicy('a'.repeat(PASSWORD_MIN_LENGTH)).ok, true);
  assert.equal(checkPasswordPolicy('a'.repeat(PASSWORD_MAX_LENGTH)).ok, true);
  assert.equal(checkPasswordPolicy('a'.repeat(PASSWORD_MIN_LENGTH - 1)).ok, false);
  assert.equal(checkPasswordPolicy('a'.repeat(PASSWORD_MAX_LENGTH + 1)).ok, false);
  assert.equal(checkPasswordPolicy('            ').ok, false);
  assert.equal(checkPasswordPolicy(undefined).ok, false);
  assert.equal(checkPasswordPolicy(123456789012).ok, false);
});

test('dummy verification returns false without revealing account state', async () => {
  assert.equal(await verifyAgainstDummy('any-candidate-password'), false);
});
