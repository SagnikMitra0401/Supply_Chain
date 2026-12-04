import test from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets } from '../../scripts/scan-secrets.js';

test('flags a private key block', () => {
  const findings = findSecrets('-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n');
  assert.deepEqual(
    findings.map((finding) => finding.rule),
    ['private-key'],
  );
});

test('flags an AWS access key id and a GitHub token', () => {
  assert.deepEqual(
    findSecrets('AWS_KEY=AKIAIOSFODNN7EXAMPLE').map((finding) => finding.rule),
    ['aws-access-key-id'],
  );
  assert.deepEqual(
    findSecrets('token: ghp_0123456789abcdefghijklmnopqrstuvwxyz').map((finding) => finding.rule),
    ['github-token'],
  );
});

test('flags only real-looking Mongo URIs, not documentation placeholders', () => {
  const placeholder = 'mongodb+srv://<db_user>:<db_password>@cluster.example/app';
  assert.deepEqual(findSecrets(placeholder), []);

  const real = 'mongodb+srv://appuser:hunter2hunter2@cluster0.example/app';
  assert.deepEqual(
    findSecrets(real).map((finding) => finding.rule),
    ['mongo-uri-with-password'],
  );
});

test('ignores ordinary prose and code', () => {
  assert.deepEqual(findSecrets('const password = req.body.password;'), []);
  assert.deepEqual(findSecrets('MONGODB_URI is required.'), []);
});
