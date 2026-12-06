import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXCEPTION_STATES,
  openExceptionRecord,
  parseAcknowledgeInput,
  parseResolveInput,
} from '../../src/domain/exceptions.js';

test('declares the three exception states in lifecycle order', () => {
  assert.deepEqual([...EXCEPTION_STATES], ['open', 'acknowledged', 'resolved']);
});

test('opens an exception record with only the opening evidence set', () => {
  const at = new Date('2026-12-06T10:00:00.000Z');
  const actorId = '507f1f77bcf86cd799439011';
  const record = openExceptionRecord({ actorId, at });

  assert.deepEqual(record, {
    state: 'open',
    openedAt: at,
    openedBy: actorId,
    acknowledgedAt: null,
    acknowledgedBy: null,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
  });
});

test('opens a system-raised exception without an actor', () => {
  const record = openExceptionRecord({ at: new Date() });

  assert.equal(record.openedBy, null);
  assert.equal(record.state, 'open');
});

test('acknowledge accepts an optional note and trims it', () => {
  assert.equal(parseAcknowledgeInput({}).note, null);
  assert.equal(parseAcknowledgeInput({ note: '' }).note, null);
  assert.equal(parseAcknowledgeInput({ note: '  seen at hub  ' }).note, 'seen at hub');
  assert.equal(parseAcknowledgeInput({ note: 'a'.repeat(500) }).note.length, 500);
});

test('acknowledge rejects a non-object payload and an oversized note', () => {
  assert.throws(() => parseAcknowledgeInput([]), /payload must be an object/);
  assert.throws(() => parseAcknowledgeInput({ note: 7 }), /note must be a string/);
  assert.throws(() => parseAcknowledgeInput({ note: 'a'.repeat(501) }), /at most 500/);
});

test('resolve requires a non-empty note within 500 characters', () => {
  assert.equal(
    parseResolveInput({ note: '  resealed and rerouted  ' }).note,
    'resealed and rerouted',
  );
  assert.equal(parseResolveInput({ note: 'a'.repeat(500) }).note.length, 500);
  assert.throws(() => parseResolveInput({}), /note is required/);
  assert.throws(() => parseResolveInput({ note: '   ' }), /note is required/);
  assert.throws(() => parseResolveInput({ note: 'a'.repeat(501) }), /at most 500/);
  assert.throws(() => parseResolveInput({ note: 7 }), /note must be a string/);
});

test('resolve rejects a payload that is not an object', () => {
  assert.throws(() => parseResolveInput('note'), /payload must be an object/);
  assert.throws(() => parseResolveInput(null), /payload must be an object/);
});
