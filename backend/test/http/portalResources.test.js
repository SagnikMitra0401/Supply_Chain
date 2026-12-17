import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toPortalAddress,
  toPortalCart,
  toPortalOrderDetail,
  toPortalOrderSummary,
} from '../../src/http/resources/portalOrders.js';
import { toOrderResource } from '../../src/http/resources/orders.js';

const productById = new Map([
  ['p1', { sku: 'SKU-1', name: 'Test Product', unit: 'kg' }],
]);

test('a cart line carries item, unit and quantity, and nothing internal', () => {
  const cart = toPortalCart({
    cart: {
      version: 4,
      updatedAt: '2026-12-12T10:00:00.000Z',
      lines: [{ productId: 'p1', quantity: 2 }],
    },
    productById,
  });

  assert.equal(cart.version, 4);
  assert.equal(cart.totalUnits, 2);
  assert.deepEqual(cart.lines[0], {
    productId: 'p1',
    sku: 'SKU-1',
    name: 'Test Product',
    unit: 'kg',
    quantity: 2,
    updatedAt: null,
  });
});

test('a line whose product is gone still reads honestly', () => {
  const cart = toPortalCart({
    cart: { version: 1, lines: [{ productId: 'gone', quantity: 1 }] },
    productById,
  });

  assert.equal(cart.lines[0].name, 'Item no longer listed');
  assert.equal(cart.lines[0].unit, 'each');
});

test('an empty cart is version zero with no lines', () => {
  assert.deepEqual(toPortalCart({}), { version: 0, updatedAt: null, lines: [], totalUnits: 0 });
});

const ORDER = {
  id: 'order-1',
  orderNumber: 'ORD-2026-000007',
  reference: 'ACME-1',
  customerReference: 'PO-7',
  createdAt: '2026-12-12T08:00:00.000Z',
  destination: { point: { type: 'Point', coordinates: [73.85, 18.52] }, label: 'Shop' },
  acceptance: { state: 'accepted' },
  customerAddressId: 'addr-1',
  deliveryAddress: { label: 'Shop' },
  lines: [
    { productId: 'p1', productName: 'Test Product', sku: 'SKU-1', quantity: 2 },
    { productId: 'p2', productName: 'Other', sku: 'SKU-2', quantity: 1 },
  ],
  shipments: [
    {
      reference: 'ACME-1-T1',
      kind: 'transfer',
      status: 'delivered',
      deliveredAt: '2026-12-13T08:00:00.000Z',
      expectedDeliveryAt: '2026-12-13T06:00:00.000Z',
    },
    {
      reference: 'ACME-1-D1',
      kind: 'delivery',
      status: 'in_transit',
      expectedDeliveryAt: '2026-12-14T12:00:00.000Z',
    },
  ],
};

const JOURNEY = {
  stage: 'at_hub',
  stages: [
    { key: 'placed', at: '2026-12-12T08:00:00.000Z' },
    { key: 'allocated', at: '2026-12-12T09:00:00.000Z' },
    { key: 'at_hub', at: '2026-12-13T08:00:00.000Z' },
  ],
};

test('a saved address carries a name, not a point', () => {
  const address = toPortalAddress({
    _id: 'a1',
    label: 'Acme warehouse',
    point: { type: 'Point', coordinates: [88.3, 22.5] },
    contactName: 'Asha',
    contactPhone: '+91 90000 00000',
    isDefault: true,
  });

  assert.deepEqual(address, {
    id: 'a1',
    label: 'Acme warehouse',
    contactName: 'Asha',
    contactPhone: '+91 90000 00000',
    isDefault: true,
  });
  assert.equal(JSON.stringify(address).includes('coordinates'), false);
});

test('the order summary is a stage, an estimate and counts', () => {
  const summary = toPortalOrderSummary({ order: ORDER, journey: JOURNEY });

  // A moving delivery leg is the latest fact, so the label moves with it.
  assert.equal(summary.stage, 'out_for_delivery');
  assert.equal(summary.stageLabel, 'Out for delivery');
  assert.equal(summary.totalUnits, 3);
  assert.equal(summary.lineCount, 2);
  assert.equal(summary.orderNumber, 'ORD-2026-000007');
  assert.equal(summary.customerReference, 'PO-7');
  assert.equal(summary.promiseAt, '2026-12-14T12:00:00.000Z');
});

test('C14: a cancelled order names its reason in the portal and tower resources', () => {
  const cancelled = {
    ...ORDER,
    status: 'cancelled',
    updatedAt: '2026-12-14T09:00:00.000Z',
    cancellation: {
      reasonCode: 'ordered_mistake',
      note: 'Wrong site',
      by: 'user-1',
      at: '2026-12-14T09:00:00.000Z',
    },
  };

  const detail = toPortalOrderDetail({ order: cancelled, journey: null, carrierById: new Map() });
  assert.deepEqual(detail.cancellation, {
    reasonCode: 'ordered_mistake',
    reasonLabel: 'Ordered by mistake',
    note: 'Wrong site',
    at: '2026-12-14T09:00:00.000Z',
  });
  const last = detail.timeline.at(-1);
  assert.equal(last.label, 'Cancelled: Ordered by mistake');
  assert.equal(last.note, 'Wrong site');
  assert.equal(last.at, '2026-12-14T09:00:00.000Z');

  // An older cancelled order with no stored reason still gets one entry.
  const old = toPortalOrderDetail({
    order: { ...ORDER, status: 'cancelled', updatedAt: '2026-12-14T09:00:00.000Z' },
    journey: null,
    carrierById: new Map(),
  });
  assert.equal(old.cancellation, null);
  assert.equal(old.timeline.at(-1).label, 'Cancelled');

  const tower = toOrderResource(cancelled);
  assert.equal(tower.cancellation.reasonCode, 'ordered_mistake');
  assert.equal(tower.cancellation.reasonLabel, 'Ordered by mistake');
  assert.equal(tower.cancellation.note, 'Wrong site');
  assert.equal(toOrderResource(ORDER).cancellation, null);
});

test('C12: the Track view carries one estimate with its basis and the latest milestone', () => {
  // Before any leg exists, the window the customer asked for is the only basis.
  const requested = toPortalOrderDetail({
    order: { ...ORDER, shipments: [], requestedDeliveryTo: '2026-12-16T10:00:00.000Z' },
    journey: null,
    carrierById: new Map(),
  });
  assert.deepEqual(requested.estimate, {
    at: '2026-12-16T10:00:00.000Z',
    basis: 'requested',
  });

  // A pinned transport service gives the basis once a leg carries its date.
  const serviceLegs = ORDER.shipments.map((shipment) => ({
    ...shipment,
    transportServiceId: 'svc-1',
    updatedAt: '2026-12-14T09:30:00.000Z',
  }));
  const serviced = toPortalOrderDetail({
    order: { ...ORDER, shipments: serviceLegs },
    journey: JOURNEY,
    carrierById: new Map(),
  });
  assert.deepEqual(serviced.estimate, { at: '2026-12-14T12:00:00.000Z', basis: 'service' });
  const outForDelivery = serviced.timeline.find((entry) => entry.label === 'Out for delivery');
  assert.equal(outForDelivery.at, '2026-12-14T09:30:00.000Z');
  assert.equal(serviced.latestAt, '2026-12-14T09:30:00.000Z');
  // Step times match the timeline: one milestone list, not two.
  const stepTimes = Object.fromEntries(serviced.view.steps.map((step) => [step.label, step.at]));
  assert.equal(stepTimes['Out for delivery'], '2026-12-14T09:30:00.000Z');
});

test('C12: a missing estimate says so and split legs read as one milestone', () => {
  const bare = toPortalOrderDetail({
    order: { ...ORDER, shipments: [] },
    journey: { stage: 'placed', stages: [{ key: 'placed', at: ORDER.createdAt }] },
    carrierById: new Map(),
  });
  assert.deepEqual(bare.estimate, { at: null, basis: null });
  assert.equal(bare.latestAt, ORDER.createdAt);

  // Two delivery parts and a transfer leg: each milestone appears once, the
  // part that moved last sets the one Out for delivery time, and the latest
  // part date sets the one estimate.
  const split = {
    ...ORDER,
    shipments: [
      {
        reference: 'T1',
        kind: 'transfer',
        status: 'delivered',
        deliveredAt: '2026-12-13T08:00:00.000Z',
        expectedDeliveryAt: '2026-12-13T06:00:00.000Z',
      },
      {
        reference: 'D1',
        kind: 'delivery',
        status: 'in_transit',
        updatedAt: '2026-12-14T09:00:00.000Z',
        expectedDeliveryAt: '2026-12-14T12:00:00.000Z',
        transportServiceId: 'svc-1',
      },
      {
        reference: 'D2',
        kind: 'delivery',
        status: 'in_transit',
        updatedAt: '2026-12-14T10:00:00.000Z',
        expectedDeliveryAt: '2026-12-14T14:00:00.000Z',
        transportServiceId: 'svc-1',
      },
    ],
  };
  const splitDetail = toPortalOrderDetail({ order: split, journey: JOURNEY, carrierById: new Map() });
  const labels = splitDetail.timeline.map((entry) => entry.label);
  assert.equal(new Set(labels).size, labels.length, 'no milestone is listed twice');
  assert.equal(labels.filter((label) => label === 'Out for delivery').length, 1);
  assert.equal(
    splitDetail.timeline.find((entry) => entry.label === 'Out for delivery').at,
    '2026-12-14T10:00:00.000Z',
  );
  assert.deepEqual(splitDetail.estimate, { at: '2026-12-14T14:00:00.000Z', basis: 'service' });
  assert.equal(splitDetail.latestAt, '2026-12-14T10:00:00.000Z');

  // Milestones only: no internal stage keys, scans, parts or hubs.
  const serialised = JSON.stringify(splitDetail.timeline);
  for (const forbidden of ['hubId', 'fromHub', 'toHub', 'storageArea', 'batchId', 'allocation', 'partIndex', 'dispatched', 'allocated']) {
    assert.equal(serialised.includes(forbidden), false, `timeline leaked ${forbidden}`);
  }
});

test('the order detail carries the cart contents, legs and history, never a hub', () => {
  const detail = toPortalOrderDetail({
    order: ORDER,
    journey: JOURNEY,
    carrierById: new Map(),
  });

  assert.deepEqual(
    detail.lines.map((line) => line.quantity),
    [2, 1],
  );
  assert.equal(detail.shipments.length, 2);
  assert.equal(detail.shipments[0].leg, 'hub_transfer');
  assert.equal(detail.shipments[0].status, 'delivered');
  assert.equal(detail.shipments[1].leg, 'delivery');
  assert.equal(detail.shipments[1].status, 'in_transit');
  assert.deepEqual(
    detail.timeline.map((entry) => entry.label),
    ['Order received', 'Preparing', 'At your local hub'],
  );

  // C9/C10: the site and the product ids let the customer reorder.
  assert.equal(detail.deliveryAddress.label, 'Shop');
  assert.equal(detail.deliveryAddress.id, 'addr-1');
  assert.deepEqual(
    detail.lines.map((line) => line.productId),
    ['p1', 'p2'],
  );

  // The leak guard: no internal geography, storage or batch vocabulary.
  const serialised = JSON.stringify(detail);
  for (const forbidden of ['hubId', 'fromHub', 'toHub', 'storageArea', 'batchId', 'allocation']) {
    assert.equal(serialised.includes(forbidden), false, `portal detail leaked ${forbidden}`);
  }
});
