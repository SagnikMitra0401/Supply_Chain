import { describe, expect, it } from 'vitest';
import {
  NO_CAPACITY_LABEL,
  capacityState,
  memberLabel,
  parseCapacityInput,
  sortStorageAreas,
  storageAreaFormError,
} from '../../src/storageAreas/storageAreas.js';

describe('capacity state', () => {
  it('reports an uncapped storage area as uncapped, never as full', () => {
    const state = capacityState({ id: 'z1', capacityUnits: null });

    expect(state.uncapped).toBe(true);
    expect(state.label).toBe(NO_CAPACITY_LABEL);
    expect(state.tone).toBe('neutral');
  });

  it('shows occupancy against a capped storage area', () => {
    expect(capacityState({ capacityUnits: 100, occupancy: 40 })).toMatchObject({
      uncapped: false,
      label: '40 / 100',
      tone: 'neutral',
    });
    expect(capacityState({ capacityUnits: 100, occupancy: 85 }).tone).toBe('warn');
    expect(capacityState({ capacityUnits: 100, occupancy: 100 }).tone).toBe('full');
  });
});

describe('capacity input parsing', () => {
  it('treats blank as uncapped', () => {
    expect(parseCapacityInput('')).toEqual({ ok: true, capacityUnits: null });
    expect(parseCapacityInput('   ')).toEqual({ ok: true, capacityUnits: null });
  });

  it('accepts a positive whole number', () => {
    expect(parseCapacityInput('250')).toEqual({ ok: true, capacityUnits: 250 });
  });

  it('rejects zero, negatives and decimals', () => {
    expect(parseCapacityInput('0').ok).toBe(false);
    expect(parseCapacityInput('-5').ok).toBe(false);
    expect(parseCapacityInput('1.5').ok).toBe(false);
    expect(parseCapacityInput('lots').ok).toBe(false);
  });
});

describe('storage area form validation', () => {
  it('requires a name', () => {
    expect(storageAreaFormError({ name: '', capacity: '' })).toMatch(/name/i);
  });

  it('accepts a named storage area with no capacity', () => {
    expect(storageAreaFormError({ name: 'Yard', capacity: '' })).toBe(null);
  });

  it('surfaces a bad capacity', () => {
    expect(storageAreaFormError({ name: 'Yard', capacity: '0' })).toMatch(/greater than zero/i);
  });
});

describe('storage area presentation helpers', () => {
  it('describes the member hubs', () => {
    expect(memberLabel({ hubs: [] })).toBe('No hubs');
    expect(memberLabel({ hubs: [{ id: 'a', name: 'Kolkata' }] })).toBe('Kolkata');
    expect(
      memberLabel({
        hubs: [
          { id: 'a', name: 'Kolkata' },
          { id: 'b', name: 'Delhi' },
        ],
      }),
    ).toBe('2 hubs');
  });

  it('sorts zones by name regardless of case', () => {
    const sorted = sortStorageAreas([{ name: 'zebra' }, { name: 'Alpha' }, { name: 'beta' }]);

    expect(sorted.map((area) => area.name)).toEqual(['Alpha', 'beta', 'zebra']);
  });
});
