import test from 'node:test';
import assert from 'node:assert/strict';
import { CUSTOMER_STAGES, customerStageFor, customerView } from '../../src/domain/customerView.js';

const stageOf = (journeyStage, extra = {}) =>
  customerStageFor({ journey: { stage: journeyStage }, order: { status: 'allocated' }, ...extra });

test('every internal stage maps to exactly one customer stage', () => {
  assert.equal(stageOf('placed'), 'received');
  assert.equal(stageOf('allocated'), 'preparing');
  // A dispatched order has not moved yet, so it is still preparing.
  assert.equal(stageOf('dispatched'), 'preparing');
  assert.equal(stageOf('in_transit'), 'in_transit');
  assert.equal(stageOf('at_hub'), 'at_local_hub');
  assert.equal(stageOf('delivered'), 'delivered');
});

test('a fulfilled order is not delivered until the journey says so', () => {
  // Dispatch sets `fulfilled` because every line has left its hub. The customer
  // must still see "Preparing" until the delivery leg arrives.
  assert.equal(
    customerStageFor({
      journey: { stage: 'dispatched' },
      order: { status: 'fulfilled' },
    }),
    'preparing',
  );
  assert.equal(
    customerStageFor({
      journey: { stage: 'delivered' },
      order: { status: 'fulfilled' },
    }),
    'delivered',
  );
  // The portal list has no journey read, so it uses the stored progress stage.
  assert.equal(
    customerStageFor({ order: { status: 'fulfilled', progress: { stage: 'delivered' } } }),
    'delivered',
  );
  assert.equal(
    customerStageFor({ order: { status: 'fulfilled', progress: { stage: 'dispatched' } } }),
    'preparing',
  );
});

test('a moving delivery leg reads as out for delivery', () => {
  const stage = customerStageFor({
    journey: { stage: 'at_hub' },
    order: { status: 'allocated' },
    shipments: [{ kind: 'delivery', status: 'in_transit' }],
  });
  assert.equal(stage, 'out_for_delivery');
});

test('the progress bar has one done step per reached stage and one current step', () => {
  const view = customerView({
    journey: { stage: 'in_transit' },
    order: { status: 'allocated', acceptance: { state: 'accepted' } },
  });

  const keys = view.steps.map((step) => step.key);
  assert.deepEqual(keys, CUSTOMER_STAGES.map((stage) => stage.key));
  assert.deepEqual(
    view.steps.map((step) => step.status),
    ['done', 'done', 'current', 'pending', 'pending', 'pending'],
  );
  assert.equal(view.label, 'In transit');
});

test('a pending order says a planner will confirm it', () => {
  const view = customerView({
    journey: { stage: 'placed' },
    order: { status: 'placed', acceptance: { state: 'pending' } },
  });

  assert.equal(view.stage, 'received');
  assert.match(view.note, /planner will confirm/i);
  assert.equal(view.delayed, false);
});

test('an exception is a delayed overlay, not a lost position', () => {
  const view = customerView({
    journey: { stage: 'in_transit' },
    order: { status: 'exception', acceptance: { state: 'accepted' } },
  });

  assert.equal(view.delayed, true);
  assert.equal(view.stage, 'in_transit');
  assert.match(view.note, /delayed/i);
});

test('C12: every stage says what happens next in one plain sentence', () => {
  const noteFor = (journeyStage, shipments = []) =>
    customerView({
      journey: { stage: journeyStage },
      order: { status: 'allocated', acceptance: { state: 'accepted' } },
      shipments,
    }).note;

  assert.match(noteFor('in_transit'), /moving towards your local hub/i);
  assert.match(noteFor('at_hub'), /last leg/i);
  assert.match(noteFor('delivered'), /delivered/i);
  // A moving delivery leg is the last leg, whatever the journey stage says.
  assert.match(noteFor('at_hub', [{ kind: 'delivery', status: 'in_transit' }]), /last leg to your address/i);
});

test('C12: a delayed order states the next step for the stage it has reached', () => {
  const delayedFor = (journeyStage, shipments = []) =>
    customerView({
      journey: { stage: journeyStage },
      order: { status: 'exception', acceptance: { state: 'accepted' } },
      shipments,
    });

  const moving = delayedFor('in_transit');
  assert.equal(moving.delayed, true);
  assert.match(moving.note, /delayed/i);
  assert.match(moving.note, /still on the way to your local hub/i);

  const waiting = delayedFor('at_hub');
  assert.match(waiting.note, /waiting at your local hub for the last leg/i);

  const lastLeg = delayedFor('at_hub', [{ kind: 'delivery', status: 'in_transit' }]);
  assert.match(lastLeg.note, /last leg to your address/i);
  assert.equal(lastLeg.delayed, true);

  const preparing = delayedFor('dispatched');
  assert.match(preparing.note, /preparing it now/i);

  // A delayed note never promises a time.
  for (const view of [moving, waiting, lastLeg, preparing]) {
    assert.equal(/\d{1,2}:\d{2}/.test(view.note), false);
  }
});

test('a cancelled order has no current step', () => {
  const view = customerView({
    journey: { stage: 'placed' },
    order: { status: 'cancelled', acceptance: { state: 'declined' } },
  });

  assert.equal(view.stage, 'cancelled');
  assert.ok(view.steps.every((step) => step.status === 'pending'));
  assert.match(view.note, /cancelled/i);
});
