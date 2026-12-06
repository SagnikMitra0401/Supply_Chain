import { describe, expect, it } from 'vitest';
import { exceptionAgeLabel, exceptionStateLabel, exceptionTone } from '../../src/map/exceptions.js';

describe('exception state labels', () => {
  it('labels the three contract states', () => {
    expect(exceptionStateLabel('open')).toBe('Open');
    expect(exceptionStateLabel('acknowledged')).toBe('Acknowledged');
    expect(exceptionStateLabel('resolved')).toBe('Resolved');
  });

  it('falls back without inventing a state', () => {
    expect(exceptionStateLabel('escalated')).toBe('Unknown');
    expect(exceptionStateLabel(null)).toBe('Unknown');
  });
});

describe('exception tones', () => {
  it('maps each state onto an existing status tone', () => {
    expect(exceptionTone('open')).toBe('exception');
    expect(exceptionTone('acknowledged')).toBe('delayed');
    expect(exceptionTone('resolved')).toBe('delivered');
  });

  it('defaults to the exception tone for an unknown state', () => {
    expect(exceptionTone('escalated')).toBe('exception');
  });
});

describe('exception age', () => {
  const now = new Date('2026-12-04T12:00:00.000Z').getTime();
  const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();

  it('describes how long the exception has been open', () => {
    expect(exceptionAgeLabel(ago(0), null, now)).toBe('open under a minute');
    expect(exceptionAgeLabel(ago(4), null, now)).toBe('open 4 min');
    expect(exceptionAgeLabel(ago(180), null, now)).toBe('open 3 h');
    expect(exceptionAgeLabel(ago(60 * 24 * 2), null, now)).toBe('open 2 d');
  });

  it('reads as a finished span once resolved, never as still open', () => {
    expect(exceptionAgeLabel(ago(180), ago(120), now)).toBe('was open 1 h');
    expect(exceptionAgeLabel(ago(30), ago(25), now)).toBe('was open 5 min');
    expect(exceptionAgeLabel(ago(5), ago(5), now)).toBe('was open under a minute');
  });

  it('never produces a negative age for clock skew', () => {
    expect(exceptionAgeLabel(new Date(now + 60_000).toISOString(), null, now)).toBe(
      'open under a minute',
    );
  });

  it('says so when the opened time is missing or unreadable', () => {
    expect(exceptionAgeLabel(null, null, now)).toBe('age not recorded');
    expect(exceptionAgeLabel('not-a-date', null, now)).toBe('age not recorded');
  });
});
