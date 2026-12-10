import { describe, expect, it } from 'vitest';
import { orderState, orderStatusNote } from '../../src/fulfillment/orderState.js';

describe('order state wording', () => {
  it('labels an order by where its journey is, not by its dispatch status', () => {
    // This is the case that used to read "FULFILLED" while stock sat at a hub.
    expect(orderState('fulfilled', 'at_hub')).toEqual({
      label: 'At destination hub',
      tone: 'at-hub',
    });
    expect(orderState('fulfilled', 'delivered').label).toBe('Delivered');
    expect(orderState('fulfilled', 'dispatched').label).toBe('Dispatched');
    expect(orderState('fulfilled', 'in_transit').label).toBe('In transit');
    expect(orderState('allocated', 'allocated').label).toBe('Allocated');
    expect(orderState('placed', 'placed').label).toBe('Placed');
  });

  it('a cancelled order stays cancelled whatever the journey says', () => {
    expect(orderState('cancelled', 'placed').label).toBe('Cancelled');
    expect(orderState('cancelled', undefined).label).toBe('Cancelled');
    expect(orderState('placed', 'cancelled').label).toBe('Cancelled');
  });

  it('falls back to placed when the journey is missing', () => {
    expect(orderState('partially_allocated', undefined).label).toBe('Placed');
  });

  it('explains the stored dispatch status in words', () => {
    expect(orderStatusNote('fulfilled')).toBe('every line dispatched');
    expect(orderStatusNote('partially_allocated')).toBe('some lines dispatched');
    expect(orderStatusNote('allocated')).toBe('allocated, not dispatched');
  });
});
