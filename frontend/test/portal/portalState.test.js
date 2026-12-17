import { describe, expect, it } from 'vitest';
import {
  addressLabel,
  BAND_TONES,
  bandLabel,
  CANCEL_REASONS,
  canCancelOrder,
  chosenAddress,
  estimateNote,
  filterProducts,
  initialsFor,
  previewSummary,
  productGlyph,
  productTone,
  reorderLines,
  progressPercent,
  promiseLabel,
  stageTone,
  validateAddressDraft,
} from '../../src/portal/portalState.js';

describe('portal vocabulary', () => {
  it('labels every availability band and never shows an unknown one raw', () => {
    expect(bandLabel('in_stock')).toBe('In stock');
    expect(bandLabel('low')).toBe('Low stock');
    expect(bandLabel('out_of_stock')).toBe('Out of stock');
    expect(bandLabel('unknown')).toBe('Add a delivery address');
    expect(bandLabel('something_else')).toBe('Add a delivery address');
    expect(Object.keys(BAND_TONES).sort()).toEqual(
      ['in_stock', 'low', 'out_of_stock', 'unknown'].sort(),
    );
  });

  it('measures progress from done steps and a half credit for the current one', () => {
    expect(progressPercent([])).toBe(0);
    expect(
      progressPercent([
        { status: 'done' },
        { status: 'current' },
        { status: 'pending' },
        { status: 'pending' },
      ]),
    ).toBe(38);
    expect(progressPercent([{ status: 'done' }, { status: 'done' }])).toBe(100);
  });

  it('offers the fixed cancellation reasons, each with a code and a label', () => {
    expect(CANCEL_REASONS.map((entry) => entry.code)).toEqual([
      'ordered_mistake',
      'wrong_items',
      'no_longer_needed',
      'duplicate',
      'other',
    ]);
    expect(CANCEL_REASONS.every((entry) => entry.label.length > 3)).toBe(true);
  });

  it('offers cancel only until the stock leaves a hub', () => {
    expect(canCancelOrder(null)).toBe(false);
    expect(canCancelOrder({ stage: 'received' })).toBe(true);
    expect(canCancelOrder({ stage: 'preparing' })).toBe(true);
    expect(canCancelOrder({ stage: 'in_transit' })).toBe(false);
    expect(canCancelOrder({ stage: 'at_local_hub' })).toBe(false);
    expect(canCancelOrder({ stage: 'out_for_delivery' })).toBe(false);
    expect(canCancelOrder({ stage: 'delivered' })).toBe(false);
    expect(canCancelOrder({ stage: 'cancelled' })).toBe(false);
  });

  it('names a saved site and falls back to the default one', () => {
    expect(addressLabel({ label: '  Gate 2  ' })).toBe('Gate 2');
    expect(addressLabel({ label: '   ' })).toBe('Saved address');
    expect(addressLabel(null)).toBe('Saved address');

    const addresses = [
      { id: 'a1', label: 'Gate 1' },
      { id: 'a2', label: 'Gate 2', isDefault: true },
    ];
    expect(chosenAddress(addresses, 'a1').label).toBe('Gate 1');
    expect(chosenAddress(addresses, 'missing').label).toBe('Gate 2');
    expect(chosenAddress([], 'a1')).toBeNull();
  });

  it('rebuilds a cart from a past order and names what is gone', () => {
    const products = [
      { id: 'p1', sku: 'SKU-1', name: 'Valve', unit: 'each' },
    ];
    const result = reorderLines(
      [
        { productId: 'p1', name: 'Valve', quantity: 2 },
        { productId: 'gone', name: 'Old gasket', quantity: 5 },
      ],
      products,
    );

    expect(result.lines).toEqual([
      { productId: 'p1', sku: 'SKU-1', name: 'Valve', unit: 'each', quantity: 2 },
    ]);
    expect(result.dropped).toEqual(['Old gasket']);
    expect(reorderLines([], products)).toEqual({ lines: [], dropped: [] });
  });

  it('checks an address draft before it becomes a request', () => {
    expect(validateAddressDraft({ label: '', latitude: '1', longitude: '2' })).toEqual({
      ok: false,
      error: 'Give this address a name.',
    });
    expect(validateAddressDraft({ label: 'Gate', latitude: '', longitude: '2' })).toEqual({
      ok: false,
      error: 'Set both latitude and longitude.',
    });
    expect(validateAddressDraft({ label: 'Gate', latitude: '91', longitude: '2' })).toEqual({
      ok: false,
      error: 'Latitude must be between -90 and 90.',
    });
    expect(validateAddressDraft({ label: 'Gate', latitude: '1', longitude: '181' })).toEqual({
      ok: false,
      error: 'Longitude must be between -180 and 180.',
    });
    expect(
      validateAddressDraft({ label: ' Gate 2 ', latitude: '23.52', longitude: '87.31' }),
    ).toEqual({
      ok: true,
      input: {
        label: 'Gate 2',
        point: { type: 'Point', coordinates: [87.31, 23.52] },
      },
    });
  });

  it('always calls the arrival an estimate', () => {
    expect(promiseLabel(null)).toBe('No estimate yet');
    expect(promiseLabel('2026-12-20T10:00:00.000Z')).toMatch(/^Estimated /);
  });

  it('C12: names the basis of the estimate and says plainly when there is none', () => {
    expect(estimateNote(null)).toMatch(/as soon as a delivery leg is planned/i);
    expect(estimateNote({ at: null, basis: null })).toMatch(
      /as soon as a delivery leg is planned/i,
    );
    expect(estimateNote({ at: '2026-12-20T10:00:00.000Z', basis: 'service' })).toBe(
      'Based on the transport service time.',
    );
    expect(estimateNote({ at: '2026-12-20T10:00:00.000Z', basis: 'requested' })).toBe(
      'Based on the delivery date you asked for.',
    );
    expect(estimateNote({ at: '2026-12-20T10:00:00.000Z', basis: null })).toBe(
      'This date can still change.',
    );
  });

  it('explains an uncovered order instead of offering a promise', () => {
    expect(previewSummary({ fullyCovered: false })).toMatch(/cannot be covered/i);
    expect(previewSummary({ fullyCovered: true, promise: null })).toMatch(/choose a service/i);
    expect(
      previewSummary({
        fullyCovered: true,
        promise: { estimateAt: '2026-12-20T10:00:00.000Z' },
      }),
    ).toMatch(/^Available nearby\. Estimated /);
  });

  it('draws a product glyph and a stable tone from its name and SKU', () => {
    expect(productGlyph({ name: 'Brass gate valve', sku: 'DEMO-VALVE-1' })).toBe('valve');
    expect(productGlyph({ name: 'Rubber gasket 50 mm', sku: 'DEMO-GASKET-1' })).toBe('gasket');
    expect(productGlyph({ name: 'PTFE thread seal tape', sku: 'ROLL-1' })).toBe('roll');
    expect(productGlyph({ name: 'Elbow fitting', sku: 'FIT-1' })).toBe('fitting');
    expect(productGlyph({ name: 'Mystery item', sku: 'X-1' })).toBe('box');
    expect(productGlyph({})).toBe('box');

    const tone = productTone({ sku: 'DEMO-VALVE-1', name: 'Brass gate valve' });
    expect([1, 2, 3, 4]).toContain(tone);
    expect(productTone({ sku: 'DEMO-VALVE-1', name: 'Brass gate valve' })).toBe(tone);
  });

  it('filters the catalogue by name or SKU, case-insensitively', () => {
    const products = [
      { id: 'p1', name: 'Brass gate valve', sku: 'DEMO-VALVE-1' },
      { id: 'p2', name: 'Rubber gasket', sku: 'DEMO-GASKET-1' },
    ];
    expect(filterProducts(products, '')).toBe(products);
    expect(filterProducts(products, '   ')).toBe(products);
    expect(filterProducts(products, 'GASKET').map((p) => p.id)).toEqual(['p2']);
    expect(filterProducts(products, 'valve-1').map((p) => p.id)).toEqual(['p1']);
    expect(filterProducts(products, 'nothing')).toEqual([]);
  });

  it('derives initials for the avatar and a pill tone for each order stage', () => {
    expect(initialsFor('Chennai site')).toBe('CS');
    expect(initialsFor('Acme')).toBe('AC');
    expect(initialsFor('   ')).toBe('?');
    expect(initialsFor(null)).toBe('?');

    expect(stageTone({ stage: 'cancelled', delayed: true })).toBe('neutral');
    expect(stageTone({ stage: 'delivered' })).toBe('good');
    expect(stageTone({ stage: 'in_transit', delayed: true })).toBe('warn');
    expect(stageTone({ stage: 'received' })).toBe('brand');
    expect(stageTone({ stage: 'preparing' })).toBe('brand');
    expect(stageTone({ stage: 'out_for_delivery' })).toBe('info');
  });
});
