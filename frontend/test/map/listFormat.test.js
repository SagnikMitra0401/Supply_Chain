import { describe, expect, it } from 'vitest';
import {
  formatFreshnessCompact,
  formatUpdatedCompact,
  formatUpdatedFull,
  isSameDay,
} from '../../src/map/listFormat.js';

describe('formatUpdatedCompact', () => {
  const now = new Date(2026, 11, 4, 12, 0, 0);

  it('shows a time for a value observed today', () => {
    const today = new Date(2026, 11, 4, 9, 5, 0);
    expect(formatUpdatedCompact(today, now)).toMatch(/\d{1,2}:\d{2}/);
  });

  it('shows a day and month for an older value', () => {
    const older = new Date(2026, 10, 28, 9, 5, 0);
    expect(formatUpdatedCompact(older, now)).toMatch(/28/);
  });

  it('never renders an empty or NaN stamp', () => {
    expect(formatUpdatedCompact(null, now)).toBe('Not recorded');
    expect(formatUpdatedCompact('not-a-date', now)).toBe('Not recorded');
    expect(formatUpdatedCompact(undefined, now)).toBe('Not recorded');
  });

  it('accepts an ISO string and a string reference date', () => {
    expect(formatUpdatedCompact('2026-12-04T09:05:00.000Z', '2026-12-04T12:00:00.000Z')).toMatch(
      /\d/,
    );
  });

  it('is always shorter than the full stamp it replaces', () => {
    const value = new Date(2026, 11, 4, 9, 5, 0);
    expect(formatUpdatedCompact(value, now).length).toBeLessThan(formatUpdatedFull(value).length);
  });
});

describe('formatUpdatedFull', () => {
  it('keeps the full timestamp for the title and detail panel', () => {
    const full = formatUpdatedFull('2026-12-04T09:05:00.000Z');
    expect(full).toMatch(/2026/);
    expect(full).toMatch(/:/);
  });

  it('falls back to a word, not a blank', () => {
    expect(formatUpdatedFull(null)).toBe('Not recorded');
  });
});

describe('isSameDay', () => {
  it('compares calendar days, not instants', () => {
    expect(isSameDay(new Date(2026, 11, 4, 0, 1), new Date(2026, 11, 4, 23, 59))).toBe(true);
    expect(isSameDay(new Date(2026, 11, 4), new Date(2026, 11, 5))).toBe(false);
  });
});

describe('formatFreshnessCompact', () => {
  const now = new Date('2026-12-04T12:00:00.000Z').getTime();
  const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();

  it('uses one short token that fits the narrow freshness column', () => {
    expect(formatFreshnessCompact(ago(0), now)).toBe('now');
    expect(formatFreshnessCompact(ago(4), now)).toBe('4m');
    expect(formatFreshnessCompact(ago(59), now)).toBe('59m');
    expect(formatFreshnessCompact(ago(180), now)).toBe('3h');
    expect(formatFreshnessCompact(ago(60 * 24 * 2), now)).toBe('2d');
  });

  it('never returns a sentence that would elide', () => {
    for (const value of [null, undefined, 'not-a-date']) {
      const label = formatFreshnessCompact(value, now);
      expect(label.length).toBeLessThanOrEqual(3);
    }
  });

  it('does not produce a negative age for clock skew', () => {
    expect(formatFreshnessCompact(new Date(now + 60_000).toISOString(), now)).toBe('now');
  });
});
