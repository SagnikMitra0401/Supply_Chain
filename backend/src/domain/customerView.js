// ADR 0023 / C5: the customer sees a translation of the internal journey, never
// the internal vocabulary. One map, used by the portal and by the operator's
// preview, so both cannot drift.
export const CUSTOMER_STAGES = [
  { key: 'received', label: 'Order received' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'in_transit', label: 'In transit' },
  { key: 'at_local_hub', label: 'At your local hub' },
  { key: 'out_for_delivery', label: 'Out for delivery' },
  { key: 'delivered', label: 'Delivered' },
];

const STAGE_INDEX = new Map(CUSTOMER_STAGES.map((stage, index) => [stage.key, index]));

// Journey stage -> the furthest customer stage it proves. A dispatched order is
// still "Preparing": nothing has moved yet, so saying "In transit" would lie.
// The portal uses the same map to put a time on the step a stage proves.
export const CUSTOMER_STAGE_FOR_JOURNEY = {
  placed: 'received',
  allocated: 'preparing',
  dispatched: 'preparing',
  in_transit: 'in_transit',
  at_hub: 'at_local_hub',
  delivered: 'delivered',
};

export function customerStageFor({ journey = null, order = {}, shipments = [] } = {}) {
  if (order?.status === 'cancelled') return 'cancelled';

  // FR-JRN-11: `fulfilled` means every line has left its hub, not that the
  // customer received it. A dispatched order is still "Preparing"; only the
  // journey stage (or the stored progress stage) can say "Delivered".
  const internal = journey?.stage ?? order?.progress?.stage ?? 'placed';
  if (internal === 'delivered') return 'delivered';
  if (internal === 'cancelled') return 'cancelled';

  // A delivery leg already moving after a hub receipt is "out for delivery".
  const deliveryMoving = shipments.some(
    (shipment) => shipment.kind !== 'transfer' && shipment.status === 'in_transit',
  );
  if (deliveryMoving) return 'out_for_delivery';

  return CUSTOMER_STAGE_FOR_JOURNEY[internal] ?? 'received';
}

export function customerView({ journey = null, order = {}, shipments = [] } = {}) {
  const stage = customerStageFor({ journey, order, shipments });
  const acceptance = order?.acceptance?.state ?? 'accepted';
  const cancelled = stage === 'cancelled';
  const currentIndex = cancelled ? -1 : (STAGE_INDEX.get(stage) ?? 0);
  const delayed = !cancelled && stage !== 'delivered' && order?.status === 'exception';

  const steps = CUSTOMER_STAGES.map((definition, index) => ({
    key: definition.key,
    label: definition.label,
    status:
      cancelled
        ? 'pending'
        : index < currentIndex
          ? 'done'
          : index === currentIndex
            ? 'current'
            : 'pending',
    at: null,
  }));

  return {
    stage: cancelled ? 'cancelled' : stage,
    label: cancelled
      ? 'Cancelled'
      : (CUSTOMER_STAGES[Math.max(0, currentIndex)]?.label ?? 'Order received'),
    steps,
    delayed,
    note: nextStepNote({ stage, acceptance, delayed, cancelled }),
  };
}

// C12: a delayed order still says what happens next, by the stage it has
// reached. It never promises a time, because the new estimate is not known yet.
const DELAYED_NOTES = Object.freeze({
  received: 'This order is delayed. A planner is checking it and will post a new estimate here.',
  preparing: 'This order is delayed. The team is preparing it now and will post a new estimate here.',
  in_transit:
    'This delivery is delayed. It is still on the way to your local hub; a new estimate will appear here.',
  at_local_hub:
    'This delivery is delayed. It is waiting at your local hub for the last leg; a new estimate will appear here.',
  out_for_delivery:
    'This delivery is delayed. It is on the last leg to your address; a new estimate will appear here.',
});

function nextStepNote({ stage, acceptance, delayed, cancelled }) {
  if (cancelled) return 'This order was cancelled. Contact us if this is unexpected.';
  if (acceptance === 'pending') return 'We have received this order. A planner will confirm it shortly.';
  if (delayed) {
    return DELAYED_NOTES[stage] ?? 'This delivery is delayed. We will post a new estimate here.';
  }
  if (acceptance === 'declined') return 'We could not accept this order. Contact us to place it again.';
  if (stage === 'delivered') return 'Delivered. Nothing further is needed.';
  if (stage === 'received') return 'Waiting for a planner to confirm the delivery.';
  if (stage === 'preparing') return 'We are preparing your order at the nearest hub.';
  if (stage === 'in_transit') return 'Your order is moving towards your local hub.';
  if (stage === 'at_local_hub') return 'Your order arrived at the local hub and waits for the last leg.';
  return 'Your order is on the last leg to your address.';
}
