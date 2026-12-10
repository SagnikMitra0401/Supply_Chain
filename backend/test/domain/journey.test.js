import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJourney } from '../../src/domain/journey.js';

const createdAt = new Date('2026-12-01T08:00:00Z');
const later = (hours) => new Date(createdAt.getTime() + hours * 3_600_000);

const order = {
  status: 'fulfilled',
  createdAt,
  requestedDeliveryTo: null,
  destination: { point: { type: 'Point', coordinates: [88.36, 22.57] }, label: 'Kolkata' },
};

const allocation = {
  _id: 'a1',
  hubId: 'h1',
  status: 'dispatched',
  quantity: 4,
  createdAt,
};

const deliveryLeg = {
  _id: 's1',
  reference: 'ORD-1-L1',
  kind: 'delivery',
  status: 'created',
  fromHubId: 'h1',
  serviceLevel: 'standard',
  createdAt: later(1),
  updatedAt: later(1),
};

const hubById = new Map([
  ['h1', { _id: 'h1', name: 'Kolkata Major', networkRole: 'major' }],
  ['h2', { _id: 'h2', name: 'Howrah Minor', networkRole: 'minor' }],
]);

test('a dispatched order is dispatched, not delivered, until its leg arrives', () => {
  const journey = buildJourney({ order, allocations: [allocation], shipments: [deliveryLeg], hubById });
  assert.equal(journey.stage, 'dispatched');
  assert.equal(journey.progressPercent, 60);
  assert.deepEqual(
    journey.stages.map((stage) => stage.status),
    ['done', 'done', 'done', 'current', 'pending'],
  );
  assert.equal(journey.legs.length, 1);
  assert.equal(journey.legs[0].fromHub.name, 'Kolkata Major');
});

test('delivered requires every delivery leg to be delivered', () => {
  const secondLeg = {
    ...deliveryLeg,
    _id: 's2',
    reference: 'ORD-1-L2',
    fromHubId: 'h2',
    status: 'delivered',
    deliveredAt: later(6),
    updatedAt: later(6),
  };
  const journey = buildJourney({ order, allocations: [allocation], shipments: [deliveryLeg, secondLeg], hubById });
  assert.equal(journey.stage, 'in_transit', 'one leg is still open');
  assert.equal(journey.progressPercent, 80, 'the arrived leg moved the journey into transit');
});

test('a transfer adds the at-hub stage and reports the destination zone', () => {
  const transferLeg = {
    ...deliveryLeg,
    _id: 't1',
    reference: 'ORD-1-T1',
    kind: 'transfer',
    status: 'delivered',
    fromHubId: 'h1',
    toHubId: 'h2',
    deliveredAt: later(3),
    updatedAt: later(3),
  };
  const journey = buildJourney({
    order,
    allocations: [allocation],
    shipments: [transferLeg, deliveryLeg],
    hubById,
    zone: { zone: { _id: 'z1', name: 'West' }, major: hubById.get('h1') },
  });
  assert.equal(journey.stage, 'at_hub');
  assert.equal(journey.legs.length, 2);
  assert.equal(journey.route.destinationZone.name, 'West');
  assert.equal(journey.stages.find((stage) => stage.key === 'at_hub').status, 'done');
});

test('a cancelled order keeps its observed stages but is not progressed', () => {
  const journey = buildJourney({
    order: { ...order, status: 'cancelled' },
    allocations: [{ ...allocation, status: 'cancelled' }],
    shipments: [],
    hubById,
  });
  assert.equal(journey.stage, 'cancelled');
  assert.equal(journey.stages.find((stage) => stage.key === 'allocated').status, 'pending');
  assert.equal(journey.legs.length, 0);
});
