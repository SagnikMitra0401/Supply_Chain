import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

const HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

let dummyHashPromise = null;

export function checkPasswordPolicy(password) {
  if (typeof password !== 'string') {
    return { ok: false, reason: 'Password must be a string.' };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { ok: false, reason: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { ok: false, reason: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.` };
  }
  if (password.trim().length === 0) {
    return { ok: false, reason: 'Password must not be blank.' };
  }
  return { ok: true };
}

export async function hashPassword(password) {
  const policy = checkPasswordPolicy(password);
  if (!policy.ok) throw new Error(policy.reason);
  return argon2.hash(password, HASH_OPTIONS);
}

export async function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || password.length === 0) return false;
  if (typeof passwordHash !== 'string' || passwordHash.length === 0) return false;
  try {
    return await argon2.verify(passwordHash, password);
  } catch {
    return false;
  }
}

export async function verifyAgainstDummy(password) {
  dummyHashPromise ??= hashPassword(randomBytes(32).toString('hex'));
  return verifyPassword(password, await dummyHashPromise);
}
