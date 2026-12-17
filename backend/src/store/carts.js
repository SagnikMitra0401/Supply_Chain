import { toObjectId } from '../lib/ids.js';
import { parseCartVersion, validateCartLines } from '../domain/cart.js';
import { ValidationError } from '../domain/validation.js';

export function createCartStore(db) {
  const carts = db.collection('carts');

  return {
    async find({ organizationId, customerAccountId, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      if (!organization || !account) return null;
      return carts.findOne({ organizationId: organization, customerAccountId: account, mode });
    },

    // Replace the whole cart at the version the client last read. A stale
    // version changes nothing and returns the current cart, so two open tabs
    // cannot overwrite each other silently.
    async replace({ organizationId, customerAccountId, mode = 'live', version, lines }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      if (!organization || !account) throw new ValidationError('customerAccountId is invalid.');

      const expected = parseCartVersion(version);
      const parsedLines = validateCartLines(lines);
      const now = new Date();
      const documentLines = parsedLines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        updatedAt: now,
      }));

      try {
        const updated = await carts.findOneAndUpdate(
          { organizationId: organization, customerAccountId: account, mode, version: expected },
          {
            $set: { lines: documentLines, updatedAt: now },
            $inc: { version: 1 },
            $setOnInsert: { organizationId: organization, customerAccountId: account, mode, createdAt: now },
          },
          { upsert: expected === 0, returnDocument: 'after' },
        );

        if (updated) return { cart: updated, conflict: false };
      } catch (error) {
        // A concurrent first save raced the upsert on the unique index.
        if (error?.code !== 11000) throw error;
      }

      return { cart: await this.find({ organizationId, customerAccountId, mode }), conflict: true };
    },

    // Clearing is a normal replace, so it also bumps the version and is logged.
    async clear({ organizationId, customerAccountId, mode = 'live' }) {
      const organization = toObjectId(organizationId);
      const account = toObjectId(customerAccountId);
      if (!organization || !account) return null;
      return carts.findOneAndUpdate(
        { organizationId: organization, customerAccountId: account, mode },
        { $set: { lines: [], updatedAt: new Date() }, $inc: { version: 1 } },
        { returnDocument: 'after' },
      );
    },
  };
}
