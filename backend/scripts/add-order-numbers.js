// C11: assign the customer-facing order number to orders made before it existed.
//
// Dry run by default; pass --apply to write. Run it before the new version takes
// traffic, so old orders keep their place in the sequence.
import { MongoClient } from 'mongodb';
import { backfillOrderNumbers } from '../src/store/orderNumbers.js';

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error('MONGODB_URI is not set.');
  process.exit(1);
}
const apply = process.argv.includes('--apply');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });

try {
  await client.connect();
  const db = client.db();
  const rows = await db
    .collection('customerOrders')
    .aggregate([
      { $match: { orderNumber: { $exists: false } } },
      { $group: { _id: '$organizationId', orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ])
    .toArray();
  const total = rows.reduce((sum, row) => sum + row.orders, 0);
  console.log(`${total} order(s) without a number in ${rows.length} organization(s).`);

  if (apply) {
    const { assigned } = await backfillOrderNumbers(db);
    console.log(`Assigned ${assigned} order number(s).`);
  } else {
    console.log('Dry run. Add --apply to assign them.');
  }
} finally {
  await client.close();
}
