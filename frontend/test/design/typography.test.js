import { describe, expect, it } from 'vitest';
import { readStyles, rootTokens, ruleBlocks, stripComments } from './parseCss.js';

// Gap 36 (DESIGN_SYSTEM §4): the micro token is 10px, the display token is
// 20px, no literal `font-size` exists outside `:root`, and `--font-micro` is
// only ever applied with uppercase text so it stays a non-operative label.
describe('typography floor', () => {
  const css = readStyles();
  const tokens = rootTokens(css);
  const blocks = ruleBlocks(css);

  it('keeps the documented micro and display sizes', () => {
    expect(tokens['font-micro']).toBe('10px');
    expect(tokens['font-display']).toBe('20px');
  });

  it('declares no literal font-size outside :root', () => {
    const literals = [];
    for (const block of blocks) {
      if (block.selectors.includes(':root')) continue;
      for (const match of block.body.matchAll(/font-size\s*:\s*([^;]+);/g)) {
        const value = match[1].trim();
        if (!value.startsWith('var(--font-'))
          literals.push(`${block.selectors.join(',')}: ${value}`);
      }
    }
    expect(literals, literals.join('\n')).toEqual([]);
  });

  it('applies --font-micro only with uppercase text, never with tertiary text', () => {
    const offenders = [];
    for (const block of blocks) {
      if (!/font-size\s*:\s*var\(--font-micro\)/.test(block.body)) continue;
      if (!/text-transform\s*:\s*uppercase/.test(block.body)) {
        offenders.push(`${block.selectors.join(',')} (no uppercase)`);
      }
      if (/color\s*:\s*var\(--text-tertiary\)/.test(block.body)) {
        offenders.push(`${block.selectors.join(',')} (tertiary text)`);
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});

describe('token hygiene', () => {
  const css = readStyles();

  it('has no raw colour literal after the :root block', () => {
    const source = stripComments(css);
    const rootEnd = source.indexOf('}', source.indexOf(':root'));
    const tail = source.slice(rootEnd);
    const literals = tail.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? [];
    expect(literals, literals.join('\n')).toEqual([]);
  });
});

describe('spacing scale', () => {
  it('never uses 10px for padding, margin or gap', () => {
    const offenders = [];
    for (const block of ruleBlocks(readStyles())) {
      for (const match of block.body.matchAll(/(padding|margin|gap)(?:-[a-z]+)?\s*:\s*([^;]+);/g)) {
        if (/(^|[\s(])10px(?=[\s)]|$)/.test(`${match[2].trim()} `)) {
          offenders.push(`${block.selectors.join(',')}: ${match[0].trim()}`);
        }
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });
});
