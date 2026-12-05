import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LEGEND_CONTROL_ZONE,
  LEGEND_CONTROL_ZONE_PX,
  legendMaxHeight,
} from '../../src/map/markers.js';

// Regression for the legend/controls collision: the bottom-anchored legend grew
// upward past the Fit/Hubs strip and covered the hubs toggle, so its clicks
// were intercepted. The fix caps the legend to the map height minus the control
// zone. jsdom cannot lay a page out, so this asserts the documented geometry
// rule (and that the CSS tokens still agree with it) rather than fake a
// layout; the pixel proof is the browser check in e2e/tests/batch2.spec.js.
const STYLES = readFileSync(
  fileURLToPath(new URL('../../src/styles.css', import.meta.url)),
  'utf8',
);

function cssToken(name) {
  const match = STYLES.match(new RegExp(`--${name}:\\s*(\\d+)px`));
  return match ? Number(match[1]) : null;
}

describe('legend control-zone budget', () => {
  it('reserves the whole control strip plus the bottom inset', () => {
    expect(LEGEND_CONTROL_ZONE_PX).toBe(
      LEGEND_CONTROL_ZONE.controlTopPx +
        LEGEND_CONTROL_ZONE.controlHeightPx +
        LEGEND_CONTROL_ZONE.controlGapPx +
        LEGEND_CONTROL_ZONE.legendInsetPx,
    );
    // 72 + 26 + 8 + 24 = 130, the cap the browser measurement validated.
    expect(LEGEND_CONTROL_ZONE_PX).toBe(130);
  });

  it('keeps the CSS tokens in step with the unit that owns the rule', () => {
    expect(cssToken('map-control-top')).toBe(LEGEND_CONTROL_ZONE.controlTopPx);
    expect(cssToken('map-control-height')).toBe(LEGEND_CONTROL_ZONE.controlHeightPx);
    expect(cssToken('map-control-gap')).toBe(LEGEND_CONTROL_ZONE.controlGapPx);
    expect(cssToken('map-legend-inset')).toBe(LEGEND_CONTROL_ZONE.legendInsetPx);
  });

  it('caps the legend below the control row at every supported map height', () => {
    // The narrowest map observed in the browser at 1280x720 and 1024x768 is
    // ~320px; at 1600x1000 it is ~377px in the empty state. The legend must
    // always end at or above the control strip's bottom edge.
    for (const mapHeight of [320, 377, 415, 531]) {
      const cap = legendMaxHeight(mapHeight);
      const legendTop = mapHeight - LEGEND_CONTROL_ZONE.legendInsetPx - cap;
      const controlsBottom = LEGEND_CONTROL_ZONE.controlTopPx + LEGEND_CONTROL_ZONE.controlHeightPx;
      expect(legendTop, `map height ${mapHeight}`).toBeGreaterThanOrEqual(
        controlsBottom + LEGEND_CONTROL_ZONE.controlGapPx,
      );
    }
  });

  it('never produces a negative cap for a tiny map', () => {
    expect(legendMaxHeight(0)).toBe(0);
    expect(legendMaxHeight(50)).toBe(0);
  });
});
