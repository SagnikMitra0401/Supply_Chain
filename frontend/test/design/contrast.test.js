import { describe, expect, it } from 'vitest';
import { contrastRatio, readStyles, rootTokens } from './parseCss.js';

// Gap 32 (DESIGN_SYSTEM §3): the palette is checked against the documented
// WCAG floors so a token edit cannot silently fall below them. Floors:
// body/status text >= 4.5:1, primary text >= 7:1, control boundaries and
// meaningful graphics >= 3:1. The background is --surface-2 unless noted.

const TOKENS = rootTokens(readStyles());
const SURFACE = TOKENS['surface-2'];

function expectFloor(token, floor, background = SURFACE) {
  const ratio = contrastRatio(TOKENS[token], background);
  expect(ratio, `${token} on background ${background} should be measurable`).not.toBeNull();
  expect(
    ratio,
    `${token} (${TOKENS[token]}) measures ${ratio.toFixed(2)}:1; expected >= ${floor}:1`,
  ).toBeGreaterThanOrEqual(floor);
}

describe('status palette contrast on --surface-2', () => {
  for (const token of [
    'status-created',
    'status-in-transit',
    'status-delayed',
    'status-exception',
    'status-delivered',
    'status-cancelled',
  ]) {
    it(`${token} is at least 4.5:1`, () => expectFloor(token, 4.5));
  }
});

describe('text and boundary contrast', () => {
  it('text-primary is at least 7:1', () => expectFloor('text-primary', 7));
  it('text-secondary is at least 4.5:1', () => expectFloor('text-secondary', 4.5));
  it('border-strong is at least 3:1', () => expectFloor('border-strong', 3));
  it('border-focus is at least 3:1', () => expectFloor('border-focus', 3));
  it('text-on-selected is at least 4.5:1 on --surface-selected', () =>
    expectFloor('text-on-selected', 4.5, TOKENS['surface-selected']));
});
