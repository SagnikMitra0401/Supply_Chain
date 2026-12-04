import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEnv } from '../src/config/env.js';

const valid = {
  PORT: '4000',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/supply_chain?replicaSet=rs0',
  CLIENT_ORIGIN: 'http://localhost:5173',
  LOG_LEVEL: 'info',
};

test('accepts a valid configuration', () => {
  const result = loadEnv(valid);

  assert.equal(result.ok, true);
  assert.equal(result.config.port, 4000);
  assert.equal(result.config.logLevel, 'info');
  assert.equal(result.config.clientOrigin, 'http://localhost:5173');
});

test('defaults PORT and LOG_LEVEL when they are absent', () => {
  const result = loadEnv({ ...valid, PORT: undefined, LOG_LEVEL: undefined });

  assert.equal(result.ok, true);
  assert.equal(result.config.port, 4000);
  assert.equal(result.config.logLevel, 'info');
});

test('treats a blank PORT as absent instead of failing', () => {
  const result = loadEnv({ ...valid, PORT: '' });

  assert.equal(result.ok, true);
  assert.equal(result.config.port, 4000);
});

test('rejects a URI that still contains a placeholder without echoing it', () => {
  const result = loadEnv({
    ...valid,
    MONGODB_URI: 'mongodb+srv://user:<db_password>@cluster0.example.mongodb.net/supply_chain',
  });

  const text = JSON.stringify(result);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(' '), /placeholder/);
  assert.ok(!text.includes('db_password'));
  assert.ok(!text.includes('cluster0.example'));
});

test('reports every missing required name at once', () => {
  const result = loadEnv({});

  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 2);
  assert.match(result.errors.join(' '), /MONGODB_URI is required/);
  assert.match(result.errors.join(' '), /CLIENT_ORIGIN is required/);
});

test('rejects an invalid port, a non-Mongo URI, a foreign log level and a URL path', () => {
  const result = loadEnv({
    ...valid,
    PORT: 'eighty',
    MONGODB_URI: 'postgres://example/db',
    CLIENT_ORIGIN: 'http://localhost:5173/app',
    LOG_LEVEL: 'verbose',
  });

  assert.equal(result.ok, false);
  assert.equal(result.errors.length, 4);
  assert.match(result.errors.join(' '), /PORT must be an integer/);
  assert.match(result.errors.join(' '), /MONGODB_URI must start with/);
  assert.match(result.errors.join(' '), /CLIENT_ORIGIN must be a bare origin/);
  assert.match(result.errors.join(' '), /LOG_LEVEL must be one of/);
});

test('never echoes configured values in its errors', () => {
  const result = loadEnv({
    ...valid,
    MONGODB_URI: 'mongodb://user:super-secret@cluster.example/db',
    CLIENT_ORIGIN: 'not-a-url',
  });

  const text = JSON.stringify(result);
  assert.equal(result.ok, false);
  assert.ok(!text.includes('super-secret'));
  assert.ok(!text.includes('cluster.example'));
  assert.ok(!text.includes('not-a-url'));
});
