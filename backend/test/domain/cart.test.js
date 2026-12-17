import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
  parseCartVersion,
  validateCartLines,
} from '../../src/domain/cart.js';

const PRODUCT = '65b0f0f0f0f0f0f0f0f0f0f0';

test('a cart line keeps the product and the whole quantity', () => {
  const lines = validateCartLines([{ productId: PRODUCT, quantity: 3 }]);

  assert.equal(lines.length, 1);
  assert.equal(String(lines[0].productId), PRODUCT);
  assert.equal(lines[0].quantity, 3);
});

test('an empty cart is valid: clearing is a normal save', () => {
  assert.deepEqual(validateCartLines([]), []);
});

test('one product appears once, so a client cannot split one item into two rows', () => {
  assert.throws(
    () =>
      validateCartLines([
        { productId: PRODUCT, quantity: 1 },
        { productId: PRODUCT, quantity: 2 },
      ]),
    /only once/,
  );
});

test('quantity must be a positive whole number within the bound', () => {
  assert.throws(() => validateCartLines([{ productId: PRODUCT, quantity: 0 }]), /positive/);
  assert.throws(() => validateCartLines([{ productId: PRODUCT, quantity: -2 }]), /positive/);
  assert.throws(() => validateCartLines([{ productId: PRODUCT, quantity: 1.5 }]), /whole/);
  assert.throws(
    () => validateCartLines([{ productId: PRODUCT, quantity: MAX_LINE_QUANTITY + 1 }]),
    /at most/,
  );
});

test('a cart is bounded and every line names a real product', () => {
  assert.throws(() => validateCartLines('nope'), /array/);
  assert.throws(() => validateCartLines([{ productId: 'not-an-id', quantity: 1 }]), /identifier/);

  const tooMany = Array.from({ length: MAX_CART_LINES + 1 }, (_value, index) => ({
    productId: `65b0f0f0f0f0f0f0f0f0f${String(index).padStart(3, '0')}`,
    quantity: 1,
  }));
  assert.throws(() => validateCartLines(tooMany), /at most/);
});

test('a missing version means the first save, and a stale one is a number', () => {
  assert.equal(parseCartVersion(undefined), 0);
  assert.equal(parseCartVersion(null), 0);
  assert.equal(parseCartVersion(7), 7);
  assert.throws(() => parseCartVersion(-1), /zero or more/);
  assert.throws(() => parseCartVersion(1.5), /whole number/);
  assert.throws(() => parseCartVersion('3'), /whole number/);
});
