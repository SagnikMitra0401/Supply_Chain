import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Regression for the page-overflow defect: at 1280x720 the map bottom was at
// 942 while the viewport is 720 tall, because `.app` only had `min-height: 100vh`
// and the workspace row was sized by the shipment table instead of the space
// left over. jsdom performs no layout, so this asserts the *rules* that make the
// shell viewport-bounded rather than faking a box model; the pixel proof is the
// browser check in e2e/tests/batch2.spec.js ("map is the largest element at
// 1280x720 and needs no page scroll").
const STYLES = readFileSync(
  fileURLToPath(new URL('../../src/styles.css', import.meta.url)),
  'utf8',
);

// Comments contain braces and commas that would confuse the selector parser.
const CSS = STYLES.replace(/\/\*[\s\S]*?\*\//g, '');

function ruleFor(selector) {
  // First declaration block whose selector list contains `selector` exactly,
  // ignoring media queries. Handles grouped selectors like `.list,\n.detail {`.
  const pattern = /(?:^|\n)([^{}\n][^{}]*?)\{([^}]*)\}/g;
  let match;
  while ((match = pattern.exec(CSS)) !== null) {
    const selectors = match[1]
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (selectors.includes(selector)) return match[2];
  }
  return null;
}

describe('app shell fits the viewport', () => {
  it('gives the shell a definite viewport height, not just a minimum', () => {
    const app = ruleFor('.app');
    expect(app, '.app rule missing').not.toBeNull();
    expect(app).toMatch(/height:\s*100dvh/);
    // min-height: 100vh alone leaves the row free to grow with its content.
    expect(app).not.toMatch(/(?<!min-)height:\s*100vh/);
  });

  it('constrains the workspace row so it cannot grow the page', () => {
    const workspace = ruleFor('.workspace');
    expect(workspace).toMatch(/flex:\s*\d+\s+1\s+0/);
    expect(workspace).toMatch(/min-height:\s*0/);
    expect(workspace).toMatch(/grid-template-rows:\s*minmax\(0,\s*1fr\)/);
  });

  it('keeps the charts from displacing the map', () => {
    const analytics = ruleFor('.analytics');
    expect(analytics).toMatch(/flex:\s*1\s+1\s+0/);
    expect(analytics).toMatch(/min-height:\s*0/);
    expect(analytics).toMatch(/overflow:\s*auto/);
  });

  it('does not reintroduce a calc(100vh - Npx) height', () => {
    expect(STYLES).not.toMatch(/calc\(\s*100vh\s*-/);
  });

  it('contains absolutely positioned helpers so they cannot extend the page', () => {
    // `.visually-hidden` is position: absolute; without a positioned ancestor it
    // resolves against the viewport and its overflow inflates scrollHeight.
    for (const selector of ['.list', '.detail', '.analytics']) {
      expect(ruleFor(selector), `${selector} must be positioned`).toMatch(/position:\s*relative/);
    }
  });
});
