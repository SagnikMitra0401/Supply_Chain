import { formatOrderNumber } from '../domain/orderNumber.js';

// C11: one counter per organization and year. The atomic increment gives each
// order its own number; a failed order leaves a gap, never a repeat. The unique
// index behind the order is the second guard.
export async function allocateOrderNumber(db, { organizationId, year }) {
  const counters = db.collection('counters');
  const filter = { _id: `${organizationId}:${year}` };
  const insert = { $setOnInsert: { organizationId, year, createdAt: new Date() } };
  const options = { upsert: true, returnDocument: 'after' };

  let counter;
  try {
    counter = await counters.findOneAndUpdate(filter, { $inc: { sequence: 1 }, ...insert }, options);
  } catch (error) {
    // Two first orders in the same year can both try to create the counter.
    // The loser increments the counter the winner just made.
    if (error?.code !== 11000) throw error;
    counter = await counters.findOneAndUpdate(filter, { $inc: { sequence: 1 } }, options);
  }
  return formatOrderNumber({ year, sequence: counter.sequence });
}

// C11: numbers the orders made before the counter existed, oldest first. A
// second run finds nothing and writes nothing.
export async function backfillOrderNumbers(db, { organizationId = null } = {}) {
  const orders = db.collection('customerOrders');
  const filter = { orderNumber: { $exists: false } };
  if (organizationId) filter.organizationId = organizationId;
  const pending = await orders
    .find(filter, { projection: { organizationId: 1, createdAt: 1 } })
    .sort({ organizationId: 1, createdAt: 1, _id: 1 })
    .toArray();

  for (const order of pending) {
    const year = new Date(order.createdAt ?? Date.now()).getUTCFullYear();
    const orderNumber = await allocateOrderNumber(db, {
      organizationId: order.organizationId,
      year,
    });
    await orders.updateOne({ _id: order._id }, { $set: { orderNumber } });
  }

  return { assigned: pending.length };
}
