// ADR 0022: an order's stored `status` is its dispatch state — placed →
// allocated → fulfilled, where "fulfilled" means every line has left its hub. It
// says nothing about where the stock is. Where the order actually is, is the
// derived journey stage. The workspace therefore labels an order with its stage,
// and shows the dispatch state only as a note, so no order reads "fulfilled"
// while it is still sitting at a destination hub.
const STAGE_STATES = {
  placed: { label: 'Placed', tone: 'placed' },
  allocated: { label: 'Allocated', tone: 'allocated' },
  dispatched: { label: 'Dispatched', tone: 'dispatched' },
  in_transit: { label: 'In transit', tone: 'in-transit' },
  at_hub: { label: 'At destination hub', tone: 'at-hub' },
  delivered: { label: 'Delivered', tone: 'delivered' },
  cancelled: { label: 'Cancelled', tone: 'cancelled' },
};

const STATUS_NOTES = {
  placed: 'nothing dispatched yet',
  partially_allocated: 'some lines dispatched',
  allocated: 'allocated, not dispatched',
  fulfilled: 'every line dispatched',
  cancelled: 'cancelled',
  closed: 'closed',
};

export function orderState(status, stage) {
  if (status === 'cancelled' || stage === 'cancelled') return STAGE_STATES.cancelled;
  return STAGE_STATES[stage] ?? STAGE_STATES.placed;
}

export function orderStatusNote(status) {
  return STATUS_NOTES[status] ?? status;
}
