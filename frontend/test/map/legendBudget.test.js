import { describe, expect, it } from 'vitest';
import {
  LEGEND_CHAR_PX_ESTIMATE,
  LEGEND_CONTEXT_ITEMS,
  LEGEND_GROUPS,
  LEGEND_LABEL_MAX_CHARS,
  LEGEND_TEXT_BUDGET_PX,
  NETWORK_LEGEND_ITEMS,
  estimatedLabelWidth,
  legendLabels,
} from '../../src/map/markers.js';

// Regression for the clipped legend: a two-column layout gave each column ~89px
// while "Unknown (not plotted)" needs 111px, so 44px of the freshness and mode
// groups scrolled out of view. jsdom cannot measure layout, so this asserts the
// documented character/width budget instead; the pixel check lives in the
// browser verification described in MAP_UX.md §6.9.
describe('legend label budget', () => {
  it('covers every label the legend renders', () => {
    const labels = legendLabels();

    expect(labels).toHaveLength(
      LEGEND_GROUPS.reduce((n, g) => n + g.items.length, 0) +
        LEGEND_CONTEXT_ITEMS.length +
        NETWORK_LEGEND_ITEMS.length,
    );
    expect(labels).toContain('Unknown (not plotted)');
    expect(labels).toContain('Aging (15 min – 2 h)');
    expect(labels).toContain('Simulated (dashed)');
  });

  it('keeps every label inside the single-column text budget', () => {
    for (const label of legendLabels()) {
      const width = estimatedLabelWidth(label);
      expect(width, `"${label}" is ${label.length} chars ≈ ${width}px`).toBeLessThanOrEqual(
        LEGEND_TEXT_BUDGET_PX,
      );
      expect(
        label.length,
        `"${label}" exceeds ${LEGEND_LABEL_MAX_CHARS} chars`,
      ).toBeLessThanOrEqual(LEGEND_LABEL_MAX_CHARS);
    }
  });

  it('would have failed for a two-column layout', () => {
    // The defect: two columns halved the available text width, and the longest
    // label no longer fit. This keeps the budget honest.
    const legendContentBox = 150;
    const columnGap = 8;
    const twocolumnTextWidth = (legendContentBox - 15 - columnGap) / 2;
    const longest = Math.max(...legendLabels().map(estimatedLabelWidth));

    expect(longest).toBeGreaterThan(twocolumnTextWidth);
  });

  it('documents the measurement basis', () => {
    // 111px measured / 21 chars ≈ 5.3px per char; the estimate is deliberately
    // slightly pessimistic so a wider substituted font still fits.
    expect(LEGEND_CHAR_PX_ESTIMATE).toBeGreaterThan(111 / 21);
    expect(LEGEND_TEXT_BUDGET_PX).toBeLessThan(150);
  });
});
